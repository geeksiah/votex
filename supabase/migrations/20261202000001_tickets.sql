-- Tickets and check-in (master plan §3 "Ticketing", Flow G, Figma B8 and O11).
-- Any event can sell tickets; "tickets only" events sell nothing else. Buyers pay through the same
-- Paystack checkout as votes. Stock is held while a payment is pending and released if it fails.
-- Tickets are issued only after a verified payment (or at once when free). Each ticket has a secret
-- code in its QR; staff scan it once. A ticket can include free votes, spent with its code.

-- The night the tickets are for. Tickets-only events use their start (opens_at); voting events with a
-- show (an awards night) set it here. Shown on the ticket page and every ticket, with events.venue.
alter table public.events
  add column show_name text check (char_length(show_name) between 1 and 60),
  add column show_starts_at timestamptz,
  add column show_ends_at timestamptz,
  add column doors_open_at timestamptz,
  add column venue_address text check (char_length(venue_address) <= 160),
  add constraint events_show_times check (show_ends_at is null or show_starts_at is null or show_ends_at > show_starts_at);
grant update (show_name, show_starts_at, show_ends_at, doors_open_at, venue_address) on public.events to authenticated;

-- ---------------------------------------------------------------------------
-- Ticket types (O11)
-- ---------------------------------------------------------------------------
create table public.ticket_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  description text check (char_length(description) <= 120),
  -- 0 = free (registration). Same currency as the event.
  price_minor bigint not null check (price_minor >= 0),
  quantity integer not null check (quantity between 1 and 1000000),
  -- Paid and held (pending) tickets. Kept by the order functions, never by hand.
  sold integer not null default 0 check (sold >= 0),
  max_per_order integer not null default 10 check (max_per_order between 1 and 100),
  sales_open_at timestamptz,
  sales_close_at timestamptz,
  votes_included integer not null default 0 check (votes_included between 0 and 100000),
  show_remaining boolean not null default false,
  visible boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  check (sold <= quantity),
  check (sales_close_at is null or sales_open_at is null or sales_close_at > sales_open_at)
);
create index ticket_types_event on public.ticket_types (event_id, position);
create unique index ticket_types_event_name on public.ticket_types (event_id, lower(name));

create trigger ticket_types_tenant_matches before insert or update on public.ticket_types
  for each row execute function private.event_tenant_matches();

-- Price changes after sales start apply to new orders only and are logged.
create or replace function private.ticket_types_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.price_minor <> old.price_minor or new.quantity <> old.quantity or new.votes_included <> old.votes_included) then
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (new.tenant_id, (select auth.uid()), 'ticket.type_changed', 'event', new.event_id::text,
        jsonb_build_object('event_id', new.event_id, 'ticket_type', new.name,
          'price_from', old.price_minor, 'price_to', new.price_minor, 'quantity_from', old.quantity, 'quantity_to', new.quantity,
          'votes_from', old.votes_included, 'votes_to', new.votes_included));
  elsif tg_op = 'INSERT' then
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (new.tenant_id, (select auth.uid()), 'ticket.type_added', 'event', new.event_id::text,
        jsonb_build_object('event_id', new.event_id, 'ticket_type', new.name, 'price', new.price_minor, 'quantity', new.quantity));
  end if;
  return new;
end;
$$;
create trigger ticket_types_log after insert or update on public.ticket_types
  for each row execute function private.ticket_types_log();

-- Quantity can never drop below what is already sold or held.
create or replace function private.ticket_types_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quantity < old.sold then
    raise exception 'Already % sold or held. Set at least that many.', old.sold using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger ticket_types_guard before update on public.ticket_types
  for each row when (new.quantity is distinct from old.quantity) execute function private.ticket_types_guard();

alter table public.ticket_types enable row level security;
grant select on public.ticket_types to anon, authenticated;
grant insert, delete on public.ticket_types to authenticated;
grant update (name, description, price_minor, quantity, max_per_order, sales_open_at, sales_close_at, votes_included, show_remaining, visible, position)
  on public.ticket_types to authenticated;
