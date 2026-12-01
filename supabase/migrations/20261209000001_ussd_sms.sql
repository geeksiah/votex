-- USSD voting and SMS.
-- Each paid-voting event with USSD switched on gets a short code once it is published, e.g. 24, which voters
-- dial after the platform's USSD number (*800*24#). Codes stay with a closed event for 30 days (so the menu can
-- still say "voting has closed"), then go back to the pool. The menu itself runs on the server with the
-- service role; only the service role may start a USSD order.

alter table public.events
  add column ussd_code text check (ussd_code ~ '^[1-9][0-9]{1,3}$');
create unique index events_ussd_code_key on public.events (ussd_code) where ussd_code is not null;

create or replace function private.events_ussd_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  -- A code set or cleared on purpose (for example, handed back from an old event) is kept as given.
  if tg_op = 'UPDATE' and new.ussd_code is distinct from old.ussd_code then
    return new;
  end if;
  if not new.ussd_enabled or new.type <> 'paid_voting' or new.status = 'draft' then
    new.ussd_code := null;
    return new;
  end if;
  if new.ussd_code is not null or new.status = 'closed' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('votex.ussd_code'));
  select n into v
  from generate_series(10, 9999) n
  where not exists (
    select 1 from public.events e
    where e.ussd_code = n::text and e.id <> new.id
      and not (e.status = 'closed' and coalesce(e.closes_at, now()) < now() - interval '30 days')
  )
  order by n
  limit 1;
  if v is null then
    return new;
  end if;
  update public.events set ussd_code = null where ussd_code = v::text and id <> new.id;
  new.ussd_code := v::text;
  return new;
end;
$$;

create trigger events_ussd_code
  before insert or update of ussd_enabled, status, type, ussd_code on public.events
  for each row execute function private.events_ussd_code();

-- Events that already had USSD switched on get their code now.
update public.events set ussd_enabled = true where ussd_enabled and type = 'paid_voting' and status <> 'draft';

-- One row per open USSD session. Server only: RLS on and no policies.
create table public.ussd_sessions (
  id text primary key check (char_length(id) <= 120),
  provider text not null check (char_length(provider) <= 20),
  phone text not null check (phone ~ '^[0-9]{9,15}$'),
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ussd_sessions_updated_idx on public.ussd_sessions (updated_at);
alter table public.ussd_sessions enable row level security;
revoke all on public.ussd_sessions from anon, authenticated;
grant select, insert, update, delete on public.ussd_sessions to service_role;

-- Every SMS we send, for the organiser's records and the platform's usage counts. Numbers are kept masked.
create table public.sms_log (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  kind text not null check (kind in ('ballot_code', 'ticket', 'invite', 'test')),
  to_mask text not null check (char_length(to_mask) <= 40),
  parts integer not null default 1 check (parts between 1 and 10),
  status text not null check (status in ('sent', 'failed')),
  provider_ref text check (char_length(provider_ref) <= 120),
  error text check (char_length(error) <= 200),
  created_at timestamptz not null default now()
);
create index sms_log_tenant_idx on public.sms_log (tenant_id, created_at desc);
alter table public.sms_log enable row level security;
create policy sms_log_select on public.sms_log for select to authenticated using (private.is_member(tenant_id));
revoke all on public.sms_log from anon, authenticated;
grant select on public.sms_log to authenticated;
grant select, insert on public.sms_log to service_role;

-- The price the USSD menu shows before the voter confirms.
create or replace function public.ussd_price(p_category uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select private.vote_price(p_category);
$$;

-- Same checks as start_vote_order; the channel is always USSD and the method mobile money. The phone key is
-- the masked number plus a keyed hash, like web payer keys, so per-phone limits and fraud checks line up.
create or replace function public.start_ussd_vote_order(p_category uuid, p_contestant uuid, p_votes integer, p_phone_key text)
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
  if not exists (select 1 from public.categories c2 join public.events e2 on e2.id = c2.event_id where c2.id = p_category and e2.ussd_enabled) then
    raise exception 'USSD voting is off for this event' using errcode = 'check_violation';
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
    unit_price_minor, amount_minor, fee_minor, currency, method, channel, payer_key)
  values (v_ref, e.tenant_id, e.id, c.id, p_contestant, p_votes,
    v_price, v_price * p_votes, round(v_price * p_votes * v_fee / 10000.0)::bigint, e.currency, 'mobile_money', 'ussd', left(p_phone_key, 120));

  return query select v_ref, v_price * p_votes, round(v_price * p_votes * v_fee / 10000.0)::bigint, e.currency, v_sub, e.slug;
end;
$$;

revoke execute on function public.ussd_price(uuid) from public, anon, authenticated;
revoke execute on function public.start_ussd_vote_order(uuid, uuid, integer, text) from public, anon, authenticated;
grant execute on function public.ussd_price(uuid) to service_role;
grant execute on function public.start_ussd_vote_order(uuid, uuid, integer, text) to service_role;
revoke execute on function private.events_ussd_code() from public, anon, authenticated;
