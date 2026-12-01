-- Event settings (master plan §3 "Lock", §5) and Finance (O15).
--
-- Lock rule, enforced here so no screen or script can get round it:
--   • The event link (slug), currency and type never change once the event is published
--     (links are printed on posters; prices and payments are in the event currency).
--   • Once voting has opened (published and live, paused or closed), changing the price, quick picks,
--     dates, results settings or the per-phone limit needs a reason, and each change is written to
--     Activity ('event.settings_changed', data {field, from, to}).
--   • Closed events stay closed: their dates cannot move. Open events cannot move their opening time,
--     and a published event's closing time must stay in the future (closing early is "Close voting now").
--   • Name, description, cover, logo and accent change any time without a reason.
-- Status changes (change_event_status, the minute job) own their own date moves and are left alone here.

-- ---------------------------------------------------------------------------
-- The lock, on every update of an event
-- ---------------------------------------------------------------------------
create or replace function private.events_settings_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_published boolean := old.published_at is not null;
  v_opened boolean := old.published_at is not null and old.status in ('live', 'paused', 'closed');
  v_reason text := nullif(trim(coalesce(current_setting('votex.change_reason', true), '')), '');
  v_changes jsonb := '[]'::jsonb;
  v_change jsonb;
begin
  -- Publishing, opening, pausing and closing move dates on purpose; change_event_status checks those.
  if new.status is distinct from old.status then
    return new;
  end if;

  if v_published then
    if new.slug is distinct from old.slug then
      raise exception 'The event link cannot change after publishing' using errcode = 'check_violation';
    end if;
    if new.currency is distinct from old.currency then
      raise exception 'The currency cannot change after publishing' using errcode = 'check_violation';
    end if;
    if new.type is distinct from old.type then
      raise exception 'The event type cannot change after publishing' using errcode = 'check_violation';
    end if;
    if (new.opens_at is null or new.closes_at is null)
       and (new.opens_at is distinct from old.opens_at or new.closes_at is distinct from old.closes_at) then
      raise exception 'Set both dates' using errcode = 'check_violation';
    end if;
    if new.type = 'paid_voting' and new.price_minor is null and old.price_minor is not null then
      raise exception 'Set a price' using errcode = 'check_violation';
    end if;
  end if;

  if old.status = 'closed'
     and (new.opens_at is distinct from old.opens_at or new.closes_at is distinct from old.closes_at) then
    raise exception 'Voting has closed. The dates cannot change.' using errcode = 'check_violation';
  end if;
  if old.status in ('live', 'paused') and new.opens_at is distinct from old.opens_at then
    raise exception 'Voting is already open. The opening time cannot change.' using errcode = 'check_violation';
  end if;
  if old.status in ('scheduled', 'live', 'paused') and new.closes_at is distinct from old.closes_at
     and new.closes_at <= now() then
    raise exception 'Pick a closing time in the future' using errcode = 'check_violation';
  end if;

  if (new.quick_picks is distinct from old.quick_picks or new.default_pick is distinct from old.default_pick)
     and not (new.default_pick = any (new.quick_picks)) then
    raise exception 'Pick the default from the quick picks' using errcode = 'check_violation';
  end if;

  if not v_opened then
    return new;
  end if;

  -- Locked fields: collect what changed.
  if new.price_minor is distinct from old.price_minor then
    v_changes := v_changes || jsonb_build_object('field', 'price_minor', 'from', to_jsonb(old.price_minor), 'to', to_jsonb(new.price_minor));
  end if;
  if new.quick_picks is distinct from old.quick_picks then
    v_changes := v_changes || jsonb_build_object('field', 'quick_picks', 'from', to_jsonb(old.quick_picks), 'to', to_jsonb(new.quick_picks));
  end if;
  if new.opens_at is distinct from old.opens_at then
    v_changes := v_changes || jsonb_build_object('field', 'opens_at', 'from', to_jsonb(old.opens_at), 'to', to_jsonb(new.opens_at));
  end if;
  if new.closes_at is distinct from old.closes_at then
    v_changes := v_changes || jsonb_build_object('field', 'closes_at', 'from', to_jsonb(old.closes_at), 'to', to_jsonb(new.closes_at));
  end if;
  if new.show_live_results is distinct from old.show_live_results then
    v_changes := v_changes || jsonb_build_object('field', 'show_live_results', 'from', to_jsonb(old.show_live_results), 'to', to_jsonb(new.show_live_results));
  end if;
  if new.hide_results_last_hours is distinct from old.hide_results_last_hours then
    v_changes := v_changes || jsonb_build_object('field', 'hide_results_last_hours', 'from', to_jsonb(old.hide_results_last_hours), 'to', to_jsonb(new.hide_results_last_hours));
  end if;
  if new.max_votes_per_phone is distinct from old.max_votes_per_phone then
    v_changes := v_changes || jsonb_build_object('field', 'max_votes_per_phone', 'from', to_jsonb(old.max_votes_per_phone), 'to', to_jsonb(new.max_votes_per_phone));
  end if;

  if jsonb_array_length(v_changes) = 0 then
    return new;
  end if;
  if v_reason is null or char_length(v_reason) < 3 then
    raise exception 'Voting has opened. Enter a reason for this change.' using errcode = 'check_violation';
  end if;

  for v_change in select value from jsonb_array_elements(v_changes) loop
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (old.tenant_id, (select auth.uid()), 'event.settings_changed', 'event', old.id::text, left(v_reason, 300), v_change);
  end loop;
  return new;
