-- O19 Activity: the audit log of one event, for its owners and admins.
-- audit_log rows point at their target (the event, a category, a contestant or an order reference);
-- this gathers every row that belongs to one event and sorts it into Voting, Money or Changes.

-- Which chip an entry sits under. Price changes count as money: they change what voters pay.
-- Settings changed after voting opened are logged one field per entry ('event.settings_changed').
create or replace function private.activity_kind(p_action text, p_data jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_action like 'payment.%' or p_action like 'payout.%' or p_action like 'refund.%' or p_action like '%.price_changed' then 'money'
    when p_action = 'event.settings_changed' then
      case
        when p_data ->> 'field' = 'price_minor' then 'money'
        when p_data ->> 'field' in ('opens_at', 'closes_at') then 'voting'
        else 'changes'
      end
    when p_action like 'event.%' or p_action like 'vote.%' or p_action like 'votes.%' or p_action like 'round.%' then 'voting'
    else 'changes'
  end;
$$;

-- Every audit entry of one event. No access check here: only the public functions below call it.
create or replace function private.event_audit(p_event uuid)
returns setof public.audit_log
language sql
stable
security definer
set search_path = ''
as $$
  select a.*
  from public.events e
  join public.audit_log a on a.tenant_id = e.tenant_id
  where e.id = p_event
    and (
      (a.target_type = 'event' and a.target_id = p_event::text)
      or (a.target_type = 'category' and a.target_id in (select c.id::text from public.categories c where c.event_id = p_event))
      or (a.target_type = 'contestant' and a.target_id in (select k.id::text from public.contestants k where k.event_id = p_event))
      or (a.target_type = 'vote_order' and a.target_id in (select o.reference from public.vote_orders o where o.event_id = p_event))
      or a.data ->> 'event_id' = p_event::text
    );
$$;

-- Newest first. p_kind: 'all', 'voting', 'money' or 'changes'. total = matching entries before the limit.
create or replace function public.event_activity(p_event uuid, p_kind text default 'all', p_limit integer default 50)
returns table (
  id bigint, created_at timestamptz, actor_id uuid, action text, kind text,
  target_type text, target_id text, reason text, data jsonb, total bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.created_at, a.actor_id, a.action, private.activity_kind(a.action, a.data),
    a.target_type, a.target_id, a.reason, a.data, count(*) over ()
  from public.events e
  cross join lateral private.event_audit(e.id) a
  where e.id = p_event
    and private.has_role(e.tenant_id, array['owner', 'admin']::public.member_role[])
    and (coalesce(p_kind, 'all') = 'all' or private.activity_kind(a.action, a.data) = p_kind)
  order by a.created_at desc, a.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 5000);
$$;

-- Entries per chip, for the counts on Voting, Money and Changes.
create or replace function public.event_activity_counts(p_event uuid)
returns table (kind text, entries bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select private.activity_kind(a.action, a.data), count(*)
  from public.events e
  cross join lateral private.event_audit(e.id) a
  where e.id = p_event
    and private.has_role(e.tenant_id, array['owner', 'admin']::public.member_role[])
  group by 1;
$$;

revoke execute on function private.activity_kind(text, jsonb) from public, anon, authenticated;
revoke execute on function private.event_audit(uuid) from public, anon, authenticated;
revoke execute on function public.event_activity(uuid, text, integer) from public, anon;
revoke execute on function public.event_activity_counts(uuid) from public, anon;
grant execute on function public.event_activity(uuid, text, integer) to authenticated;
grant execute on function public.event_activity_counts(uuid) to authenticated;
