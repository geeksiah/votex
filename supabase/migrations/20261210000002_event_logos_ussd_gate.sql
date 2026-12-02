-- Event logos (the event's own picture beside its name): event-logos/{tenant_id}/{event_id}/logo-….png,
-- same rules as covers. And USSD needs Votex to switch it on for an organiser first.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-logos', 'event-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy event_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'event-logos' and private.has_role(private.path_tenant(name), array['owner', 'admin']::public.member_role[]));
create policy event_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'event-logos' and private.has_role(private.path_tenant(name), array['owner', 'admin']::public.member_role[]))
  with check (bucket_id = 'event-logos' and private.has_role(private.path_tenant(name), array['owner', 'admin']::public.member_role[]));
create policy event_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'event-logos' and private.has_role(private.path_tenant(name), array['owner', 'admin']::public.member_role[]));

-- USSD: off for every organiser until Votex staff switch it on (Platform → client). Organisers then turn it
-- on per event. Turning an organiser off frees their events' codes.
alter table public.tenants add column ussd_allowed boolean not null default false;

create or replace function private.events_ussd_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
  v_allowed boolean;
begin
  if tg_op = 'UPDATE' and new.ussd_code is distinct from old.ussd_code then
    return new;
  end if;
  select t.ussd_allowed into v_allowed from public.tenants t where t.id = new.tenant_id;
  if new.ussd_enabled and not coalesce(v_allowed, false)
     and (tg_op = 'INSERT' or not old.ussd_enabled) then
    raise exception 'USSD is not on for your organisation yet. Ask Votex to switch it on.' using errcode = 'check_violation';
  end if;
  if not new.ussd_enabled or not coalesce(v_allowed, false) or new.type <> 'paid_voting' or new.status = 'draft' then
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

-- The server-side order check too: no USSD orders for organisers without USSD.
create or replace function private.tenant_ussd_ok(p_category uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(t.ussd_allowed and e.ussd_enabled, false)
  from public.categories c join public.events e on e.id = c.event_id join public.tenants t on t.id = e.tenant_id
  where c.id = p_category;
$$;
revoke execute on function private.tenant_ussd_ok(uuid) from public, anon, authenticated;

-- Events switched on before this change keep USSD only if their organiser is allowed (none are yet).
update public.events set ussd_code = null where ussd_code is not null;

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
  if not coalesce(private.tenant_ussd_ok(p_category), false) then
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
