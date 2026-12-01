-- Elections (master plan §3 "Elections", Flow F, Figma B7 and O10).
-- One person, one vote per position, secret ballot. People on the voter register prove who they are
-- with a code sent to their email, then cast one ballot. Ballots are stored with no link to the voter:
-- no voter id, no token, no time. The register only records that (and roughly when) someone voted.
-- Results exist only after the election closes.
--
-- Codes and ballot sessions are made on the server (random, hashed with a server secret) and only
-- their hashes reach the database. Every voter step runs through service-role functions.

-- ---------------------------------------------------------------------------
-- Settings on the event
-- ---------------------------------------------------------------------------
alter table public.events
  -- What the register calls its ID column, shown to voters ("Student ID", "Member number").
  add column register_label text not null default 'Member ID' check (char_length(register_label) between 1 and 30),
  -- What the register calls its group column ("College", "Branch"); null hides it.
  add column register_group_label text check (char_length(register_group_label) between 1 and 30);
grant update (register_label, register_group_label) on public.events to authenticated;
-- Whether a voter may skip a position is events.allow_blank_choice (set in the create wizard).

-- A short line under a candidate's name on the ballot ("Level 300 · Economics"). Any event type.
alter table public.contestants add column subtitle text check (char_length(subtitle) <= 80);
grant update (subtitle) on public.contestants to authenticated;

-- ---------------------------------------------------------------------------
-- Voter register (O10)
-- ---------------------------------------------------------------------------
create table public.register_voters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  member_id text not null check (char_length(member_id) between 1 and 40),
  name text not null check (char_length(name) between 1 and 80),
  group_name text check (char_length(group_name) <= 60),
  email text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  phone text check (phone ~ '^\+?[0-9]{7,15}$'),
  blocked boolean not null default false,
  blocked_reason text check (char_length(blocked_reason) <= 200),
  -- Set when this person's ballot is cast, to the minute. Never linked to the ballot.
  voted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index register_voters_member on public.register_voters (event_id, lower(member_id));
create index register_voters_email on public.register_voters (event_id, lower(email));
create index register_voters_phone on public.register_voters (event_id, phone);
create index register_voters_event on public.register_voters (event_id, name);

create trigger register_voters_tenant_matches before insert or update on public.register_voters
  for each row execute function private.event_tenant_matches();

-- The register can be edited freely until voting opens. After that only blocking (with a reason, by
-- function) is allowed; closed elections cannot change at all.
create or replace function private.register_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.event_status;
  v_type public.event_type;
begin
  select e.status, e.type into v_status, v_type from public.events e where e.id = coalesce(new.event_id, old.event_id);
  if v_type <> 'election' then
    raise exception 'Only elections have a voter register' using errcode = 'check_violation';
  end if;
  if current_setting('votex.register_function', true) = 'on' then
    return coalesce(new, old);
  end if;
  if v_status not in ('draft', 'scheduled') then
    raise exception 'The register is locked while voting is open. Block a voter with a reason instead.' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' and new.voted_at is distinct from old.voted_at then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  return coalesce(new, old);
end;
$$;
create trigger register_voters_lock before insert or update or delete on public.register_voters
  for each row execute function private.register_lock();

alter table public.register_voters enable row level security;
grant select, insert, delete on public.register_voters to authenticated;
grant update (member_id, name, group_name, email, phone) on public.register_voters to authenticated;
create policy register_select on public.register_voters for select to authenticated using (private.is_member(tenant_id));
create policy register_insert on public.register_voters for insert to authenticated
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
create policy register_update on public.register_voters for update to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
create policy register_delete on public.register_voters for delete to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));