create policy ticket_types_select_team on public.ticket_types for select to authenticated using (private.is_member(tenant_id));
create policy ticket_types_select_public on public.ticket_types for select to anon, authenticated
  using (visible and exists (select 1 from public.events e where e.id = event_id and e.status <> 'draft'));
create policy ticket_types_insert on public.ticket_types for insert to authenticated
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
create policy ticket_types_update on public.ticket_types for update to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
-- A type that has sold anything cannot be deleted (hide it instead).
create policy ticket_types_delete on public.ticket_types for delete to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]) and sold = 0);

-- ---------------------------------------------------------------------------
-- Orders and tickets
-- ---------------------------------------------------------------------------
create table public.ticket_orders (
  id uuid primary key default gen_random_uuid(),
  -- Also the Paystack reference. Random and unguessable: it opens the buyer's tickets page.
  reference text not null unique check (reference ~ '^TK-[0-9A-Z]{12}$'),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  buyer_name text not null check (char_length(buyer_name) between 1 and 80),
  buyer_phone text check (buyer_phone ~ '^\+?[0-9]{7,15}$'),
  buyer_email text check (buyer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(buyer_email) <= 254),
  amount_minor bigint not null check (amount_minor >= 0),
  fee_minor bigint not null default 0 check (fee_minor >= 0),
  currency char(3) not null,
  method text check (method in ('mobile_money', 'card')),
  channel public.vote_channel not null default 'web',
  status public.order_status not null default 'pending',
  paid_with text check (char_length(paid_with) <= 60),
  payer_key text check (char_length(payer_key) <= 120),
  failure_reason text check (char_length(failure_reason) <= 200),
  -- From the verified payment (team only).
  provider_ref text,
  provider_fee_minor bigint,
  provider_data jsonb,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (amount_minor > 0 or method is null)
);
create index ticket_orders_event on public.ticket_orders (event_id, created_at desc);
create index ticket_orders_pending on public.ticket_orders (created_at) where status = 'pending';

create table public.ticket_order_items (
  order_id uuid not null references public.ticket_orders (id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types (id),
  quantity integer not null check (quantity between 1 and 100),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  primary key (order_id, ticket_type_id)
);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  order_id uuid not null references public.ticket_orders (id) on delete cascade,
  ticket_type_id uuid not null references public.ticket_types (id),
  -- In the QR and on the ticket ("TK-8F3A-91C2"). Random, unguessable, unique.
  code text not null unique check (code ~ '^TK-[0-9A-F]{4}-[0-9A-F]{4}$'),
  -- "1 of 2" on the order.
  number integer not null,
  of_count integer not null,
  holder_name text not null,
  votes_left integer not null default 0 check (votes_left >= 0),
  checked_in_at timestamptz,
  checked_in_by uuid references auth.users (id) on delete set null,
  gate text check (char_length(gate) <= 40),
  created_at timestamptz not null default now()
);
create index tickets_event on public.tickets (event_id, holder_name);
create index tickets_order on public.tickets (order_id);

alter table public.ticket_orders enable row level security;
alter table public.ticket_order_items enable row level security;
alter table public.tickets enable row level security;
revoke all on public.ticket_orders, public.ticket_order_items, public.tickets from anon;
revoke insert, update, delete on public.ticket_orders, public.ticket_order_items, public.tickets from authenticated;
grant select on public.ticket_orders, public.ticket_order_items, public.tickets to authenticated;
create policy ticket_orders_select on public.ticket_orders for select to authenticated using (private.is_member(tenant_id));
create policy ticket_items_select on public.ticket_order_items for select to authenticated
  using (exists (select 1 from public.ticket_orders o where o.id = order_id and private.is_member(o.tenant_id)));
create policy tickets_select on public.tickets for select to authenticated using (private.is_member(tenant_id));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Cryptographically random characters (gen_random_uuid is built on a strong random source).
create or replace function private.random_hex(p_len integer)
returns text
language sql
volatile
set search_path = ''
as $$
  select upper(substr(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 1, p_len));
$$;

