-- Platform admin (P1–P8): Votex staff, per-client fee, suspension, client verification, platform settings and
-- a platform audit log. Staff work through server code with the service role after a staff check; nothing
-- here is open to organisers except submitting their own verification.

-- ---------------------------------------------------------------------------
-- Staff and audit
-- ---------------------------------------------------------------------------
create table public.platform_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'finance', 'compliance', 'support', 'operations')),
  scope text not null default 'All countries' check (char_length(scope) <= 60),
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
alter table public.platform_staff enable row level security;

create table public.platform_staff_invites (
  email text primary key check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role text not null check (role in ('owner', 'finance', 'compliance', 'support', 'operations')),
  scope text not null default 'All countries',
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.platform_staff_invites enable row level security;

create table public.platform_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null check (action ~ '^[a-z_]+(\.[a-z_]+)*$'),
  tenant_id uuid references public.tenants (id) on delete set null,
  target text,
  reason text check (char_length(reason) <= 300),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index platform_audit_time on public.platform_audit (created_at desc);
alter table public.platform_audit enable row level security;
-- No grants: staff pages read these with the service role after checking the staff row.

-- ---------------------------------------------------------------------------
-- Platform settings (P4)
-- ---------------------------------------------------------------------------
alter table private.platform_settings
  add column require_verification boolean not null default false,
  add column large_refund_minor bigint not null default 200000 check (large_refund_minor >= 0),
  add column sms_bulk_limit integer not null default 50 check (sms_bulk_limit between 1 and 10000),
  add column ussd_base text not null default '*800#' check (char_length(ussd_base) <= 12),
  add column settlement_wait_hours integer not null default 24 check (settlement_wait_hours between 0 and 168);

create or replace function public.platform_settings_get()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select to_jsonb(s) - 'id' from private.platform_settings s;
$$;

create or replace function public.platform_settings_set(p_changes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.platform_settings set
    fee_basis_points = coalesce((p_changes ->> 'fee_basis_points')::integer, fee_basis_points),
    require_verification = coalesce((p_changes ->> 'require_verification')::boolean, require_verification),
    large_refund_minor = coalesce((p_changes ->> 'large_refund_minor')::bigint, large_refund_minor),
    sms_bulk_limit = coalesce((p_changes ->> 'sms_bulk_limit')::integer, sms_bulk_limit),
    ussd_base = coalesce(p_changes ->> 'ussd_base', ussd_base),
    settlement_wait_hours = coalesce((p_changes ->> 'settlement_wait_hours')::integer, settlement_wait_hours);
end;
$$;

-- ---------------------------------------------------------------------------
-- Clients: fee, suspension, verification (P1–P3)
-- ---------------------------------------------------------------------------
alter table public.tenants
  add column fee_basis_points integer check (fee_basis_points between 0 and 5000),
  add column suspended_at timestamptz,
  add column suspended_reason text check (char_length(suspended_reason) <= 300),
  add column verification_status text not null default 'unverified' check (verification_status in ('unverified', 'waiting', 'more_needed', 'verified', 'rejected')),
  add column verification jsonb not null default '{}'::jsonb,
  add column verification_note text check (char_length(verification_note) <= 500),
  add column verification_submitted_at timestamptz,
  add column verified_at timestamptz;

-- Votex fee for one client: their agreed rate, else the platform fee.
create or replace function private.fee_bps(p_tenant uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select t.fee_basis_points from public.tenants t where t.id = p_tenant), (select s.fee_basis_points from private.platform_settings s));
$$;

create or replace function private.assert_active(p_tenant uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.tenants t where t.id = p_tenant and t.suspended_at is not null) then
    raise exception 'Payments for this organiser are on hold. Try again later.' using errcode = 'check_violation';
  end if;
end;
$$;

-- Organisers (owners) send their details for checking. Documents live in the private verification bucket.
create or replace function public.submit_verification(p_tenant uuid, p_data jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
begin
  select * into t from public.tenants where id = p_tenant for update;
  if not found or not private.has_role(p_tenant, array['owner']::public.member_role[]) then
    raise exception 'Only owners can send verification' using errcode = 'insufficient_privilege';
  end if;
  if t.verification_status = 'verified' then
    return 'verified';
  end if;
  if coalesce(trim(p_data ->> 'business_name'), '') = '' or coalesce(trim(p_data ->> 'id_number'), '') = '' or coalesce(p_data ->> 'id_path', '') = '' then
    raise exception 'Add the business name, the owner''s ID number and a photo of the ID' using errcode = 'check_violation';
  end if;
  if split_part(p_data ->> 'id_path', '/', 1) <> p_tenant::text
     or (p_data ? 'certificate_path' and coalesce(p_data ->> 'certificate_path', '') <> '' and split_part(p_data ->> 'certificate_path', '/', 1) <> p_tenant::text) then
    raise exception 'Upload the documents again' using errcode = 'check_violation';
  end if;
  update public.tenants
    set verification = jsonb_strip_nulls(jsonb_build_object(
          'business_name', left(trim(p_data ->> 'business_name'), 120),
          'registration_number', nullif(left(trim(coalesce(p_data ->> 'registration_number', '')), 40), ''),
          'id_type', left(coalesce(p_data ->> 'id_type', 'Ghana Card'), 30),
          'id_number', left(trim(p_data ->> 'id_number'), 40),
          'id_path', p_data ->> 'id_path',
          'certificate_path', nullif(p_data ->> 'certificate_path', ''),
          'owner_name', nullif(left(trim(coalesce(p_data ->> 'owner_name', '')), 80), ''),
          'town', nullif(left(trim(coalesce(p_data ->> 'town', '')), 60), ''))),
        verification_status = 'waiting', verification_submitted_at = now(), verification_note = null
    where id = p_tenant;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
    values (p_tenant, (select auth.uid()), 'verification.submitted', 'tenant', p_tenant::text, '{}');
  return 'waiting';
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;
create policy verification_docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'verification-docs' and private.has_role(private.path_tenant(name), array['owner']::public.member_role[]));
create policy verification_docs_select on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and private.has_role(private.path_tenant(name), array['owner']::public.member_role[]));

