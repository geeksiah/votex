-- Free polls (master plan §3 "Free poll — free votes with verification and limits") and offline votes
-- (O13: cash, bank transfer or sponsor votes, with proof and a second admin's approval).

-- ---------------------------------------------------------------------------
-- Free polls
-- ---------------------------------------------------------------------------
-- Each person proves an email (phone once the SMS add-on is on) with a 6-digit code, then gets a set number
-- of free votes per category, for the whole event or each day. Contacts are stored only as keyed hashes and a
-- masked form; which contestant a person chose is kept away from the team (service role only).
alter table public.events
  add column poll_verify text not null default 'email' check (poll_verify in ('email', 'phone')),
  add column poll_limit smallint not null default 1 check (poll_limit between 1 and 1000),
  add column poll_period text not null default 'event' check (poll_period in ('event', 'day'));
grant update (poll_verify, poll_limit, poll_period) on public.events to authenticated;
grant insert (poll_verify, poll_limit, poll_period) on public.events to authenticated;

create table public.poll_voters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  contact_hash text not null check (char_length(contact_hash) between 32 and 128),
  contact_mask text not null check (char_length(contact_mask) <= 80),
  blocked boolean not null default false,
  created_at timestamptz not null default now(),
  unique (event_id, contact_hash)
);
alter table public.poll_voters enable row level security;
grant select on public.poll_voters to authenticated;
grant update (blocked) on public.poll_voters to authenticated;
create policy poll_voters_select on public.poll_voters for select to authenticated using (private.is_member(tenant_id));
create policy poll_voters_update on public.poll_voters for update to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));

create table private.poll_codes (
  event_id uuid not null references public.events (id) on delete cascade,
  contact_hash text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  sends integer not null default 1,
  window_started_at timestamptz not null default now(),
  last_sent_at timestamptz not null default now(),
  primary key (event_id, contact_hash)
);

create table private.poll_sessions (
  token_hash text primary key,
  voter_id uuid not null references public.poll_voters (id) on delete cascade,
  expires_at timestamptz not null
);
create index poll_sessions_voter on private.poll_sessions (voter_id);