-- Give back held stock for an order that will not be paid.
create or replace function private.release_ticket_stock(p_order uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ticket_types t set sold = greatest(0, t.sold - i.quantity)
  from public.ticket_order_items i
  where i.order_id = p_order and i.ticket_type_id = t.id;
$$;

-- Issue the tickets of a paid order: one per seat, with free votes from the type.
create or replace function private.issue_tickets(p_order uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ticket_orders;
  i record;
  v_total integer;
  v_n integer := 0;
  v_code text;
  k integer;
begin
  select * into o from public.ticket_orders where id = p_order;
  if exists (select 1 from public.tickets where order_id = p_order) then
    return;
  end if;
  select coalesce(sum(quantity), 0) into v_total from public.ticket_order_items where order_id = p_order;
  for i in
    select it.ticket_type_id, it.quantity, t.votes_included, t.position
    from public.ticket_order_items it join public.ticket_types t on t.id = it.ticket_type_id
    where it.order_id = p_order order by t.position, t.name
  loop
    for k in 1..i.quantity loop
      v_n := v_n + 1;
      loop
        v_code := 'TK-' || private.random_hex(4) || '-' || private.random_hex(4);
        exit when not exists (select 1 from public.tickets x where x.code = v_code);
      end loop;
      insert into public.tickets (tenant_id, event_id, order_id, ticket_type_id, code, number, of_count, holder_name, votes_left)
        values (o.tenant_id, o.event_id, o.id, i.ticket_type_id, v_code, v_n, v_total, o.buyer_name, i.votes_included);
    end loop;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- B8: start an order (anyone). p_items: [{"type": "<ticket type id>", "quantity": 2}, …]
-- ---------------------------------------------------------------------------
create or replace function public.start_ticket_order(
  p_event uuid, p_items jsonb, p_name text, p_phone text, p_email text, p_method text, p_channel public.vote_channel default 'web'
)
returns table (reference text, status public.order_status, amount_minor bigint, fee_minor bigint, currency char(3), subaccount text, event_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  t public.ticket_types;
  it jsonb;
  v_qty integer;
  v_total bigint := 0;
  v_count integer := 0;
  v_fee integer;
  v_sub text;
  v_ref text;
  v_order uuid;
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_email text := lower(nullif(trim(coalesce(p_email, '')), ''));
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_status public.order_status := 'pending';
  v_fee_minor bigint;
begin
  select * into e from public.events where id = p_event;
  if not found or e.status = 'draft' then
    raise exception 'Event not found' using errcode = 'no_data_found';
  end if;
  if e.status = 'closed' then
    raise exception 'Ticket sales have closed' using errcode = 'check_violation';
  end if;
  if e.status = 'paused' then
    raise exception 'Ticket sales are paused. Back soon.' using errcode = 'check_violation';
  end if;
  if p_channel not in ('web', 'embed') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if v_name is null or char_length(v_name) > 80 then
    raise exception 'Enter your name' using errcode = 'check_violation';
  end if;
  if v_email is null or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter your email. We send your tickets there.' using errcode = 'check_violation';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then
    raise exception 'Enter a full phone number' using errcode = 'check_violation';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 20 then
    raise exception 'Choose at least one ticket' using errcode = 'check_violation';
  end if;

  -- Reference first so items can point at the order.
  loop
    v_ref := 'TK-' || private.random_hex(12);
    exit when not exists (select 1 from public.ticket_orders o where o.reference = v_ref);
  end loop;
  insert into public.ticket_orders (reference, tenant_id, event_id, buyer_name, buyer_phone, buyer_email, amount_minor, currency, channel)
    values (v_ref, e.tenant_id, e.id, v_name, v_phone, v_email, 0, e.currency, p_channel)
    returning id into v_order;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((it ->> 'quantity')::integer, 0);
    if v_qty = 0 then
      continue;
    end if;
    -- Lock the type so two buyers cannot take the last seat.
    select * into t from public.ticket_types where id = (it ->> 'type')::uuid and event_id = e.id and visible for update;
    if not found then
      raise exception 'Ticket not found' using errcode = 'no_data_found';
    end if;
    if v_qty < 0 or v_qty > t.max_per_order then
      raise exception 'You can buy up to % % tickets in one order', t.max_per_order, t.name using errcode = 'check_violation';
    end if;
    if (t.sales_open_at is not null and t.sales_open_at > now()) then
      raise exception '% tickets are not on sale yet', t.name using errcode = 'check_violation';
    end if;
    if (t.sales_close_at is not null and t.sales_close_at <= now()) then
      raise exception '% ticket sales have closed', t.name using errcode = 'check_violation';
    end if;
    if t.sold + v_qty > t.quantity then
      raise exception '% %', t.name, case when t.quantity - t.sold <= 0 then 'is sold out' else format('has only %s left', t.quantity - t.sold) end using errcode = 'check_violation';
    end if;
    update public.ticket_types set sold = sold + v_qty where id = t.id;
    insert into public.ticket_order_items (order_id, ticket_type_id, quantity, unit_price_minor) values (v_order, t.id, v_qty, t.price_minor);
    v_total := v_total + t.price_minor * v_qty;
    v_count := v_count + v_qty;
  end loop;
  if v_count = 0 then
    raise exception 'Choose at least one ticket' using errcode = 'check_violation';
  end if;

  if v_total > 0 then
    if p_method not in ('mobile_money', 'card') then
      raise exception 'Choose mobile money or card' using errcode = 'check_violation';
    end if;
    select tn.payout_subaccount into v_sub from public.tenants tn where tn.id = e.tenant_id;
    if v_sub is null then
      raise exception 'Payments are not set up for this event' using errcode = 'check_violation';
    end if;
    select fee_basis_points into v_fee from private.platform_settings;
    v_fee_minor := round(v_total * v_fee / 10000.0)::bigint;
    update public.ticket_orders set amount_minor = v_total, fee_minor = v_fee_minor, method = p_method where id = v_order;
  else
    -- Free tickets: issued at once.
    v_fee_minor := 0;
    v_status := 'paid';
    update public.ticket_orders set status = 'paid', paid_at = now() where id = v_order;
    perform private.issue_tickets(v_order);
  end if;

  return query select v_ref, v_status, v_total, v_fee_minor, e.currency, v_sub, e.slug;
end;
$$;

-- Server-only: after the signed webhook and a status check (same rules as credit_vote_order).
create or replace function public.credit_ticket_order(
  p_reference text, p_provider_ref text, p_amount_minor bigint, p_currency text, p_paid_at timestamptz,
  p_paid_with text, p_payer_key text, p_provider_fee_minor bigint, p_data jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ticket_orders;
  t record;
begin
  select * into o from public.ticket_orders where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  if o.status in ('paid', 'refunded') then
    return 'already';
  end if;
  if p_amount_minor <> o.amount_minor or upper(p_currency) <> o.currency then
    if o.status = 'pending' then
      perform private.release_ticket_stock(o.id);
    end if;
    update public.ticket_orders set status = 'failed', failure_reason = 'Amount did not match' where id = o.id;
    insert into public.audit_log (tenant_id, action, target_type, target_id, data)
      values (o.tenant_id, 'payment.mismatch', 'ticket_order', o.reference,
        jsonb_build_object('event_id', o.event_id, 'expected', o.amount_minor, 'got', p_amount_minor, 'currency', p_currency));
    return 'mismatch';
  end if;
  -- A failed or abandoned order already gave its seats back: take them again if they are still there.
  if o.status in ('failed', 'abandoned') then
    for t in select i.ticket_type_id, i.quantity from public.ticket_order_items i where i.order_id = o.id loop
      update public.ticket_types set sold = sold + t.quantity where id = t.ticket_type_id and sold + t.quantity <= quantity;
      if not found then
        insert into public.audit_log (tenant_id, action, target_type, target_id, data)
          values (o.tenant_id, 'payment.oversold', 'ticket_order', o.reference, jsonb_build_object('event_id', o.event_id));
        update public.ticket_types set quantity = sold + t.quantity, sold = sold + t.quantity where id = t.ticket_type_id;
      end if;
    end loop;
  end if;

  update public.ticket_orders
    set status = 'paid', paid_at = p_paid_at, paid_with = left(p_paid_with, 60), payer_key = left(p_payer_key, 120), failure_reason = null,
        provider_ref = p_provider_ref, provider_fee_minor = p_provider_fee_minor, provider_data = coalesce(p_data, '{}'::jsonb)
    where id = o.id;
  perform private.issue_tickets(o.id);
  return 'credited';
end;
$$;

create or replace function public.fail_ticket_order(p_reference text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ticket_orders;
begin
  select * into o from public.ticket_orders where reference = p_reference for update;
  if not found or o.status <> 'pending' then
    return 'unchanged';
  end if;
  perform private.release_ticket_stock(o.id);
  update public.ticket_orders set status = 'failed', failure_reason = left(p_reason, 200) where id = o.id;
  return 'failed';
end;
$$;

-- Unpaid orders give their seats back after 30 minutes (run by the reconcile job and pg_cron).
create or replace function public.expire_ticket_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  o record;
  n integer := 0;
begin
  for o in select id from public.ticket_orders where status = 'pending' and created_at < now() - interval '30 minutes' for update skip locked loop
    perform private.release_ticket_stock(o.id);
    update public.ticket_orders set status = 'abandoned', failure_reason = 'Not paid in 30 minutes' where id = o.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

-- B8 "Your tickets": the buyer's page. The reference is random; it is the key to the tickets.
create or replace function public.ticket_order_view(p_reference text)
returns table (
  status public.order_status, buyer_name text, amount_minor bigint, currency char(3), paid_with text, paid_at timestamptz,
  created_at timestamptz, failure_reason text, event_slug text,
  code text, number integer, of_count integer, ticket_type text, votes_left integer, checked_in_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.status, o.buyer_name, o.amount_minor, o.currency, o.paid_with, o.paid_at, o.created_at, o.failure_reason, e.slug,
    t.code, t.number, t.of_count, tt.name, t.votes_left, t.checked_in_at
  from public.ticket_orders o
  join public.events e on e.id = o.event_id
  left join public.tickets t on t.order_id = o.id and o.status = 'paid'
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  where o.reference = upper(trim(p_reference))
  order by t.number;
$$;

-- ---------------------------------------------------------------------------
-- Check-in (staff with any role in the organiser)
-- ---------------------------------------------------------------------------
create or replace function public.check_in_ticket(p_event uuid, p_code text, p_gate text default null)
returns table (result text, holder_name text, ticket_type text, number integer, of_count integer, checked_in_at timestamptz, gate text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  t public.tickets;
  o public.ticket_orders;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_type text;
begin
  select * into e from public.events where id = p_event;
  if not found or not private.is_member(e.tenant_id) then
    raise exception 'Event not found' using errcode = 'insufficient_privilege';
  end if;
  -- Accept "TK-8F3A-91C2", "tk 8f3a 91c2" or the QR text.
  if v_code ~ '^TK[0-9A-F]{8}$' then
    v_code := 'TK-' || substr(v_code, 3, 4) || '-' || substr(v_code, 7, 4);
  else
    return query select 'not_found', null::text, null::text, null::integer, null::integer, null::timestamptz, null::text;
    return;
  end if;
  select * into t from public.tickets where code = v_code for update;
  if not found then
    return query select 'not_found', null::text, null::text, null::integer, null::integer, null::timestamptz, null::text;
    return;
  end if;
  select name into v_type from public.ticket_types where id = t.ticket_type_id;
  if t.event_id <> e.id then
    return query select 'wrong_event', null::text, null::text, null::integer, null::integer, null::timestamptz, null::text;
    return;
  end if;
  select * into o from public.ticket_orders where id = t.order_id;
  if o.status = 'refunded' then
    return query select 'refunded', t.holder_name, v_type, t.number, t.of_count, null::timestamptz, null::text;
    return;
  end if;
  if t.checked_in_at is not null then
    return query select 'used', t.holder_name, v_type, t.number, t.of_count, t.checked_in_at, t.gate;
    return;
  end if;
  update public.tickets set checked_in_at = now(), checked_in_by = (select auth.uid()), gate = left(nullif(trim(p_gate), ''), 40) where id = t.id;
  return query select 'valid', t.holder_name, v_type, t.number, t.of_count, now(), left(nullif(trim(p_gate), ''), 40);
end;
$$;

create or replace function public.ticket_stats(p_event uuid)
returns table (ticket_type_id uuid, name text, price_minor bigint, quantity integer, sold integer, paid integer, revenue_minor bigint, checked_in integer, votes_given bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select tt.id, tt.name, tt.price_minor, tt.quantity, tt.sold,
    (select count(*)::integer from public.tickets t join public.ticket_orders o on o.id = t.order_id where t.ticket_type_id = tt.id and o.status = 'paid'),
    (select coalesce(sum(i.quantity * i.unit_price_minor), 0) from public.ticket_order_items i join public.ticket_orders o on o.id = i.order_id where i.ticket_type_id = tt.id and o.status = 'paid'),
    (select count(*)::integer from public.tickets t where t.ticket_type_id = tt.id and t.checked_in_at is not null),
    tt.votes_included::bigint * (select count(*) from public.tickets t join public.ticket_orders o on o.id = t.order_id where t.ticket_type_id = tt.id and o.status = 'paid')
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where tt.event_id = p_event and private.is_member(e.tenant_id)
  order by tt.position, tt.created_at;
$$;

-- Owners refund a ticket order: tickets stop working, seats come back. Money is recovered by Paystack.
create or replace function public.refund_ticket_order(p_reference text, p_actor uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.ticket_orders;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'Enter a reason' using errcode = 'check_violation';
  end if;
  select * into o from public.ticket_orders where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  if o.status = 'refunded' then
    return 'already';
  end if;
  if o.status <> 'paid' then
    raise exception 'Only paid orders can be refunded' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.tenant_members m where m.tenant_id = o.tenant_id and m.user_id = p_actor and m.role = 'owner') then
    raise exception 'Only owners can refund' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.tickets t where t.order_id = o.id and t.checked_in_at is not null) then
    raise exception 'A ticket on this order was already used at the gate' using errcode = 'check_violation';
  end if;
  perform private.release_ticket_stock(o.id);
  update public.ticket_orders set status = 'refunded' where id = o.id;
  update public.tickets set votes_left = 0 where order_id = o.id;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (o.tenant_id, p_actor, 'payment.refunded', 'ticket_order', o.reference, left(v_reason, 300),
      jsonb_build_object('event_id', o.event_id, 'amount_minor', o.amount_minor, 'currency', o.currency));
  return 'refunded';
end;
$$;

-- ---------------------------------------------------------------------------
-- Free votes that come with a ticket: spent with the ticket code on the vote screen.
-- ---------------------------------------------------------------------------
create or replace function public.ticket_votes_left(p_code text)
returns table (votes_left integer, event_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select t.votes_left, t.event_id from public.tickets t join public.ticket_orders o on o.id = t.order_id
  where t.code = upper(trim(p_code)) and o.status = 'paid';
$$;

create or replace function public.spend_ticket_votes(p_code text, p_category uuid, p_contestant uuid, p_votes integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tickets;
  c public.categories;
  e public.events;
begin
  select tk.* into t from public.tickets tk join public.ticket_orders o on o.id = tk.order_id
    where tk.code = upper(trim(p_code)) and o.status = 'paid' for update of tk;
  if not found then
    raise exception 'No ticket has this code' using errcode = 'no_data_found';
  end if;
  if p_votes is null or p_votes < 1 then
    raise exception 'Choose how many votes' using errcode = 'check_violation';
  end if;
  if p_votes > t.votes_left then
    raise exception 'This ticket has % free votes left', t.votes_left using errcode = 'check_violation';
  end if;
  select * into c from public.categories where id = p_category and visible and deleted_at is null;
  if not found or c.event_id <> t.event_id then
    raise exception 'Category not found' using errcode = 'no_data_found';
  end if;
  select * into e from public.events where id = c.event_id;
  if e.type <> 'paid_voting' then
    raise exception 'This event has no voting' using errcode = 'check_violation';
  end if;
  if e.status <> 'live' or (e.opens_at is not null and e.opens_at > now()) or (e.closes_at is not null and e.closes_at <= now()) then
    raise exception 'Voting is not open' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
    where ce.category_id = c.id and ce.contestant_id = p_contestant and k.visible and k.deleted_at is null
  ) then
    raise exception 'Contestant not found' using errcode = 'no_data_found';
  end if;
  update public.tickets set votes_left = votes_left - p_votes where id = t.id;
  insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason)
    values (e.tenant_id, e.id, c.id, p_contestant, p_votes, 'ticket', 'Free votes on ticket ' || t.code);
  return t.votes_left - p_votes;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access to functions
-- ---------------------------------------------------------------------------
revoke execute on function public.start_ticket_order(uuid, jsonb, text, text, text, text, public.vote_channel) from public;
revoke execute on function public.credit_ticket_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.fail_ticket_order(text, text) from public, anon, authenticated;
revoke execute on function public.expire_ticket_orders() from public, anon, authenticated;
revoke execute on function public.ticket_order_view(text) from public;
revoke execute on function public.check_in_ticket(uuid, text, text) from public, anon;
revoke execute on function public.ticket_stats(uuid) from public, anon;
revoke execute on function public.refund_ticket_order(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.ticket_votes_left(text) from public;
revoke execute on function public.spend_ticket_votes(text, uuid, uuid, integer) from public;
revoke execute on function private.random_hex(integer) from public, anon, authenticated;
revoke execute on function private.release_ticket_stock(uuid) from public, anon, authenticated;
revoke execute on function private.issue_tickets(uuid) from public, anon, authenticated;

grant execute on function public.start_ticket_order(uuid, jsonb, text, text, text, text, public.vote_channel) to anon, authenticated;
grant execute on function public.credit_ticket_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) to service_role;
grant execute on function public.fail_ticket_order(text, text) to service_role;
grant execute on function public.expire_ticket_orders() to service_role;
grant execute on function public.ticket_order_view(text) to anon, authenticated;
grant execute on function public.check_in_ticket(uuid, text, text) to authenticated;
grant execute on function public.ticket_stats(uuid) to authenticated;
grant execute on function public.refund_ticket_order(text, uuid, text) to service_role;
grant execute on function public.ticket_votes_left(text) to anon, authenticated;
grant execute on function public.spend_ticket_votes(text, uuid, uuid, integer) to anon, authenticated;

-- Expire unpaid orders every 5 minutes on the hosted database.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('votex-ticket-expiry', '*/5 * * * *', 'select public.expire_ticket_orders()');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Publishing: tickets-only events need a start time and a ticket type; no closing time.
-- ---------------------------------------------------------------------------
create or replace function public.event_publish_problems(p_event uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.events;
  v_out text[] := '{}';
  v_paid boolean;
begin
  select * into e from public.events where id = p_event;
  if not found or not private.is_member(e.tenant_id) then
    raise exception 'Event not found' using errcode = 'insufficient_privilege';
  end if;
  v_paid := e.type = 'paid_voting'
    or (e.type = 'nominations' and e.nomination_fee_minor is not null)
    or exists (select 1 from public.ticket_types t where t.event_id = e.id and t.price_minor > 0);
  if e.type = 'tickets' then
    if e.opens_at is null then
      v_out := array_append(v_out, 'dates');
    end if;
    if not exists (select 1 from public.ticket_types t where t.event_id = e.id and t.visible) then
      v_out := array_append(v_out, 'tickets');
    end if;
  elsif e.opens_at is null or e.closes_at is null then
    v_out := array_append(v_out, 'dates');
  elsif e.closes_at <= now() then
    v_out := array_append(v_out, 'dates_past');
  end if;
  if e.type = 'paid_voting' and e.price_minor is null then
    v_out := array_append(v_out, 'price');
  end if;
  if e.type in ('paid_voting', 'free_poll', 'election') and not exists (
    select 1
    from public.category_entries ce
    join public.categories c on c.id = ce.category_id and c.deleted_at is null
    join public.contestants k on k.id = ce.contestant_id and k.deleted_at is null
    where c.event_id = e.id
  ) then
    v_out := array_append(v_out, 'contestant');
  end if;
  if e.type = 'election' and not exists (select 1 from public.register_voters r where r.event_id = e.id and not r.blocked) then
    v_out := array_append(v_out, 'register');
  end if;
  if v_paid and not exists (select 1 from public.tenants t where t.id = e.tenant_id and t.payout_subaccount is not null) then
    v_out := array_append(v_out, 'payout');
  end if;
  return v_out;
end;
$$;