-- Publishing paid events needs a verified organiser when the platform says so.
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
  if e.type = 'nominations' and not exists (select 1 from public.categories c where c.event_id = e.id and c.deleted_at is null and c.visible) then
    v_out := array_append(v_out, 'category');
  end if;
  if e.type in ('paid_voting', 'free_poll', 'election') and not exists (
    select 1
    from public.category_entries ce
    join public.categories c on c.id = ce.category_id and c.deleted_at is null
    join public.contestants k on k.id = ce.contestant_id and k.deleted_at is null
    where c.event_id = e.id
  ) and not (e.type = 'paid_voting' and e.nominations_open_at is not null) then
    v_out := array_append(v_out, 'contestant');
  end if;
  if e.type = 'election' and not exists (select 1 from public.register_voters r where r.event_id = e.id and not r.blocked) then
    v_out := array_append(v_out, 'register');
  end if;
  if v_paid and not exists (select 1 from public.tenants t where t.id = e.tenant_id and t.payout_subaccount is not null) then
    v_out := array_append(v_out, 'payout');
  end if;
  if v_paid and (select s.require_verification from private.platform_settings s)
     and not exists (select 1 from public.tenants t where t.id = e.tenant_id and t.verification_status = 'verified') then
    v_out := array_append(v_out, 'verification');
  end if;
  if exists (select 1 from public.rounds r where r.event_id = e.id and r.mode = 'judges'
             and (select coalesce(sum(x.weight_pct), 0) from public.judging_criteria x where x.round_id = r.id) <> 100) then
    v_out := array_append(v_out, 'criteria');
  end if;
  return v_out;
end;
$$;

-- Paid votes and tickets: the client's own fee, and nothing while the client is suspended.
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
  perform private.assert_active(e.tenant_id);
  v_fee := private.fee_bps(e.tenant_id);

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
    perform private.assert_active(e.tenant_id);
    v_fee := private.fee_bps(e.tenant_id);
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

revoke execute on function public.platform_settings_get() from public, anon, authenticated;
revoke execute on function public.platform_settings_set(jsonb) from public, anon, authenticated;
revoke execute on function private.fee_bps(uuid) from public, anon, authenticated;
revoke execute on function private.assert_active(uuid) from public, anon, authenticated;
revoke execute on function public.submit_verification(uuid, jsonb) from public, anon;
grant execute on function public.platform_settings_get() to service_role;
grant execute on function public.platform_settings_set(jsonb) to service_role;
grant execute on function public.submit_verification(uuid, jsonb) to authenticated;
grant select, insert, update, delete on public.platform_staff, public.platform_staff_invites, public.platform_audit to service_role;
grant update (fee_basis_points, suspended_at, suspended_reason, verification_status, verification_note, verified_at) on public.tenants to service_role;
