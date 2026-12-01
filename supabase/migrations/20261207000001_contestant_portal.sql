-- Contestant portal (O17, O17b): contestants sign in with the email the organiser added and get their vote
-- link, code, share cards and (if the organiser allows) their own votes and place. Never money, never other
-- contestants' counts.

alter table public.events
  add column portal_show_votes boolean not null default true,
  add column portal_show_rank boolean not null default false,
  add column portal_share_cards boolean not null default true,
  add column portal_show_ussd boolean not null default true;
grant update (portal_show_votes, portal_show_rank, portal_share_cards, portal_show_ussd) on public.events to authenticated;
grant insert (portal_show_votes, portal_show_rank, portal_share_cards, portal_show_ussd) on public.events to authenticated;

alter table public.contestant_contacts add column invited_at timestamptz;
grant update (invited_at) on public.contestant_contacts to authenticated;
create index contestant_contacts_email on public.contestant_contacts (lower(email));

-- The signed-in person's contestant pages (published events only).
create or replace function public.my_contestant_pages()
returns table (contestant_id uuid, name text, code text, photo_path text, event_id uuid, event_name text, event_slug text, event_status text)
language sql
stable
security definer
set search_path = ''
as $$
  select k.id, k.name, k.code, k.photo_path, e.id, e.name, e.slug, e.status::text
  from public.contestant_contacts c
  join public.contestants k on k.id = c.contestant_id and k.deleted_at is null
  join public.events e on e.id = k.event_id and e.status <> 'draft'
  where c.email is not null
    and lower(c.email) = (select lower(u.email) from auth.users u where u.id = (select auth.uid()))
  order by e.created_at desc, k.name;
$$;

-- One contestant page. Votes and place follow the event's portal settings.
create or replace function public.contestant_portal(p_contestant uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k public.contestants;
  e public.events;
  v_email text;
  v_cats jsonb;
begin
  select lower(u.email) into v_email from auth.users u where u.id = (select auth.uid());
  select * into k from public.contestants where id = p_contestant and deleted_at is null;
  if not found or v_email is null or not exists (
    select 1 from public.contestant_contacts c where c.contestant_id = k.id and lower(c.email) = v_email
  ) then
    raise exception 'Not your page' using errcode = 'insufficient_privilege';
  end if;
  select * into e from public.events where id = k.event_id;
  if e.status = 'draft' then
    raise exception 'The event is not published yet' using errcode = 'check_violation';
  end if;

  select coalesce(jsonb_agg(x order by x ->> 'position', x ->> 'name'), '[]'::jsonb) into v_cats
  from (
    select jsonb_build_object(
      'id', c.id, 'name', c.name, 'position', lpad(c.position::text, 6, '0'),
      'votes', case when e.portal_show_votes and e.type <> 'election' then coalesce(t.votes, 0) end,
      'today', case when e.portal_show_votes and e.type <> 'election' then
        (select coalesce(sum(v.votes), 0) from public.votes v
         where v.category_id = c.id and v.contestant_id = k.id and v.created_at >= date_trunc('day', now())) end,
      'rank', case when e.portal_show_rank and e.type <> 'election' then
        (select 1 + count(*) from public.vote_totals o
         where o.category_id = c.id and o.contestant_id <> k.id and o.votes > coalesce(t.votes, 0)) end,
      'of', (select count(*) from public.category_entries ce2 join public.contestants k2 on k2.id = ce2.contestant_id
             where ce2.category_id = c.id and k2.deleted_at is null and k2.visible)
    ) as x
    from public.category_entries ce
    join public.categories c on c.id = ce.category_id and c.deleted_at is null
    left join public.vote_totals t on t.category_id = c.id and t.contestant_id = k.id
    where ce.contestant_id = k.id
  ) s;

  return jsonb_build_object(
    'id', k.id, 'name', k.name, 'code', k.code, 'subtitle', k.subtitle, 'photo_path', k.photo_path,
    'event', jsonb_build_object('id', e.id, 'name', e.name, 'slug', e.slug, 'type', e.type, 'status', e.status,
      'accent', e.accent, 'logo_path', e.logo_path, 'opens_at', e.opens_at, 'closes_at', e.closes_at, 'ussd', e.ussd_enabled and e.portal_show_ussd),
    'share_cards', e.portal_share_cards,
    'categories', v_cats
  );
end;
$$;

revoke execute on function public.my_contestant_pages() from public, anon;
revoke execute on function public.contestant_portal(uuid) from public, anon;
grant execute on function public.my_contestant_pages() to authenticated;
grant execute on function public.contestant_portal(uuid) to authenticated;
