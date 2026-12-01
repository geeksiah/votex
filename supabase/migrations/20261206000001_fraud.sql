-- Fraud flags (master plan §5 "Fraud flags", Figma O19 "Needs a look" and P7).
-- The database watches the vote ledger and payments as they land and raises a flag when something looks
-- unusual: a burst of votes for one contestant from few payers, one payer making many payments in minutes,
-- many failed payments (card testing), or a large offline entry. Flags never block voting by themselves:
-- the organiser looks, then marks it fine, or holds the votes (taken off the results until released), and
-- can refund single payments from Transactions. Every decision is in the audit log.

alter table public.events add column flag_unusual boolean not null default true;
grant update (flag_unusual) on public.events to authenticated;
grant insert (flag_unusual) on public.events to authenticated;

create type public.flag_level as enum ('high', 'medium', 'low');
create type public.flag_status as enum ('open', 'fine', 'held', 'released');

create table public.fraud_flags (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  kind text not null check (kind in ('burst', 'velocity', 'failed_payments', 'offline_large')),
  level public.flag_level not null,
  -- Same problem, same flag: later hits within 30 minutes update it instead of piling up.
  dedupe_key text not null,
  title text not null,
  summary text not null,
  data jsonb not null default '{}'::jsonb,
  order_ids uuid[] not null default '{}',
  status public.flag_status not null default 'open',
  held_votes integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  note text check (char_length(note) <= 300),
  notified_at timestamptz
);
create index fraud_flags_event on public.fraud_flags (event_id, created_at desc);
create index fraud_flags_open on public.fraud_flags (event_id, dedupe_key) where status = 'open';
create index fraud_flags_notify on public.fraud_flags (created_at) where notified_at is null;
alter table public.fraud_flags enable row level security;
grant select on public.fraud_flags to authenticated;
create policy fraud_flags_select on public.fraud_flags for select to authenticated using (private.is_member(tenant_id));

-- Speeds up the checks below.
create index if not exists votes_contestant_time on public.votes (category_id, contestant_id, created_at);
create index if not exists vote_orders_payer_time on public.vote_orders (event_id, payer_key, paid_at) where status = 'paid';

create or replace function private.raise_flag(
  p_event uuid, p_kind text, p_level public.flag_level, p_key text, p_title text, p_summary text, p_data jsonb, p_orders uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  v_id uuid;
begin
  select * into e from public.events where id = p_event;
  if not found or not e.flag_unusual then
    return;
  end if;
  select id into v_id from public.fraud_flags
    where event_id = p_event and dedupe_key = p_key and status = 'open' and updated_at > now() - interval '30 minutes'
    order by created_at desc limit 1 for update;
  if found then
    update public.fraud_flags
      set summary = p_summary, data = p_data, level = least(level, p_level),
          order_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(order_ids || coalesce(p_orders, '{}')) x),
          updated_at = now()
      where id = v_id;
  else
    insert into public.fraud_flags (tenant_id, event_id, kind, level, dedupe_key, title, summary, data, order_ids)
      values (e.tenant_id, e.id, p_kind, p_level, p_key, p_title, p_summary, p_data, coalesce(p_orders, '{}'));
  end if;
end;
$$;

-- Paid votes: a burst for one contestant, or one payer paying again and again.
create or replace function private.check_paid_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.vote_orders;
  v_recent bigint;
  v_payers bigint;
  v_payments bigint;
  v_orders uuid[];
  v_usual numeric;
  v_name text;
  v_code text;
  v_masks text;
  v_n bigint;