create table private.poll_votes (
  id bigint generated always as identity primary key,
  voter_id uuid not null references public.poll_voters (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  contestant_id uuid not null references public.contestants (id) on delete cascade,
  cast_on date not null,
  created_at timestamptz not null default now()
);
create index poll_votes_limit on private.poll_votes (voter_id, category_id, cast_on);

/** 'open' or why not: not_poll, not_open, closed, paused. */
create or replace function private.poll_open(e public.events)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when e.type <> 'free_poll' then 'not_poll'
    when e.status = 'paused' then 'paused'
    when e.status = 'closed' or (e.closes_at is not null and e.closes_at <= now()) then 'closed'
    when e.status <> 'live' or (e.opens_at is not null and e.opens_at > now()) then 'not_open'
    else 'open'
  end;
$$;

-- Step 1: a code for this email (or phone). Same pacing as the election codes: 30 s apart, 5 an hour.
create or replace function public.poll_request_code(p_event uuid, p_contact_hash text, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  c private.poll_codes;
  v_open text;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return 'not_poll';
  end if;
  v_open := private.poll_open(e);
  if v_open <> 'open' then
    return v_open;
  end if;
  if char_length(coalesce(p_contact_hash, '')) < 32 or char_length(coalesce(p_code_hash, '')) < 32 then
    return 'invalid';
  end if;
  if exists (select 1 from public.poll_voters v where v.event_id = e.id and v.contact_hash = p_contact_hash and v.blocked) then
    return 'blocked';
  end if;
  select * into c from private.poll_codes pc where pc.event_id = e.id and pc.contact_hash = p_contact_hash for update;
  if found then
    if c.last_sent_at > now() - interval '30 seconds' then
      return 'wait';
    end if;
    if c.window_started_at > now() - interval '1 hour' and c.sends >= 5 then
      return 'too_many';
    end if;
    update private.poll_codes pc
      set code_hash = p_code_hash, expires_at = now() + interval '10 minutes', attempts = 0, last_sent_at = now(),
          sends = case when c.window_started_at > now() - interval '1 hour' then c.sends + 1 else 1 end,
          window_started_at = case when c.window_started_at > now() - interval '1 hour' then c.window_started_at else now() end
      where pc.event_id = e.id and pc.contact_hash = p_contact_hash;
  else
    insert into private.poll_codes (event_id, contact_hash, code_hash, expires_at) values (e.id, p_contact_hash, p_code_hash, now() + interval '10 minutes');
  end if;
  return 'sent';
end;
$$;

-- Step 2: check the code; on success the person is a poll voter with a session for 12 hours.
create or replace function public.poll_verify_code(p_event uuid, p_contact_hash text, p_contact_mask text, p_code_hash text, p_token_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  c private.poll_codes;
  v public.poll_voters;
begin
  select * into e from public.events where id = p_event;
  if not found or e.type <> 'free_poll' then
    return 'not_poll';
  end if;
  select * into c from private.poll_codes pc where pc.event_id = e.id and pc.contact_hash = p_contact_hash for update;
  if not found or c.expires_at <= now() then
    return 'expired';
  end if;
  if c.attempts >= 5 then
    return 'too_many';
  end if;
  if c.code_hash <> p_code_hash then
    update private.poll_codes pc set attempts = attempts + 1 where pc.event_id = e.id and pc.contact_hash = p_contact_hash;
    return 'wrong';
  end if;
  delete from private.poll_codes pc where pc.event_id = e.id and pc.contact_hash = p_contact_hash;
  insert into public.poll_voters (tenant_id, event_id, contact_hash, contact_mask)
    values (e.tenant_id, e.id, p_contact_hash, left(coalesce(p_contact_mask, '•••'), 80))
    on conflict (event_id, contact_hash) do update set contact_mask = excluded.contact_mask
    returning * into v;
  if v.blocked then
    return 'blocked';
  end if;
  delete from private.poll_sessions s where s.voter_id = v.id and s.expires_at <= now();
  insert into private.poll_sessions (token_hash, voter_id, expires_at) values (p_token_hash, v.id, now() + interval '12 hours');
  return 'ok';
end;
$$;

-- How many free votes this person has left in a category (today, when the limit is per day). Null: no session.
create or replace function public.poll_votes_left(p_event uuid, p_token_hash text, p_category uuid)
returns table (votes_left integer, contact_mask text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.events;
  v public.poll_voters;
  v_used integer;
begin
  select * into e from public.events where id = p_event;
  select pv.* into v from private.poll_sessions s join public.poll_voters pv on pv.id = s.voter_id
    where s.token_hash = p_token_hash and s.expires_at > now() and pv.event_id = p_event;
  if not found or e.type <> 'free_poll' then
    return;
  end if;
  select count(*) into v_used from private.poll_votes pv
    where pv.voter_id = v.id and pv.category_id = p_category
      and (e.poll_period = 'event' or pv.cast_on = (now() at time zone 'utc')::date);
  return query select greatest(0, e.poll_limit - v_used), v.contact_mask;
end;
$$;

-- Step 3: one free vote. Checks the session, the window, the category and contestant, and the limit, then
-- writes the vote ledger like every other channel.
create or replace function public.cast_poll_vote(p_event uuid, p_token_hash text, p_category uuid, p_contestant uuid, p_channel public.vote_channel default 'web')
returns table (status text, votes_left integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  c public.categories;
  v public.poll_voters;
  v_used integer;
  v_open text;
  v_today date := (now() at time zone 'utc')::date;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return query select 'not_poll', 0;
    return;
  end if;
  v_open := private.poll_open(e);
  if v_open <> 'open' then
    return query select v_open, 0;
    return;
  end if;
  select pv.* into v from private.poll_sessions s join public.poll_voters pv on pv.id = s.voter_id
    where s.token_hash = p_token_hash and s.expires_at > now() and pv.event_id = e.id
    for update of pv;
  if not found then
    return query select 'no_session', 0;
    return;
  end if;
  if v.blocked then
    return query select 'blocked', 0;
    return;
  end if;
  select * into c from public.categories where id = p_category and event_id = e.id and visible and deleted_at is null;
  if not found or not exists (
    select 1 from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
    where ce.category_id = c.id and ce.contestant_id = p_contestant and k.visible and k.deleted_at is null
  ) then
    return query select 'not_found', 0;
    return;
  end if;
  select count(*) into v_used from private.poll_votes pv
    where pv.voter_id = v.id and pv.category_id = c.id and (e.poll_period = 'event' or pv.cast_on = v_today);
  if v_used >= e.poll_limit then
    return query select 'limit', 0;
    return;
  end if;
  insert into private.poll_votes (voter_id, event_id, category_id, contestant_id, cast_on) values (v.id, e.id, c.id, p_contestant, v_today);
  insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel)
    values (e.tenant_id, e.id, c.id, p_contestant, 1, case when p_channel in ('web', 'embed') then p_channel else 'web' end);
  return query select 'ok', e.poll_limit - v_used - 1;
end;
$$;

-- Team view: how many people voted and how many free votes were cast.
create or replace function public.poll_stats(p_event uuid)
returns table (voters bigint, votes bigint, today bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.poll_voters v where v.event_id = p_event),
         (select count(*) from private.poll_votes pv where pv.event_id = p_event),
         (select count(*) from private.poll_votes pv where pv.event_id = p_event and pv.cast_on = (now() at time zone 'utc')::date)
  where exists (select 1 from public.events e where e.id = p_event and private.is_member(e.tenant_id));
$$;

revoke execute on function private.poll_open(public.events) from public, anon, authenticated;
revoke execute on function public.poll_request_code(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.poll_verify_code(uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.poll_votes_left(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.cast_poll_vote(uuid, text, uuid, uuid, public.vote_channel) from public, anon, authenticated;
revoke execute on function public.poll_stats(uuid) from public, anon;
grant execute on function public.poll_request_code(uuid, text, text) to service_role;
grant execute on function public.poll_verify_code(uuid, text, text, text, text) to service_role;
grant execute on function public.poll_votes_left(uuid, text, uuid) to service_role;
grant execute on function public.cast_poll_vote(uuid, text, uuid, uuid, public.vote_channel) to service_role;
grant execute on function public.poll_stats(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Offline votes (O13)
-- ---------------------------------------------------------------------------
create type public.offline_status as enum ('pending', 'approved', 'rejected');

create table public.offline_votes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid not null references public.categories (id),
  contestant_id uuid not null references public.contestants (id),
  votes integer not null check (votes between 1 and 1000000),
  amount_minor bigint not null check (amount_minor >= 0),
  currency char(3) not null,
  method text not null check (method in ('cash', 'bank_transfer', 'mobile_money', 'sponsor', 'paper_ballot', 'other')),
  method_detail text check (char_length(method_detail) <= 80),
  proof_path text not null check (char_length(proof_path) <= 300),
  note text check (char_length(note) <= 300),
  status public.offline_status not null default 'pending',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users (id),
  decided_at timestamptz,
  decision_reason text check (char_length(decision_reason) <= 300)
);
create index offline_votes_event on public.offline_votes (event_id, created_at desc);
alter table public.offline_votes enable row level security;
grant select on public.offline_votes to authenticated;
create policy offline_votes_select on public.offline_votes for select to authenticated using (private.is_member(tenant_id));

-- Proof: photos or PDFs, private, under <tenant>/<event>/…
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('offline-proofs', 'offline-proofs', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'])
on conflict (id) do nothing;
create policy offline_proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'offline-proofs' and private.is_member(private.path_tenant(name)));
create policy offline_proofs_write on storage.objects for insert to authenticated
  with check (bucket_id = 'offline-proofs' and private.has_role(private.path_tenant(name), array['owner', 'admin']::public.member_role[]));

-- An owner or admin records an entry; it counts only after a different owner or admin approves it.
create or replace function public.add_offline_votes(
  p_event uuid, p_category uuid, p_contestant uuid, p_votes integer, p_amount_minor bigint,
  p_method text, p_method_detail text, p_proof_path text, p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  c public.categories;
  v_price bigint;
  v_id uuid;
begin
  select * into e from public.events where id = p_event;
  if not found or not private.has_role(e.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can add offline votes' using errcode = 'insufficient_privilege';
  end if;
  if e.type not in ('paid_voting', 'free_poll') then
    raise exception 'This event has no voting' using errcode = 'check_violation';
  end if;
  if e.status in ('draft', 'closed') then
    raise exception 'Offline votes can be added while the event is published and open' using errcode = 'check_violation';
  end if;
  select * into c from public.categories where id = p_category and event_id = e.id and deleted_at is null;
  if not found or not exists (select 1 from public.category_entries ce where ce.category_id = c.id and ce.contestant_id = p_contestant) then
    raise exception 'Contestant not found in this category' using errcode = 'no_data_found';
  end if;
  if p_votes is null or p_votes < 1 or p_votes > 1000000 then
    raise exception 'Votes 1 to 1,000,000' using errcode = 'check_violation';
  end if;
  if e.type = 'paid_voting' then
    v_price := private.vote_price(c.id);
    if p_amount_minor is distinct from v_price * p_votes then
      raise exception 'Money received must match votes × price' using errcode = 'check_violation';
    end if;
  elsif coalesce(p_amount_minor, 0) <> 0 then
    raise exception 'Free polls take no money' using errcode = 'check_violation';
  end if;
  if coalesce(trim(p_proof_path), '') = '' or split_part(p_proof_path, '/', 1) <> e.tenant_id::text or split_part(p_proof_path, '/', 2) <> e.id::text then
    raise exception 'Add the proof' using errcode = 'check_violation';
  end if;
  insert into public.offline_votes (tenant_id, event_id, category_id, contestant_id, votes, amount_minor, currency, method, method_detail, proof_path, note, created_by)
    values (e.tenant_id, e.id, c.id, p_contestant, p_votes, coalesce(p_amount_minor, 0), e.currency, p_method,
      nullif(trim(coalesce(p_method_detail, '')), ''), p_proof_path, nullif(trim(coalesce(p_note, '')), ''), (select auth.uid()))
    returning id into v_id;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
    values (e.tenant_id, (select auth.uid()), 'offline.added', 'event', e.id::text,
      jsonb_build_object('event_id', e.id, 'entry', v_id, 'votes', p_votes, 'amount_minor', p_amount_minor, 'method', p_method, 'contestant_id', p_contestant));
  return v_id;
end;
$$;

create or replace function public.decide_offline_votes(p_id uuid, p_approve boolean, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.offline_votes;
  e public.events;
begin
  select * into o from public.offline_votes where id = p_id for update;
  if not found or not private.has_role(o.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can approve offline votes' using errcode = 'insufficient_privilege';
  end if;
  if o.status <> 'pending' then
    return o.status::text;
  end if;
  if o.created_by = (select auth.uid()) then
    raise exception 'Another owner or admin must approve this entry' using errcode = 'insufficient_privilege';
  end if;
  select * into e from public.events where id = o.event_id;
  if p_approve then
    if e.status = 'closed' then
      raise exception 'Voting has closed. Offline votes cannot be approved now.' using errcode = 'check_violation';
    end if;
    update public.offline_votes set status = 'approved', decided_by = (select auth.uid()), decided_at = now() where id = o.id;
    insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason, actor_id)
      values (o.tenant_id, o.event_id, o.category_id, o.contestant_id, o.votes, 'offline',
        'Offline (' || replace(o.method, '_', ' ') || coalesce(': ' || o.method_detail, '') || ')', (select auth.uid()));
  else
    if char_length(trim(coalesce(p_reason, ''))) < 3 then
      raise exception 'Enter a reason' using errcode = 'check_violation';
    end if;
    update public.offline_votes set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(), decision_reason = trim(p_reason) where id = o.id;
  end if;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (o.tenant_id, (select auth.uid()), case when p_approve then 'offline.approved' else 'offline.rejected' end, 'event', o.event_id::text,
      nullif(trim(coalesce(p_reason, '')), ''), jsonb_build_object('event_id', o.event_id, 'entry', o.id, 'votes', o.votes, 'amount_minor', o.amount_minor));
  return case when p_approve then 'approved' else 'rejected' end;
end;
$$;

revoke execute on function public.add_offline_votes(uuid, uuid, uuid, integer, bigint, text, text, text, text) from public, anon;
revoke execute on function public.decide_offline_votes(uuid, boolean, text) from public, anon;
grant execute on function public.add_offline_votes(uuid, uuid, uuid, integer, bigint, text, text, text, text) to authenticated;
grant execute on function public.decide_offline_votes(uuid, boolean, text) to authenticated;

-- The price one vote costs in a category right now (category, round or event price), for the offline form.
create or replace function public.category_vote_price(p_category uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select private.vote_price(c.id) from public.categories c where c.id = p_category and private.is_member(c.tenant_id);
$$;
revoke execute on function public.category_vote_price(uuid) from public, anon;
grant execute on function public.category_vote_price(uuid) to authenticated;
