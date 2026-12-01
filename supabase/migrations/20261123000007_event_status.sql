-- Event status (O4): publish, open early, pause with a reason, open again, close early.
-- Every change goes through change_event_status(), which checks the change is allowed and writes the
-- activity log in the same transaction. Scheduled events open, and open events close, on their own
-- at the set times (advance_event_statuses, run every minute when pg_cron is available).

-- Payout account: filled only by the server after Paystack creates the subaccount (O1 onboarding).
alter table public.tenants
  add column payout_subaccount text check (payout_subaccount ~ '^ACCT_[A-Za-z0-9]+$'),
  -- What the organiser sees, e.g. "MTN MoMo ••• 318".
  add column payout_label text check (char_length(payout_label) <= 80);

alter table public.events
  -- Who paused voting, when and why (shown on O4 and to voters as "Voting is paused. Back soon.").
  add column paused_at timestamptz,
  add column paused_by uuid references auth.users (id) on delete set null,
  add column pause_reason text check (char_length(pause_reason) <= 300),
  add column published_at timestamptz;

-- Status and the pause fields are no longer editable directly.
revoke update (status) on public.events from authenticated;

-- New events always start as drafts.
create or replace function private.events_start_as_draft()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.status := 'draft';
  end if;
  return new;
end;
$$;
create trigger events_start_as_draft before insert on public.events
  for each row execute function private.events_start_as_draft();

-- What still blocks publishing, in the order shown on O4 ("Before you publish"). Empty when ready.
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
  if v_paid and not exists (select 1 from public.tenants t where t.id = e.tenant_id and t.payout_subaccount is not null) then
    v_out := array_append(v_out, 'payout');
  end if;
  return v_out;
end;
$$;

create or replace function public.change_event_status(p_event uuid, p_to public.event_status, p_reason text default null)
returns public.event_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v_to public.event_status := p_to;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_problems text[];
begin
  select * into e from public.events where id = p_event for update;
  if not found or not private.has_role(e.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can do this' using errcode = 'insufficient_privilege';
  end if;

  if e.status = 'draft' and p_to in ('scheduled', 'live') then
    v_problems := public.event_publish_problems(p_event);
    if cardinality(v_problems) > 0 then
      raise exception 'Finish the list before you publish' using errcode = 'check_violation';
    end if;
    -- "At the set time" becomes "now" when the set time has passed.
    if p_to = 'scheduled' and e.opens_at <= now() then
      v_to := 'live';
    end if;
  elsif e.status = 'scheduled' and p_to = 'live' then
    null;
  elsif e.status = 'live' and p_to = 'paused' then
    if v_reason is null or char_length(v_reason) < 3 then
      raise exception 'Enter a reason' using errcode = 'check_violation';
    end if;
  elsif e.status = 'paused' and p_to = 'live' then
    null;
  elsif e.status in ('live', 'paused') and p_to = 'closed' then
    if v_reason is null then
      raise exception 'Enter a reason' using errcode = 'check_violation';
    end if;
  else
    raise exception 'This change is not allowed' using errcode = 'check_violation';
  end if;

  if v_to = 'live' and e.closes_at is not null and e.closes_at <= now() then
    raise exception 'Voting has ended. Change the closing date first.' using errcode = 'check_violation';
  end if;

  update public.events set
    status = v_to,
    published_at = coalesce(published_at, case when v_to in ('scheduled', 'live') then now() end),
    -- Opening early moves the opening time to now, so dates and status always agree.
    opens_at = case when v_to = 'live' and (opens_at is null or opens_at > now()) then now() else opens_at end,
    closes_at = case when v_to = 'closed' and (closes_at is null or closes_at > now()) then now() else closes_at end,
    paused_at = case when v_to = 'paused' then now() else null end,
    paused_by = case when v_to = 'paused' then (select auth.uid()) else null end,
    pause_reason = case when v_to = 'paused' then v_reason else null end,
    updated_at = now()
  where id = p_event;

  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
  values (
    e.tenant_id, (select auth.uid()),
    case
      when e.status = 'draft' then 'event.published'
      when v_to = 'paused' then 'event.paused'
      when v_to = 'closed' then 'event.closed'
      else 'event.opened'
    end,
    'event', e.id::text, v_reason,
    jsonb_build_object('from', e.status, 'to', v_to)
  );
  return v_to;
end;
$$;

-- Opens scheduled events and closes finished ones. Paused events also close at the closing time.
create or replace function private.advance_event_statuses()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.events set status = 'live', updated_at = now()
    where status = 'scheduled' and opens_at <= now() and (closes_at is null or closes_at > now());
  update public.events set status = 'closed', paused_at = null, paused_by = null, pause_reason = null, updated_at = now()
    where status in ('scheduled', 'live', 'paused') and closes_at <= now();
end;
$$;

revoke execute on function public.event_publish_problems(uuid) from public, anon;
revoke execute on function public.change_event_status(uuid, public.event_status, text) from public, anon;
revoke execute on function private.advance_event_statuses() from public, anon, authenticated;
grant execute on function public.event_publish_problems(uuid) to authenticated;
grant execute on function public.change_event_status(uuid, public.event_status, text) to authenticated;

-- Every minute on the hosted database. Local test databases have no pg_cron, so this is skipped there.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('votex-event-status', '* * * * *', 'select private.advance_event_statuses()');
  end if;
end;
$$;

-- The team with their sign-in emails (O18 Team, and names on Activity and the paused note).
create or replace function public.team_members(p_tenant uuid)
returns table (user_id uuid, email text, role public.member_role, joined_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, u.email::text, m.role, m.created_at
  from public.tenant_members m
  join auth.users u on u.id = m.user_id
  where m.tenant_id = p_tenant and private.is_member(p_tenant)
  order by m.created_at;
$$;
revoke execute on function public.team_members(uuid) from public, anon;
grant execute on function public.team_members(uuid) to authenticated;