end;
$$;

create trigger events_settings_lock before update on public.events
  for each row execute function private.events_settings_lock();

revoke execute on function private.events_settings_lock() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Save settings (O-settings). Runs as the caller, so row-level security and column rights apply:
-- only owners and admins of the event's organiser can change it. The reason reaches the lock above.
-- ---------------------------------------------------------------------------
create or replace function public.update_event_settings(p_event uuid, p_changes jsonb, p_reason text default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_allowed constant text[] := array[
    'name', 'description', 'cover_path', 'accent', 'slug', 'currency', 'price_minor', 'quick_picks', 'default_pick',
    'opens_at', 'closes_at', 'show_live_results', 'hide_results_last_hours', 'max_votes_per_phone'
  ];
  v_key text;
  v_picks integer[];
  v_rows integer;
begin
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'Nothing to save' using errcode = 'invalid_parameter_value';
  end if;
  for v_key in select jsonb_object_keys(p_changes) loop
    if not v_key = any (v_allowed) then
      raise exception 'Unknown setting: %', v_key using errcode = 'invalid_parameter_value';
    end if;
  end loop;
  if p_changes ? 'quick_picks' then
    select array_agg(x::integer order by x::integer) into v_picks
    from (select distinct value as x from jsonb_array_elements_text(p_changes -> 'quick_picks')) s;
  end if;

  perform set_config('votex.change_reason', coalesce(left(trim(p_reason), 300), ''), true);

  update public.events set
    name = case when p_changes ? 'name' then trim(p_changes ->> 'name') else name end,
    description = case when p_changes ? 'description' then nullif(trim(p_changes ->> 'description'), '') else description end,
    cover_path = case when p_changes ? 'cover_path' then p_changes ->> 'cover_path' else cover_path end,
    accent = case when p_changes ? 'accent' then p_changes ->> 'accent' else accent end,
    slug = case when p_changes ? 'slug' then p_changes ->> 'slug' else slug end,
    currency = case when p_changes ? 'currency' then upper(p_changes ->> 'currency') else currency end,
    price_minor = case when p_changes ? 'price_minor' then (p_changes ->> 'price_minor')::bigint else price_minor end,
    quick_picks = case when p_changes ? 'quick_picks' then coalesce(v_picks, '{}') else quick_picks end,
    default_pick = case when p_changes ? 'default_pick' then (p_changes ->> 'default_pick')::integer else default_pick end,
    opens_at = case when p_changes ? 'opens_at' then (p_changes ->> 'opens_at')::timestamptz else opens_at end,
    closes_at = case when p_changes ? 'closes_at' then (p_changes ->> 'closes_at')::timestamptz else closes_at end,
    show_live_results = case when p_changes ? 'show_live_results' then (p_changes ->> 'show_live_results')::boolean else show_live_results end,
    hide_results_last_hours = case when p_changes ? 'hide_results_last_hours' then (p_changes ->> 'hide_results_last_hours')::smallint else hide_results_last_hours end,
    max_votes_per_phone = case when p_changes ? 'max_votes_per_phone' then (p_changes ->> 'max_votes_per_phone')::integer else max_votes_per_phone end
  where id = p_event;
  get diagnostics v_rows = row_count;

  perform set_config('votex.change_reason', '', true);

  if v_rows = 0 then
    raise exception 'Only owners and admins can do this' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

revoke execute on function public.update_event_settings(uuid, jsonb, text) from public, anon;
grant execute on function public.update_event_settings(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Finance (O15). Money is read from paid orders and their verified payments only.
-- Paid to you = amount − Votex fee − Paystack fee. Owners, admins and finance only.
-- ---------------------------------------------------------------------------
create or replace function public.tenant_finance_summary(p_tenant uuid)
returns table (
  currency char(3), payments bigint, votes bigint, revenue_minor bigint, votex_fee_minor bigint,
  paystack_fee_minor bigint, paid_to_you_minor bigint, last_paid_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_tenant, array['owner', 'admin', 'finance']::public.member_role[]) then
    raise exception 'Only owners and finance can see money' using errcode = 'insufficient_privilege';
  end if;
  return query
    select o.currency,
      count(*)::bigint,
      coalesce(sum(o.votes), 0)::bigint,
      coalesce(sum(o.amount_minor), 0)::bigint,
      coalesce(sum(o.fee_minor), 0)::bigint,
      coalesce(sum(coalesce(y.provider_fee_minor, 0)), 0)::bigint,
      coalesce(sum(o.amount_minor - o.fee_minor - coalesce(y.provider_fee_minor, 0)), 0)::bigint,
      max(o.paid_at)
    from public.vote_orders o
    left join public.payments y on y.order_id = o.id
    where o.tenant_id = p_tenant and o.status = 'paid'
    group by o.currency
    order by count(*) desc;
end;
$$;

-- One row per event that takes money (published paid voting) or has taken any.
create or replace function public.tenant_event_revenue(p_tenant uuid)
returns table (
  event_id uuid, name text, status public.event_status, currency char(3), payments bigint, votes bigint,
  revenue_minor bigint, votex_fee_minor bigint, paystack_fee_minor bigint, paid_to_you_minor bigint,
  last_paid_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_tenant, array['owner', 'admin', 'finance']::public.member_role[]) then
    raise exception 'Only owners and finance can see money' using errcode = 'insufficient_privilege';
  end if;
  return query
    with paid as (
      select o.event_id,
        count(*)::bigint as payments,
        sum(o.votes)::bigint as votes,
        sum(o.amount_minor)::bigint as revenue,
        sum(o.fee_minor)::bigint as votex_fee,
        sum(coalesce(y.provider_fee_minor, 0))::bigint as paystack_fee,
        max(o.paid_at) as last_paid_at
      from public.vote_orders o
      left join public.payments y on y.order_id = o.id
      where o.tenant_id = p_tenant and o.status = 'paid'
      group by o.event_id
    )
    select e.id, e.name, e.status, e.currency,
      coalesce(p.payments, 0), coalesce(p.votes, 0), coalesce(p.revenue, 0), coalesce(p.votex_fee, 0),
      coalesce(p.paystack_fee, 0), coalesce(p.revenue - p.votex_fee - p.paystack_fee, 0), p.last_paid_at
    from public.events e
    left join paid p on p.event_id = e.id
    where e.tenant_id = p_tenant
      and (p.event_id is not null or (e.type = 'paid_voting' and e.status <> 'draft'))
    order by p.last_paid_at desc nulls last, e.created_at desc;
end;
$$;

revoke execute on function public.tenant_finance_summary(uuid) from public, anon;
revoke execute on function public.tenant_event_revenue(uuid) from public, anon;
grant execute on function public.tenant_finance_summary(uuid) to authenticated;
grant execute on function public.tenant_event_revenue(uuid) to authenticated;