begin
  if new.order_id is null or new.votes <= 0 then
    return new;
  end if;
  select * into o from public.vote_orders where id = new.order_id;

  -- Burst: 3 minutes for this contestant, against the event's usual pace over the hour before.
  select coalesce(sum(v.votes), 0), count(distinct vo.payer_key), count(*), array_agg(vo.id)
    into v_recent, v_payers, v_payments, v_orders
  from public.votes v join public.vote_orders vo on vo.id = v.order_id
  where v.category_id = new.category_id and v.contestant_id = new.contestant_id and v.votes > 0
    and v.created_at > now() - interval '3 minutes';
  select coalesce(sum(v.votes), 0) / 57.0 into v_usual from public.votes v
  where v.event_id = new.event_id and v.votes > 0 and v.order_id is not null
    and v.created_at between now() - interval '60 minutes' and now() - interval '3 minutes';
  if v_recent >= 200 and v_recent >= greatest(10 * v_usual * 3, 100) and v_payers <= 3 then
    select k.name, k.code into v_name, v_code from public.contestants k where k.id = new.contestant_id;
    select string_agg(distinct split_part(vo.payer_key, ' #', 1), ', ') into v_masks
      from public.vote_orders vo where vo.id = any (v_orders) and vo.payer_key is not null;
    perform private.raise_flag(new.event_id, 'burst', 'high', 'burst:' || new.contestant_id,
      'Burst of votes',
      format('%s votes for %s in 3 minutes from %s %s', v_recent, v_name, v_payers, case when v_payers = 1 then 'payer' else 'payers' end),
      jsonb_build_object('contestant_id', new.contestant_id, 'category_id', new.category_id, 'name', v_name, 'code', v_code,
        'votes', v_recent, 'payments', v_payments, 'payers', v_masks, 'usual_per_minute', round(v_usual), 'to', now()),
      v_orders);
  end if;

  -- Velocity: one payer (phone or card) with 15 or more payments in 10 minutes.
  if o.payer_key is not null then
    select count(*), coalesce(sum(vo.votes), 0), array_agg(vo.id) into v_payments, v_n, v_orders
    from public.vote_orders vo
    where vo.event_id = o.event_id and vo.payer_key = o.payer_key and vo.status = 'paid' and vo.paid_at > now() - interval '10 minutes';
    if v_payments >= 15 then
      perform private.raise_flag(o.event_id, 'velocity', 'medium', 'velocity:' || o.payer_key,
        'One payer, many payments',
        format('%s paid %s times in 10 minutes (%s votes)', split_part(o.payer_key, ' #', 1), v_payments, v_n),
        jsonb_build_object('payer', split_part(o.payer_key, ' #', 1), 'payments', v_payments, 'votes', v_n),
        v_orders);
    end if;
  end if;
  return new;
end;
$$;
create trigger votes_check_paid after insert on public.votes
  for each row when (new.order_id is not null) execute function private.check_paid_vote();

-- Card testing: in the last hour at least 20 attempts and more than half failed.
create or replace function private.check_failed_payments()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_all bigint;
  v_failed bigint;
begin
  if new.status <> 'failed' or old.status = 'failed' then
    return new;
  end if;
  select count(*), count(*) filter (where status = 'failed') into v_all, v_failed
  from public.vote_orders where event_id = new.event_id and created_at > now() - interval '1 hour' and status <> 'abandoned';
  if v_all >= 20 and v_failed * 2 > v_all then
    perform private.raise_flag(new.event_id, 'failed_payments', 'low', 'failed',
      'Many failed payments',
      format('%s%% of payments failed in the last hour (%s of %s)', round(v_failed * 100.0 / v_all), v_failed, v_all),
      jsonb_build_object('failed', v_failed, 'attempts', v_all), '{}');
  end if;
  return new;
end;
$$;
create trigger vote_orders_check_failed after update of status on public.vote_orders
  for each row execute function private.check_failed_payments();

-- A large offline entry: at least 100 votes and a fifth or more of what the category has.
create or replace function private.check_offline()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total bigint;
  v_name text;
begin
  select coalesce(sum(votes), 0) into v_total from public.vote_totals where category_id = new.category_id;
  if new.votes >= 100 and new.votes * 5 >= v_total then
    select name into v_name from public.contestants where id = new.contestant_id;
    perform private.raise_flag(new.event_id, 'offline_large', 'medium', 'offline:' || new.id,
      'Large offline entry',
      format('%s offline votes for %s, %s%% of the category so far', new.votes, v_name, case when v_total = 0 then 100 else round(new.votes * 100.0 / v_total) end),
      jsonb_build_object('contestant_id', new.contestant_id, 'category_id', new.category_id, 'name', v_name, 'votes', new.votes, 'entry', new.id), '{}');
  end if;
  return new;
end;
$$;
create trigger offline_votes_check after insert on public.offline_votes
  for each row execute function private.check_offline();