-- Block or unblock one voter, at any time before close. A reason is needed once voting has opened.
create or replace function public.register_set_blocked(p_voter uuid, p_blocked boolean, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.register_voters;
  e public.events;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into v from public.register_voters where id = p_voter for update;
  if not found then
    raise exception 'Voter not found' using errcode = 'no_data_found';
  end if;
  if not private.has_role(v.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can change the register' using errcode = 'insufficient_privilege';
  end if;
  select * into e from public.events where id = v.event_id;
  if e.status = 'closed' then
    raise exception 'The election has closed' using errcode = 'check_violation';
  end if;
  if e.status not in ('draft', 'scheduled') and (v_reason is null or char_length(v_reason) < 3) then
    raise exception 'Enter a reason' using errcode = 'check_violation';
  end if;
  if v.blocked = p_blocked then
    return 'unchanged';
  end if;
  perform set_config('votex.register_function', 'on', true);
  update public.register_voters set blocked = p_blocked, blocked_reason = case when p_blocked then left(v_reason, 200) end where id = v.id;
  perform set_config('votex.register_function', 'off', true);
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (v.tenant_id, (select auth.uid()), case when p_blocked then 'register.blocked' else 'register.unblocked' end,
      'event', v.event_id::text, left(v_reason, 300), jsonb_build_object('member_id', v.member_id, 'name', v.name));
  return case when p_blocked then 'blocked' else 'unblocked' end;
end;
$$;
revoke execute on function public.register_set_blocked(uuid, boolean, text) from public, anon;
grant execute on function public.register_set_blocked(uuid, boolean, text) to authenticated;

-- Turnout for the team: totals and by group. Never anything about choices.
create or replace function public.register_stats(p_event uuid)
returns table (group_name text, registered bigint, voted bigint, blocked bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select v.group_name, count(*), count(v.voted_at), count(*) filter (where v.blocked)
  from public.register_voters v
  join public.events e on e.id = v.event_id
  where v.event_id = p_event and private.is_member(e.tenant_id)
  group by v.group_name
  order by v.group_name nulls last;
$$;
revoke execute on function public.register_stats(uuid) from public, anon;
grant execute on function public.register_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Verification codes and ballot sessions (server only)
-- ---------------------------------------------------------------------------
create table private.register_codes (
  voter_id uuid primary key references public.register_voters (id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  sends integer not null default 1,
  window_started_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now()
);

create table private.ballot_sessions (
  token_hash text primary key,
  voter_id uuid not null unique references public.register_voters (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  expires_at timestamptz not null
);

-- Is this event an election that is open for voting right now?
create or replace function private.election_open(e public.events)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when e.type <> 'election' then 'not_election'
    when e.status = 'paused' then 'paused'
    when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
    when e.status <> 'live' or (e.opens_at is not null and e.opens_at > now()) then 'not_open'
    else 'open'
  end;
$$;

-- B7 Verify: find the voter by member ID, email or phone and store a fresh code hash.
-- Returns where to send the code; the server sends it. Limits: one send per 30 seconds,
-- five per hour per voter.
create or replace function public.register_request_code(p_event uuid, p_identifier text, p_code_hash text)
returns table (status text, voter_id uuid, name text, email text, phone text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v public.register_voters;
  c private.register_codes;
  v_id text := lower(trim(coalesce(p_identifier, '')));
  v_digits text := regexp_replace(coalesce(p_identifier, ''), '[^0-9]', '', 'g');
  v_open text;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return query select 'not_found', null::uuid, null::text, null::text, null::text;
    return;
  end if;
  v_open := private.election_open(e);
  if v_open <> 'open' then
    return query select v_open, null::uuid, null::text, null::text, null::text;
    return;
  end if;
  if v_id = '' or char_length(v_id) > 254 or char_length(coalesce(p_code_hash, '')) < 32 then
    return query select 'not_found', null::uuid, null::text, null::text, null::text;
    return;
  end if;

  select * into v from public.register_voters r
  where r.event_id = e.id
    and (lower(r.member_id) = v_id or lower(r.email) = v_id
         or (char_length(v_digits) >= 9 and right(regexp_replace(r.phone, '[^0-9]', '', 'g'), 9) = right(v_digits, 9)))
  order by (lower(r.member_id) = v_id) desc
  limit 1;
  if not found then
    return query select 'not_found', null::uuid, null::text, null::text, null::text;
    return;
  end if;
  if v.voted_at is not null then
    return query select 'voted', v.id, v.name, null::text, null::text;
    return;
  end if;
  if v.blocked then
    return query select 'blocked', v.id, v.name, null::text, null::text;
    return;
  end if;
  if v.email is null and v.phone is null then
    return query select 'no_contact', v.id, v.name, null::text, null::text;
    return;
  end if;

  select * into c from private.register_codes rc where rc.voter_id = v.id for update;
  if found then
    if c.last_sent_at > now() - interval '30 seconds' then
      return query select 'wait', v.id, v.name, null::text, null::text;
      return;
    end if;
    if c.window_started_at > now() - interval '1 hour' and c.sends >= 5 then
      return query select 'too_many', v.id, v.name, null::text, null::text;
      return;
    end if;
    update private.register_codes rc
      set code_hash = p_code_hash, expires_at = now() + interval '10 minutes', attempts = 0, last_sent_at = now(),
          sends = case when c.window_started_at > now() - interval '1 hour' then c.sends + 1 else 1 end,
          window_started_at = case when c.window_started_at > now() - interval '1 hour' then c.window_started_at else now() end
      where rc.voter_id = v.id;
  else
    insert into private.register_codes (voter_id, code_hash, expires_at) values (v.id, p_code_hash, now() + interval '10 minutes');
  end if;

  return query select 'sent', v.id, v.name, v.email, v.phone;
end;
$$;

-- B7 Enter the code: five tries per code. On success, starts a 30-minute ballot session.
create or replace function public.register_verify_code(p_event uuid, p_voter uuid, p_code_hash text, p_token_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v public.register_voters;
  c private.register_codes;
  v_open text;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return 'not_found';
  end if;
  v_open := private.election_open(e);
  if v_open <> 'open' then
    return v_open;
  end if;
  select * into v from public.register_voters where id = p_voter and event_id = e.id;
  if not found then
    return 'not_found';
  end if;
  if v.voted_at is not null then
    return 'voted';
  end if;
  if v.blocked then
    return 'blocked';
  end if;
  select * into c from private.register_codes where voter_id = v.id for update;
  if not found or c.expires_at <= now() then
    return 'expired';
  end if;
  if c.attempts >= 5 then
    return 'too_many';
  end if;
  if c.code_hash <> p_code_hash then
    update private.register_codes set attempts = attempts + 1 where voter_id = v.id;
    return case when c.attempts + 1 >= 5 then 'too_many' else 'wrong' end;
  end if;
  if char_length(coalesce(p_token_hash, '')) < 32 then
    return 'wrong';
  end if;
  delete from private.register_codes where voter_id = v.id;
  delete from private.ballot_sessions where voter_id = v.id;
  insert into private.ballot_sessions (token_hash, voter_id, event_id, expires_at)
    values (p_token_hash, v.id, e.id, now() + interval '30 minutes');
  return 'ok';
end;
$$;

-- Who the ballot session belongs to (first name only for the greeting) and whether it is still valid.
create or replace function public.ballot_session(p_event uuid, p_token_hash text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s private.ballot_sessions;
  v public.register_voters;
begin
  select * into s from private.ballot_sessions where token_hash = p_token_hash and event_id = p_event;
  if not found or s.expires_at <= now() then
    return null;
  end if;
  select * into v from public.register_voters where id = s.voter_id;
  if v.voted_at is not null or v.blocked then
    return null;
  end if;
  return split_part(v.name, ' ', 1);
end;
$$;

-- ---------------------------------------------------------------------------
-- Ballots: secret. No voter id, no session, no time.
-- ---------------------------------------------------------------------------
create table public.ballots (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete cascade,
  -- Shown to the voter ("B7K2-9QX4"): proves the ballot was counted, says nothing about the choices.
  receipt text not null unique check (receipt ~ '^[0-9A-Z]{4}-[0-9A-Z]{4}$'),
  cast_on date not null default current_date
);
create index ballots_event on public.ballots (event_id);

create table public.ballot_choices (
  ballot_id uuid not null references public.ballots (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  -- Null: the voter skipped this position.
  contestant_id uuid references public.contestants (id),
  primary key (ballot_id, category_id)
);
create index ballot_choices_category on public.ballot_choices (category_id, contestant_id);

alter table public.ballots enable row level security;
alter table public.ballot_choices enable row level security;
revoke all on public.ballots, public.ballot_choices from public, anon, authenticated;

-- Ballots can never be changed or removed.
create trigger ballots_append_only before update or delete on public.ballots
  for each row when (pg_trigger_depth() = 0) execute function private.reject_change();
create trigger ballot_choices_append_only before update or delete on public.ballot_choices
  for each row when (pg_trigger_depth() = 0) execute function private.reject_change();

-- B7 Cast: checks the session, the voter and every choice, marks the voter as voted and stores the
-- ballot with no link to them, in one step. p_choices: {"<category id>": "<contestant id>" or null}.
create or replace function public.cast_ballot(p_event uuid, p_token_hash text, p_choices jsonb, p_receipt text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  s private.ballot_sessions;
  v public.register_voters;
  v_open text;
  v_ballot uuid;
  v_cat record;
  v_pick text;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return 'not_found';
  end if;
  v_open := private.election_open(e);
  if v_open <> 'open' then
    return v_open;
  end if;
  select * into s from private.ballot_sessions where token_hash = p_token_hash and event_id = e.id for update;
  if not found or s.expires_at <= now() then
    return 'expired';
  end if;
  select * into v from public.register_voters where id = s.voter_id for update;
  if v.voted_at is not null then
    delete from private.ballot_sessions where token_hash = p_token_hash;
    return 'voted';
  end if;
  if v.blocked then
    return 'blocked';
  end if;
  if p_choices is null or jsonb_typeof(p_choices) <> 'object' then
    return 'invalid';
  end if;
  if p_receipt is null or p_receipt !~ '^[0-9A-Z]{4}-[0-9A-Z]{4}$' or exists (select 1 from public.ballots b where b.receipt = p_receipt) then
    return 'retry';
  end if;

  -- Every key is a position of this election.
  if exists (
    select 1 from jsonb_object_keys(p_choices) k
    where not exists (select 1 from public.categories c where c.id::text = k and c.event_id = e.id and c.visible and c.deleted_at is null)
  ) then
    return 'invalid';
  end if;

  -- Every position is answered (a candidate, or null when skipping is allowed); every candidate stands there.
  for v_cat in select c.id from public.categories c where c.event_id = e.id and c.visible and c.deleted_at is null loop
    if not (p_choices ? v_cat.id::text) then
      return 'incomplete';
    end if;
    v_pick := p_choices ->> v_cat.id::text;
    if v_pick is null then
      if not e.allow_blank_choice then
        return 'incomplete';
      end if;
    elsif v_pick !~ '^[0-9a-f-]{36}$' or not exists (
      select 1 from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
      where ce.category_id = v_cat.id and ce.contestant_id = v_pick::uuid and k.visible and k.deleted_at is null
    ) then
      return 'invalid';
    end if;
  end loop;

  perform set_config('votex.register_function', 'on', true);
  update public.register_voters set voted_at = date_trunc('minute', now()) where id = v.id;
  perform set_config('votex.register_function', 'off', true);
  delete from private.ballot_sessions where token_hash = p_token_hash;

  insert into public.ballots (event_id, receipt) values (e.id, p_receipt) returning id into v_ballot;
  insert into public.ballot_choices (ballot_id, category_id, contestant_id)
    select v_ballot, k::uuid, nullif(p_choices ->> k, '')::uuid from jsonb_object_keys(p_choices) k;
  return 'cast';
end;
$$;

-- Anyone can check a receipt: counted or not. Never shows choices.
create or replace function public.ballot_receipt(p_event uuid, p_receipt text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.ballots b where b.event_id = p_event and b.receipt = upper(trim(p_receipt)));
$$;

-- Results: only after the election closes, for everyone (the team included).
create or replace function public.election_results(p_event uuid)
returns table (category_id uuid, contestant_id uuid, votes bigint, skipped bigint, ballots bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select ev.id from public.events ev where ev.id = p_event and ev.type = 'election' and ev.status = 'closed'
  ), cats as (
    select c.id from public.categories c join e on e.id = c.event_id where c.visible and c.deleted_at is null
  ), counts as (
    select bc.category_id, bc.contestant_id, count(*) as n
    from public.ballot_choices bc join cats on cats.id = bc.category_id
    group by bc.category_id, bc.contestant_id
  ), totals as (
    select count(*) as n from public.ballots b join e on e.id = b.event_id
  )
  select ce.category_id, ce.contestant_id, coalesce(cn.n, 0),
    coalesce((select x.n from counts x where x.category_id = ce.category_id and x.contestant_id is null), 0),
    (select n from totals)
  from public.category_entries ce
  join cats on cats.id = ce.category_id
  join public.contestants k on k.id = ce.contestant_id and k.visible and k.deleted_at is null
  left join counts cn on cn.category_id = ce.category_id and cn.contestant_id = ce.contestant_id;
$$;

revoke execute on function public.register_request_code(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.register_verify_code(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.ballot_session(uuid, text) from public, anon, authenticated;
revoke execute on function public.cast_ballot(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.register_request_code(uuid, text, text) to service_role;
grant execute on function public.register_verify_code(uuid, uuid, text, text) to service_role;
grant execute on function public.ballot_session(uuid, text) to service_role;
grant execute on function public.cast_ballot(uuid, text, jsonb, text) to service_role;
revoke execute on function public.ballot_receipt(uuid, text) from public;
revoke execute on function public.election_results(uuid) from public;
grant execute on function public.ballot_receipt(uuid, text) to anon, authenticated;
grant execute on function public.election_results(uuid) to anon, authenticated;
revoke execute on function private.election_open(public.events) from public, anon, authenticated;

-- Elections never take payments.
create or replace function private.no_orders_for_elections()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.events e where e.id = new.event_id and e.type = 'election') then
    raise exception 'Elections have no paid voting' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger vote_orders_not_election before insert on public.vote_orders
  for each row execute function private.no_orders_for_elections();

-- Publishing an election needs at least one person on the register.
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
  v_paid := e.type in ('paid_voting', 'tickets') or (e.type = 'nominations' and e.nomination_fee_minor is not null);
  if e.opens_at is null or e.closes_at is null then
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
