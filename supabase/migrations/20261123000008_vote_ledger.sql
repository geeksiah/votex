-- Paid voting (master plan §4 Flow A, §5, §6, §7).
-- A voter starts an order; Paystack takes the money; a verified webhook credits the order exactly once.
-- Votes live in an append-only ledger. Running totals per category and contestant feed results and the
-- dashboard. Nothing here trusts the browser: price, amount and status are worked out in the database.

-- Platform settings (P4). One row. Read only by server functions.
create table private.platform_settings (
  id boolean primary key default true check (id),
  -- Votex fee as basis points of each payment (1000 = 10%). Example value until pricing is set.
  fee_basis_points integer not null default 1000 check (fee_basis_points between 0 and 5000)
);
insert into private.platform_settings default values;

create type public.order_status as enum ('pending', 'paid', 'failed', 'abandoned', 'refunded');
create type public.vote_channel as enum ('web', 'embed', 'ussd', 'ticket', 'offline');

create table public.vote_orders (
  id uuid primary key default gen_random_uuid(),
  -- Shown to voters and on receipts, e.g. VX-3QF9D7K2. Also the Paystack reference.
  reference text not null unique check (reference ~ '^VX-[0-9A-Z]{8}$'),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  contestant_id uuid not null references public.contestants (id),
  votes integer not null check (votes between 1 and 100000),
  unit_price_minor bigint not null check (unit_price_minor > 0),
  amount_minor bigint not null check (amount_minor > 0),
  fee_minor bigint not null check (fee_minor >= 0),
  currency char(3) not null,
  method text not null check (method in ('mobile_money', 'card')),
  channel public.vote_channel not null default 'web',
  status public.order_status not null default 'pending',
  -- Filled from the verified payment: "MTN MoMo · 024 ••• 318" or "Visa · •••• 4081".
  paid_with text check (char_length(paid_with) <= 60),
  payer_key text check (char_length(payer_key) <= 120),
  failure_reason text check (char_length(failure_reason) <= 200),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  check (amount_minor = unit_price_minor * votes)
);
create index vote_orders_event_idx on public.vote_orders (event_id, created_at desc);
create index vote_orders_pending_idx on public.vote_orders (created_at) where status = 'pending';

-- One row per verified payment. Raw provider data stays with the team only.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.vote_orders (id),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  provider text not null default 'paystack',
  provider_ref text not null,
  amount_minor bigint not null,
  currency char(3) not null,
  provider_fee_minor bigint,
  data jsonb not null default '{}'::jsonb,
  paid_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (provider, provider_ref)
);