-- Review: fine (keep), hold (take the flagged paid votes off the results), release (put held votes back,
-- less any that were refunded meanwhile).
create or replace function public.review_fraud_flag(p_flag uuid, p_action text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.fraud_flags;
  v_votes integer;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into f from public.fraud_flags where id = p_flag for update;
  if not found or not private.has_role(f.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can review flags' using errcode = 'insufficient_privilege';
  end if;
  if p_action = 'hold' then
    if f.status <> 'open' then
      return f.status::text;
    end if;
    if f.kind not in ('burst', 'velocity') or cardinality(f.order_ids) = 0 then
      raise exception 'There are no paid votes to hold on this flag' using errcode = 'check_violation';
    end if;
    -- One reversal row per contestant, so the totals stay right.
    insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason, actor_id)
      select f.tenant_id, f.event_id, o.category_id, o.contestant_id, -sum(o.votes)::integer, 'web', 'Held for review: ' || f.title, (select auth.uid())
      from public.vote_orders o where o.id = any (f.order_ids) and o.status = 'paid'
      group by o.category_id, o.contestant_id;
    select coalesce(sum(votes), 0) into v_votes from public.vote_orders where id = any (f.order_ids) and status = 'paid';
    update public.fraud_flags set status = 'held', held_votes = v_votes, reviewed_by = (select auth.uid()), reviewed_at = now(), note = coalesce(v_note, note) where id = f.id;
  elsif p_action = 'release' then
    if f.status <> 'held' then
      return f.status::text;
    end if;
    insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason, actor_id)
      select f.tenant_id, f.event_id, o.category_id, o.contestant_id, sum(o.votes)::integer, 'web', 'Released after review: ' || f.title, (select auth.uid())
      from public.vote_orders o where o.id = any (f.order_ids) and o.status = 'paid'
      group by o.category_id, o.contestant_id;
    update public.fraud_flags set status = 'released', reviewed_by = (select auth.uid()), reviewed_at = now(), note = coalesce(v_note, note) where id = f.id;
  elsif p_action = 'fine' then
    if f.status = 'held' then
      return public.review_fraud_flag(p_flag, 'release', coalesce(v_note, 'Checked and fine'));
    end if;
    if f.status <> 'open' then
      return f.status::text;
    end if;
    update public.fraud_flags set status = 'fine', reviewed_by = (select auth.uid()), reviewed_at = now(), note = v_note where id = f.id;
  else
    raise exception 'Unknown action' using errcode = 'check_violation';
  end if;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (f.tenant_id, (select auth.uid()), 'flag.' || case p_action when 'hold' then 'held' when 'release' then 'released' else 'fine' end,
      'event', f.event_id::text, v_note, jsonb_build_object('event_id', f.event_id, 'flag', f.id, 'title', f.title, 'summary', f.summary));
  return case p_action when 'hold' then 'held' when 'release' then 'released' else 'fine' end;
end;
$$;

-- Holds are refunded votes too: a refunded order inside a held flag must not come back on release.
-- release adds back only orders still 'paid', and refund_vote_order already reverses refunded votes, so
-- a refund after a hold would remove the votes twice. Refunds of held orders add the held part back.
create or replace function private.refund_held_fix()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'refunded' and old.status = 'paid' and exists (
    select 1 from public.fraud_flags f where f.event_id = new.event_id and f.status = 'held' and new.id = any (f.order_ids)
  ) then
    insert into public.votes (tenant_id, event_id, category_id, contestant_id, votes, channel, reason)
      values (new.tenant_id, new.event_id, new.category_id, new.contestant_id, new.votes, new.channel, 'Held votes refunded: hold lifted for this payment');
    update public.fraud_flags set held_votes = greatest(0, held_votes - new.votes)
      where event_id = new.event_id and status = 'held' and new.id = any (order_ids);
  end if;
  return new;
end;
$$;
create trigger vote_orders_refund_held after update of status on public.vote_orders
  for each row execute function private.refund_held_fix();

-- Who to email about new flags (cron): owners and admins of each event's organiser.
create or replace function public.flags_to_notify()
returns table (flag_id uuid, event_id uuid, event_name text, level public.flag_level, title text, summary text, emails text[])
language sql
security definer
set search_path = ''
as $$
  with picked as (
    update public.fraud_flags f set notified_at = now()
    where f.id in (select id from public.fraud_flags where notified_at is null and created_at > now() - interval '1 day' order by created_at limit 50)
    returning f.*
  )
  select p.id, p.event_id, e.name, p.level, p.title, p.summary,
    array(select u.email::text from public.tenant_members m join auth.users u on u.id = m.user_id
          where m.tenant_id = p.tenant_id and m.role in ('owner', 'admin') and u.email is not null)
  from picked p join public.events e on e.id = p.event_id;
$$;

revoke execute on function private.raise_flag(uuid, text, public.flag_level, text, text, text, jsonb, uuid[]) from public, anon, authenticated;
revoke execute on function public.review_fraud_flag(uuid, text, text) from public, anon;
revoke execute on function public.flags_to_notify() from public, anon, authenticated;
grant execute on function public.review_fraud_flag(uuid, text, text) to authenticated;
grant execute on function public.flags_to_notify() to service_role;