-- The vote ledger: append-only. Corrections are reversal rows (negative votes) with a reason and actor.
create table public.votes (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  contestant_id uuid not null references public.contestants (id),
  order_id uuid unique references public.vote_orders (id),
  votes integer not null check (votes <> 0),
  channel public.vote_channel not null,
  reason text check (char_length(reason) <= 300),
  actor_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index votes_event_idx on public.votes (event_id, created_at);

create or replace function private.ledger_is_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The vote ledger cannot be changed' using errcode = 'insufficient_privilege';
end;
$$;
create trigger votes_append_only before update or delete on public.votes
  for each row execute function private.ledger_is_append_only();

-- Running totals (show-night load: results read these, never count rows).
create table public.vote_totals (
  category_id uuid not null references public.categories (id) on delete cascade,
  contestant_id uuid not null references public.contestants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  votes bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (category_id, contestant_id)
);
create index vote_totals_event_idx on public.vote_totals (event_id);

create or replace function private.add_to_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.vote_totals (category_id, contestant_id, event_id, tenant_id, votes)
  values (new.category_id, new.contestant_id, new.event_id, new.tenant_id, new.votes)
  on conflict (category_id, contestant_id)
  do update set votes = public.vote_totals.votes + excluded.votes, updated_at = now();
  return new;
end;
$$;
create trigger votes_add_to_totals after insert on public.votes
  for each row execute function private.add_to_totals();

-- ---------------------------------------------------------------------------
-- Price: category, then the open public round, then the event (master plan §3).
-- ---------------------------------------------------------------------------
create or replace function private.vote_price(p_category uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    c.price_minor,
    (select r.price_minor from public.rounds r
      where r.event_id = c.event_id and r.mode = 'public' and r.price_minor > 0
        and (r.opens_at is null or r.opens_at <= now()) and (r.closes_at is null or r.closes_at > now())
      order by r.position limit 1),
    e.price_minor
  )
  from public.categories c join public.events e on e.id = c.event_id
  where c.id = p_category;
$$;

-- ---------------------------------------------------------------------------
-- Voter actions
-- ---------------------------------------------------------------------------

-- A2 → A3: start an order. Anyone may call it; the database checks everything and sets the price.
create or replace function public.start_vote_order(
  p_category uuid, p_contestant uuid, p_votes integer, p_method text, p_channel public.vote_channel default 'web'
)
returns table (reference text, amount_minor bigint, fee_minor bigint, currency char(3), subaccount text, event_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.categories;
  e public.events;
  v_price bigint;
  v_ref text;
  v_fee integer;
  v_sub text;
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  i integer;
begin
  if p_votes is null or p_votes < 1 or p_votes > 100000 then
    raise exception 'Choose between 1 and 100,000 votes' using errcode = 'check_violation';
  end if;
  if p_method not in ('mobile_money', 'card') then
    raise exception 'Choose mobile money or card' using errcode = 'check_violation';
  end if;
  if p_channel not in ('web', 'embed') then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;

  select * into c from public.categories where id = p_category and visible and deleted_at is null;
  if not found then
    raise exception 'Category not found' using errcode = 'no_data_found';
  end if;
  select * into e from public.events where id = c.event_id;
  if e.type <> 'paid_voting' then
    raise exception 'This event has no paid voting' using errcode = 'check_violation';
  end if;
  if e.status = 'paused' then
    raise exception 'Voting is paused. Back soon.' using errcode = 'check_violation';
  end if;
  if e.status <> 'live' or (e.opens_at is not null and e.opens_at > now()) then
    raise exception 'Voting has not started' using errcode = 'check_violation';
  end if;
  if e.closes_at is not null and e.closes_at <= now() then
    raise exception 'Voting has closed' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
    where ce.category_id = c.id and ce.contestant_id = p_contestant and k.visible and k.deleted_at is null
  ) then
    raise exception 'Contestant not found' using errcode = 'no_data_found';
  end if;
  select t.payout_subaccount into v_sub from public.tenants t where t.id = e.tenant_id;
  if v_sub is null then
    raise exception 'Payments are not set up for this event' using errcode = 'check_violation';
  end if;

  v_price := private.vote_price(c.id);
  if v_price is null or v_price <= 0 then
    raise exception 'No price set' using errcode = 'check_violation';
  end if;
  select fee_basis_points into v_fee from private.platform_settings;

  loop
    v_ref := 'VX-';
    for i in 1..8 loop
      v_ref := v_ref || substr(v_alphabet, 1 + floor(random() * 32)::integer, 1);
    end loop;
    exit when not exists (select 1 from public.vote_orders o where o.reference = v_ref);
  end loop;

  insert into public.vote_orders (reference, tenant_id, event_id, category_id, contestant_id, votes,
    unit_price_minor, amount_minor, fee_minor, currency, method, channel)
  values (v_ref, e.tenant_id, e.id, c.id, p_contestant, p_votes,
    v_price, v_price * p_votes, round(v_price * p_votes * v_fee / 10000.0)::bigint, e.currency, p_method, p_channel);

  return query select v_ref, v_price * p_votes, round(v_price * p_votes * v_fee / 10000.0)::bigint, e.currency, v_sub, e.slug;
end;
$$;

-- A4 / A5: what the voter sees about their own order. The reference is random and unguessable.
create or replace function public.vote_order_status(p_reference text)
returns table (
  status public.order_status, votes integer, amount_minor bigint, currency char(3), paid_with text, paid_at timestamptz,
  created_at timestamptz, failure_reason text, contestant_id uuid, contestant_name text, contestant_code text,
  photo_path text, category_id uuid, category_name text, event_slug text
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.status, o.votes, o.amount_minor, o.currency, o.paid_with, o.paid_at, o.created_at, o.failure_reason,
    k.id, k.name, k.code, k.photo_path, c.id, c.name, e.slug
  from public.vote_orders o
  join public.contestants k on k.id = o.contestant_id
  join public.categories c on c.id = o.category_id
  join public.events e on e.id = o.event_id
  where o.reference = upper(trim(p_reference));
$$;

-- B5: public results. Follows the event's results setting; elections and hidden results show after close.
create or replace function public.event_results(p_event uuid)
returns table (category_id uuid, contestant_id uuid, votes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select t.category_id, t.contestant_id, t.votes
  from public.vote_totals t
  join public.events e on e.id = t.event_id
  join public.categories c on c.id = t.category_id and c.visible and c.deleted_at is null
  join public.contestants k on k.id = t.contestant_id and k.visible and k.deleted_at is null
  where t.event_id = p_event
    and e.status <> 'draft'
    and (
      e.status = 'closed'
      or (e.type <> 'election' and e.show_live_results
          and (e.hide_results_last_hours is null or e.closes_at is null
               or now() < e.closes_at - make_interval(hours => e.hide_results_last_hours)))
    );
$$;

-- ---------------------------------------------------------------------------
-- Server-only: called by the payment webhook after the signature and the status check.
-- ---------------------------------------------------------------------------
create or replace function public.credit_vote_order(
  p_reference text, p_provider_ref text, p_amount_minor bigint, p_currency text, p_paid_at timestamptz,
  p_paid_with text, p_payer_key text, p_provider_fee_minor bigint, p_data jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.vote_orders;
begin
  select * into o from public.vote_orders where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  -- Each payment is credited once, however many times the webhook arrives.
  if o.status = 'paid' then
    return 'already';
  end if;
  if p_amount_minor <> o.amount_minor or upper(p_currency) <> o.currency then
    update public.vote_orders set status = 'failed', failure_reason = 'Amount did not match' where id = o.id;
    insert into public.audit_log (tenant_id, action, target_type, target_id, data)
      values (o.tenant_id, 'payment.mismatch', 'vote_order', o.reference,
        jsonb_build_object('expected', o.amount_minor, 'got', p_amount_minor, 'currency', p_currency));
    return 'mismatch';
  end if;

  update public.vote_orders
    set status = 'paid', paid_at = p_paid_at, paid_with = left(p_paid_with, 60), payer_key = left(p_payer_key, 120),
        failure_reason = null
    where id = o.id;
  insert into public.payments (order_id, tenant_id, event_id, provider_ref, amount_minor, currency, provider_fee_minor, data, paid_at)
    values (o.id, o.tenant_id, o.event_id, p_provider_ref, p_amount_minor, upper(p_currency), p_provider_fee_minor,
      coalesce(p_data, '{}'::jsonb), p_paid_at);
  insert into public.votes (tenant_id, event_id, category_id, contestant_id, order_id, votes, channel)
    values (o.tenant_id, o.event_id, o.category_id, o.contestant_id, o.id, o.votes, o.channel);
  return 'credited';
end;
$$;

create or replace function public.fail_vote_order(p_reference text, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.vote_orders set status = 'failed', failure_reason = left(p_reason, 200)
    where reference = p_reference and status = 'pending';
  return case when found then 'failed' else 'unchanged' end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
alter table private.platform_settings enable row level security;
alter table public.vote_orders enable row level security;
alter table public.payments enable row level security;
alter table public.votes enable row level security;
alter table public.vote_totals enable row level security;

revoke all on private.platform_settings from public, anon, authenticated;
grant select on public.vote_orders, public.votes, public.vote_totals to authenticated;
grant select on public.payments to authenticated;
revoke insert, update, delete, truncate on public.vote_orders, public.payments, public.votes, public.vote_totals from authenticated, anon;
revoke all on public.vote_orders, public.payments, public.votes, public.vote_totals from anon;

-- The team reads its own event's orders, ledger and totals. Raw payment data: owners, admins, finance.
create policy vote_orders_team on public.vote_orders for select to authenticated using (private.is_member(tenant_id));
create policy votes_team on public.votes for select to authenticated using (private.is_member(tenant_id));
create policy vote_totals_team on public.vote_totals for select to authenticated using (private.is_member(tenant_id));
create policy payments_team on public.payments for select to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin', 'finance']::public.member_role[]));

revoke execute on function private.vote_price(uuid) from public, anon, authenticated;
revoke execute on function public.start_vote_order(uuid, uuid, integer, text, public.vote_channel) from public;
revoke execute on function public.vote_order_status(text) from public;
revoke execute on function public.event_results(uuid) from public;
revoke execute on function public.credit_vote_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.fail_vote_order(text, text) from public, anon, authenticated;
grant execute on function public.start_vote_order(uuid, uuid, integer, text, public.vote_channel) to anon, authenticated;
grant execute on function public.vote_order_status(text) to anon, authenticated;
grant execute on function public.event_results(uuid) to anon, authenticated;
grant execute on function public.credit_vote_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) to service_role;
grant execute on function public.fail_vote_order(text, text) to service_role;

-- Live results push: totals change → clients subscribed to the event refresh (Supabase Realtime).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.vote_totals;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- O4 overview numbers for the team (read from the ledger and orders; members of the organiser only).
-- ---------------------------------------------------------------------------
create or replace function public.event_overview_stats(p_event uuid)
returns table (votes bigint, votes_today bigint, revenue_minor bigint, after_fees_minor bigint, voters bigint, voters_today bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (select id from public.events where id = p_event and private.is_member(tenant_id)),
  v as (
    select coalesce(sum(x.votes), 0)::bigint as votes,
      coalesce(sum(x.votes) filter (where x.created_at >= date_trunc('day', now())), 0)::bigint as votes_today
    from public.votes x join e on e.id = x.event_id
  ),
  o as (
    select coalesce(sum(p.amount_minor), 0)::bigint as revenue,
      coalesce(sum(p.amount_minor - p.fee_minor - coalesce(y.provider_fee_minor, 0)), 0)::bigint as after_fees
    from public.vote_orders p join e on e.id = p.event_id
    left join public.payments y on y.order_id = p.id
    where p.status = 'paid'
  ),
  firsts as (
    select p.payer_key, min(p.paid_at) as first_paid
    from public.vote_orders p join e on e.id = p.event_id
    where p.status = 'paid' and p.payer_key is not null
    group by p.payer_key
  )
  select v.votes, v.votes_today, o.revenue, o.after_fees,
    (select count(*) from firsts)::bigint,
    (select count(*) from firsts where first_paid >= date_trunc('day', now()))::bigint
  from v, o
  where exists (select 1 from e);
$$;

-- Votes per hour for the 24 hours up to now (or up to the close, once voting has closed).
create or replace function public.event_hourly_votes(p_event uuid)
returns table (hour timestamptz, votes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select id, date_trunc('hour', least(now(), coalesce(closes_at, now()))) as last_hour
    from public.events where id = p_event and private.is_member(tenant_id)
  )
  select g.h, coalesce(sum(x.votes), 0)::bigint
  from e
  cross join generate_series(e.last_hour - interval '23 hours', e.last_hour, interval '1 hour') as g(h)
  left join public.votes x on x.event_id = e.id and x.created_at >= g.h and x.created_at < g.h + interval '1 hour'
  group by g.h
  order by g.h;
$$;

revoke execute on function public.event_overview_stats(uuid) from public, anon;
revoke execute on function public.event_hourly_votes(uuid) from public, anon;
grant execute on function public.event_overview_stats(uuid) to authenticated;
grant execute on function public.event_hourly_votes(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- O14 Refunds. The server asks Paystack to refund first; then this records it: the order becomes
-- refunded and a reversal row takes the votes back out of the ledger, with who and why.
-- ---------------------------------------------------------------------------
create or replace function public.refund_vote_order(p_reference text, p_actor uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.vote_orders;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'Enter a reason' using errcode = 'check_violation';
  end if;
  select * into o from public.vote_orders where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  if o.status = 'refunded' then
    return 'already';
  end if;
  if o.status <> 'paid' then
    raise exception 'Only paid votes can be refunded' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.tenant_members m where m.tenant_id = o.tenant_id and m.user_id = p_actor and m.role = 'owner') then
    raise exception 'Only owners can refund' using errcode = 'insufficient_privilege';
  end if;
  update public.vote_orders set status = 'refunded' where id = o.id;
  insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason, actor_id)
    values (o.tenant_id, o.event_id, o.category_id, o.contestant_id, -o.votes, o.channel, left(v_reason, 300), p_actor);
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (o.tenant_id, p_actor, 'payment.refunded', 'vote_order', o.reference, left(v_reason, 300),
      jsonb_build_object('event_id', o.event_id, 'votes', o.votes, 'amount_minor', o.amount_minor, 'currency', o.currency));
  return 'refunded';
end;
$$;
revoke execute on function public.refund_vote_order(text, uuid, text) from public, anon, authenticated;
grant execute on function public.refund_vote_order(text, uuid, text) to service_role;
