-- Nominations (master plan §3 "Nominations", Flow E, Figma B6, B6b and O8).
-- The public puts names forward for a category; the organiser reviews each one (shortlist, reject,
-- merge likely duplicates); shortlisted nominees become contestants. The form is built per event and can
-- be overridden per category. Nominators confirm their email with a code; an optional fee is paid through
-- Paystack like votes. Nominations-only events use opens_at/closes_at; voting events can run a
-- nomination round before voting with their own window.

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
alter table public.events
  add column nominations_open_at timestamptz,
  add column nominations_close_at timestamptz,
  -- "Invited" nominators: emails or @domains that may nominate ("@ridgeview.edu.gh").
  add column nominator_allowlist text[] not null default '{}',
  add constraint events_nomination_window check (nominations_close_at is null or nominations_open_at is null or nominations_close_at > nominations_open_at);
grant update (nominations_open_at, nominations_close_at, nominator_allowlist) on public.events to authenticated;

-- When nominations run for an event: its own window (voting events) or the event window (nominations-only).
create or replace function private.nomination_window(e public.events)
returns table (opens timestamptz, closes timestamptz)
language sql
stable
set search_path = ''
as $$
  select case when e.type = 'nominations' then e.opens_at else e.nominations_open_at end,
         case when e.type = 'nominations' then e.closes_at else e.nominations_close_at end;
$$;

create or replace function private.nominations_state(e public.events)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  w record;
begin
  select * into w from private.nomination_window(e);
  if e.type not in ('nominations', 'paid_voting', 'free_poll') or w.opens is null then
    return 'none';
  end if;
  if e.status = 'draft' then
    return 'none';
  end if;
  if e.status = 'paused' then
    return 'paused';
  end if;
  if w.opens > now() then
    return 'not_open';
  end if;
  if (w.closes is not null and w.closes <= now()) or (e.type = 'nominations' and e.status = 'closed') then
    return 'closed';
  end if;
  return 'open';
end;
$$;

-- Anyone can see whether nominations are open (the public page needs it).
create or replace function public.nominations_status(p_event uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.nominations_state(e) from public.events e where e.id = p_event and e.status <> 'draft';
$$;

-- ---------------------------------------------------------------------------
-- Form builder (O8): event fields, or a category's own fields when it has any.
-- ---------------------------------------------------------------------------
create table public.nomination_fields (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid references public.categories (id) on delete cascade,
  position integer not null default 0,
  kind text not null check (kind in ('short_text', 'long_text', 'number', 'date', 'choice', 'photo', 'file', 'phone', 'email', 'link')),
  label text not null check (char_length(label) between 1 and 80),
  help text check (char_length(help) <= 160),
  required boolean not null default false,
  options text[] check (options is null or cardinality(options) <= 200),
  created_at timestamptz not null default now(),
  check (kind <> 'choice' or cardinality(options) >= 1)
);
create index nomination_fields_event on public.nomination_fields (event_id, category_id, position);

create trigger nomination_fields_tenant_matches before insert or update on public.nomination_fields
  for each row execute function private.event_tenant_matches();

alter table public.nomination_fields enable row level security;
grant select on public.nomination_fields to anon, authenticated;
grant insert, update, delete on public.nomination_fields to authenticated;
create policy nomination_fields_select_team on public.nomination_fields for select to authenticated using (private.is_member(tenant_id));
create policy nomination_fields_select_public on public.nomination_fields for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status <> 'draft'));
create policy nomination_fields_write on public.nomination_fields for insert to authenticated
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
create policy nomination_fields_update on public.nomination_fields for update to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]))
  with check (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));
create policy nomination_fields_delete on public.nomination_fields for delete to authenticated
  using (private.has_role(tenant_id, array['owner', 'admin']::public.member_role[]));

-- ---------------------------------------------------------------------------
-- Nominations
-- ---------------------------------------------------------------------------
create type public.nomination_status as enum ('unverified', 'pending_payment', 'to_review', 'shortlisted', 'rejected', 'merged');

create table public.nominations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  -- Shown to the nominator; also the Paystack reference when there is a fee.
  reference text not null unique check (reference ~ '^NM-[0-9A-F]{12}$'),
  nominee_name text not null check (char_length(nominee_name) between 1 and 80),
  -- Lower-case words in order, accents and punctuation removed: "ama serwaa". Finds likely duplicates.
  name_key text not null,
  answers jsonb not null default '{}'::jsonb,
  self_nomination boolean not null default false,
  nominator_email text not null check (nominator_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  status public.nomination_status not null default 'unverified',
  code_hash text,
  code_expires_at timestamptz,
  code_attempts integer not null default 0,
  fee_minor bigint,
  paid_with text,
  provider_ref text,
  merged_into uuid references public.nominations (id),
  contestant_id uuid references public.contestants (id) on delete set null,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (char_length(review_note) <= 300),
  created_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index nominations_event on public.nominations (event_id, status, submitted_at desc);
create index nominations_dupes on public.nominations (category_id, name_key);
create index nominations_email on public.nominations (event_id, lower(nominator_email), created_at);

alter table public.nominations enable row level security;
revoke all on public.nominations from anon;
revoke insert, update, delete on public.nominations from authenticated;
grant select on public.nominations to authenticated;
create policy nominations_select on public.nominations for select to authenticated
  using (private.is_member(tenant_id) and status not in ('unverified', 'pending_payment'));

-- "Ama Serwaa", "Serwaa Ama" and "AMA SERWAA!" all give "ama serwaa".
create or replace function private.name_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(string_agg(w, ' ' order by w), '')
  from unnest(regexp_split_to_array(lower(regexp_replace(translate(coalesce(p_name, ''),
    'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñƐɛƆɔ', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnEeOo'),
    '[^a-zA-Z0-9 ]', ' ', 'g')), '\s+')) as w
  where w <> '' and w not in ('mr', 'mrs', 'ms', 'dr', 'prof', 'jnr', 'jr', 'snr', 'sr');
$$;

-- Private files from nomination forms (photos, CVs). Uploaded with short-lived signed links made by the
-- server; only the organiser's team can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nomination-files', 'nomination-files', false, 10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;
create policy nomination_files_select on storage.objects for select to authenticated
  using (bucket_id = 'nomination-files' and private.is_member(private.path_tenant(name)));

-- ---------------------------------------------------------------------------
-- Nominator steps (server only: the server makes codes and sends the email)
-- ---------------------------------------------------------------------------
-- B6 Nominate: checks the window, who may nominate, the category and the answers, then stores an
-- unverified nomination with a code hash. Returns its reference.
create or replace function public.start_nomination(
  p_event uuid, p_category uuid, p_nominee text, p_answers jsonb, p_email text, p_self boolean, p_code_hash text
)
returns table (status text, reference text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.events;
  c public.categories;
  f record;
  v_state text;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name text := nullif(trim(coalesce(p_nominee, '')), '');
  v_ref text;
  v_val jsonb;
  v_answers jsonb := '{}'::jsonb;
  v_own boolean;
begin
  select * into e from public.events where id = p_event;
  if not found then
    return query select 'not_found', null::text;
    return;
  end if;
  v_state := private.nominations_state(e);
  if v_state <> 'open' then
    return query select v_state, null::text;
    return;
  end if;
  select * into c from public.categories where id = p_category and event_id = e.id and visible and deleted_at is null;
  if not found then
    return query select 'category', null::text;
    return;
  end if;
  if v_name is null or char_length(v_name) > 80 then
    return query select 'name', null::text;
    return;
  end if;
  if v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    return query select 'email', null::text;
    return;
  end if;
  if coalesce(p_self, false) and not e.allow_self_nomination then
    return query select 'no_self', null::text;
    return;
  end if;
  if e.nominators = 'invited' and not exists (
    select 1 from unnest(e.nominator_allowlist) a
    where lower(a) = v_email or (left(a, 1) = '@' and v_email like '%' || lower(a))
  ) then
    return query select 'not_invited', null::text;
    return;
  end if;
  -- 30 nominations a day per email per event; codes are checked one at a time.
  if (select count(*) from public.nominations n where n.event_id = e.id and lower(n.nominator_email) = v_email and n.created_at > now() - interval '1 day') >= 30 then
    return query select 'too_many', null::text;
    return;
  end if;
  if char_length(coalesce(p_code_hash, '')) < 32 then
    return query select 'invalid', null::text;
    return;
  end if;

  -- Answers: only fields of this form, required ones present, values short and of the right shape.
  v_own := exists (select 1 from public.nomination_fields x where x.event_id = e.id and x.category_id = c.id);
  for f in
    select * from public.nomination_fields x
    where x.event_id = e.id and (case when v_own then x.category_id = c.id else x.category_id is null end)
  loop
    v_val := p_answers -> f.id::text;
    if v_val is null or v_val = 'null'::jsonb or btrim(v_val #>> '{}') = '' then
      if f.required then
        return query select 'required:' || f.label, null::text;
        return;
      end if;
      continue;
    end if;
    if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > (case when f.kind = 'long_text' then 2000 else 300 end) then
      return query select 'invalid:' || f.label, null::text;
      return;
    end if;
    if (f.kind = 'choice' and not ((v_val #>> '{}') = any (f.options)))
      or (f.kind = 'number' and (v_val #>> '{}') !~ '^-?[0-9]+(\.[0-9]+)?$')
      or (f.kind = 'date' and (v_val #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$')
      or (f.kind = 'email' and (v_val #>> '{}') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')
      or (f.kind = 'phone' and regexp_replace(v_val #>> '{}', '[^0-9]', '', 'g') !~ '^[0-9]{7,15}$')
      or (f.kind in ('photo', 'file') and (v_val #>> '{}') !~ ('^' || e.tenant_id::text || '/' || e.id::text || '/[0-9a-f-]{36}\.[a-z0-9]{2,5}$'))
    then
      return query select 'invalid:' || f.label, null::text;
      return;
    end if;
    v_answers := v_answers || jsonb_build_object(f.id::text, v_val);
  end loop;

  loop
    v_ref := 'NM-' || private.random_hex(12);
    exit when not exists (select 1 from public.nominations n where n.reference = v_ref);
  end loop;
  insert into public.nominations (tenant_id, event_id, category_id, reference, nominee_name, name_key, answers, self_nomination,
    nominator_email, code_hash, code_expires_at, fee_minor)
  values (e.tenant_id, e.id, c.id, v_ref, v_name, private.name_key(v_name), v_answers, coalesce(p_self, false),
    v_email, p_code_hash, now() + interval '15 minutes', e.nomination_fee_minor);
  return query select 'sent', v_ref;
end;
$$;

-- New code for an unverified nomination (30 s apart, 5 tries per code).
create or replace function public.resend_nomination_code(p_reference text, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
begin
  select * into n from public.nominations where reference = p_reference for update;
  if not found or n.status <> 'unverified' then
    return 'not_found';
  end if;
  if n.code_expires_at > now() + interval '14 minutes 30 seconds' then
    return 'wait';
  end if;
  update public.nominations set code_hash = p_code_hash, code_expires_at = now() + interval '15 minutes', code_attempts = 0 where id = n.id;
  return 'sent';
end;
$$;

-- B6 Confirm: right code → to review (or waiting for the fee).
create or replace function public.confirm_nomination(p_reference text, p_code_hash text)
returns table (status text, fee_minor bigint, currency char(3), subaccount text, event_slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
  e public.events;
  v_sub text;
begin
  select * into n from public.nominations where reference = p_reference for update;
  if not found then
    return query select 'not_found', null::bigint, null::char(3), null::text, null::text;
    return;
  end if;
  select * into e from public.events where id = n.event_id;
  if n.status <> 'unverified' then
    return query select case when n.status = 'pending_payment' then 'pay' else 'done' end, n.fee_minor, e.currency, null::text, e.slug;
    return;
  end if;
  if n.code_expires_at <= now() then
    return query select 'expired', null::bigint, null::char(3), null::text, null::text;
    return;
  end if;
  if n.code_attempts >= 5 then
    return query select 'too_many', null::bigint, null::char(3), null::text, null::text;
    return;
  end if;
  if n.code_hash <> p_code_hash then
    update public.nominations set code_attempts = code_attempts + 1 where id = n.id;
    return query select case when n.code_attempts + 1 >= 5 then 'too_many' else 'wrong' end, null::bigint, null::char(3), null::text, null::text;
    return;
  end if;
  if private.nominations_state(e) <> 'open' then
    return query select 'closed', null::bigint, null::char(3), null::text, null::text;
    return;
  end if;
  if n.fee_minor is not null and n.fee_minor > 0 then
    select t.payout_subaccount into v_sub from public.tenants t where t.id = e.tenant_id;
    if v_sub is null then
      return query select 'no_payments', null::bigint, null::char(3), null::text, null::text;
      return;
    end if;
    update public.nominations set status = 'pending_payment', code_hash = null where id = n.id;
    return query select 'pay', n.fee_minor, e.currency, v_sub, e.slug;
    return;
  end if;
  update public.nominations set status = 'to_review', code_hash = null, submitted_at = now() where id = n.id;
  return query select 'done', null::bigint, e.currency, null::text, e.slug;
end;
$$;

-- Fee paid (server only, after the signed webhook and the status check).
create or replace function public.credit_nomination(p_reference text, p_provider_ref text, p_amount_minor bigint, p_currency text, p_paid_with text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
  e public.events;
begin
  select * into n from public.nominations where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  if n.status not in ('pending_payment', 'unverified') then
    return 'already';
  end if;
  select * into e from public.events where id = n.event_id;
  if p_amount_minor <> n.fee_minor or upper(p_currency) <> e.currency then
    insert into public.audit_log (tenant_id, action, target_type, target_id, data)
      values (n.tenant_id, 'payment.mismatch', 'nomination', n.reference, jsonb_build_object('event_id', n.event_id, 'expected', n.fee_minor, 'got', p_amount_minor));
    return 'mismatch';
  end if;
  update public.nominations set status = 'to_review', submitted_at = now(), paid_with = left(p_paid_with, 60), provider_ref = p_provider_ref where id = n.id;
  return 'credited';
end;
$$;

-- What the nominator sees after confirming or paying.
create or replace function public.nomination_receipt(p_reference text)
returns table (status text, nominee_name text, category_name text, event_slug text)
language sql
stable
security definer
set search_path = ''
as $$
  select case when n.status in ('unverified', 'pending_payment') then n.status::text else 'received' end, n.nominee_name, c.name, e.slug
  from public.nominations n join public.categories c on c.id = n.category_id join public.events e on e.id = n.event_id
  where n.reference = upper(trim(p_reference));
$$;

-- ---------------------------------------------------------------------------
-- Review (O8): owners and admins
-- ---------------------------------------------------------------------------
create or replace function private.require_nomination_editor(p_nomination uuid)
returns public.nominations
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
begin
  select * into n from public.nominations where id = p_nomination for update;
  if not found or n.status in ('unverified', 'pending_payment') then
    raise exception 'Nomination not found' using errcode = 'no_data_found';
  end if;
  if not private.has_role(n.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can review nominations' using errcode = 'insufficient_privilege';
  end if;
  return n;
end;
$$;

-- Shortlist: the nominee becomes a contestant in the category (or joins one with the same name there).
-- Returns the contestant id; the server copies the photo afterwards.
create or replace function public.shortlist_nomination(p_nomination uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
  v_contestant uuid;
begin
  n := private.require_nomination_editor(p_nomination);
  if n.status = 'merged' then
    raise exception 'This nomination was merged into another' using errcode = 'check_violation';
  end if;
  if n.status = 'shortlisted' and n.contestant_id is not null then
    return n.contestant_id;
  end if;
  select k.id into v_contestant
  from public.contestants k join public.category_entries ce on ce.contestant_id = k.id
  where ce.category_id = n.category_id and k.deleted_at is null and private.name_key(k.name) = n.name_key
  limit 1;
  if v_contestant is null then
    insert into public.contestants (event_id, tenant_id, name) values (n.event_id, n.tenant_id, n.nominee_name) returning id into v_contestant;
    insert into public.category_entries (category_id, contestant_id, tenant_id) values (n.category_id, v_contestant, n.tenant_id);
  end if;
  update public.nominations set status = 'shortlisted', contestant_id = v_contestant, reviewed_by = (select auth.uid()), reviewed_at = now() where id = n.id;
  -- Nominations merged into this one follow it.
  update public.nominations set contestant_id = v_contestant where merged_into = n.id;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
    values (n.tenant_id, (select auth.uid()), 'nomination.shortlisted', 'event', n.event_id::text,
      jsonb_build_object('event_id', n.event_id, 'nominee', n.nominee_name, 'reference', n.reference));
  return v_contestant;
end;
$$;

create or replace function public.reject_nomination(p_nomination uuid, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
begin
  n := private.require_nomination_editor(p_nomination);
  if n.status = 'shortlisted' then
    raise exception 'Already shortlisted. Remove the contestant instead.' using errcode = 'check_violation';
  end if;
  update public.nominations set status = 'rejected', review_note = left(nullif(trim(p_note), ''), 300), reviewed_by = (select auth.uid()), reviewed_at = now() where id = n.id;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (n.tenant_id, (select auth.uid()), 'nomination.rejected', 'event', n.event_id::text, left(nullif(trim(p_note), ''), 300),
      jsonb_build_object('event_id', n.event_id, 'nominee', n.nominee_name, 'reference', n.reference));
  return 'rejected';
end;
$$;

-- Back to review (undo a reject or a merge).
create or replace function public.reopen_nomination(p_nomination uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  n public.nominations;
begin
  n := private.require_nomination_editor(p_nomination);
  if n.status = 'shortlisted' then
    raise exception 'Already shortlisted. Remove the contestant instead.' using errcode = 'check_violation';
  end if;
  update public.nominations set status = 'to_review', merged_into = null, review_note = null where id = n.id;
  return 'to_review';
end;
$$;

-- Merge: the others count as one with the kept nomination. Kept records stay for the activity log.
create or replace function public.merge_nominations(p_keep uuid, p_others uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.nominations;
  o public.nominations;
  v_id uuid;
  v_n integer := 0;
begin
  k := private.require_nomination_editor(p_keep);
  if k.status in ('merged', 'rejected') then
    raise exception 'Keep a nomination that is still open' using errcode = 'check_violation';
  end if;
  foreach v_id in array coalesce(p_others, '{}') loop
    continue when v_id = k.id;
    o := private.require_nomination_editor(v_id);
    if o.event_id <> k.event_id or o.category_id <> k.category_id then
      raise exception 'Only nominations in the same category can be merged' using errcode = 'check_violation';
    end if;
    if o.status = 'shortlisted' then
      raise exception '% is already shortlisted', o.nominee_name using errcode = 'check_violation';
    end if;
    update public.nominations set status = 'merged', merged_into = k.id, contestant_id = k.contestant_id, reviewed_by = (select auth.uid()), reviewed_at = now() where id = o.id;
    v_n := v_n + 1;
  end loop;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
    values (k.tenant_id, (select auth.uid()), 'nomination.merged', 'event', k.event_id::text,
      jsonb_build_object('event_id', k.event_id, 'nominee', k.nominee_name, 'merged', v_n));
  return v_n;
end;
$$;

-- Counts for the chips: to review, shortlisted, rejected, likely duplicates; and how many nominated each.
create or replace function public.nomination_counts(p_event uuid)
returns table (to_review bigint, shortlisted bigint, rejected bigint, maybe_same bigint, total bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) filter (where n.status = 'to_review'), count(*) filter (where n.status = 'shortlisted'), count(*) filter (where n.status = 'rejected'),
    count(*) filter (where n.status = 'to_review' and n.dup > 1), count(*) filter (where n.status <> 'merged')
  from (
    select x.status, count(*) filter (where x.status not in ('merged', 'rejected')) over (partition by x.category_id, x.name_key) as dup
    from public.nominations x join public.events e on e.id = x.event_id
    where x.event_id = p_event and private.is_member(e.tenant_id) and x.status not in ('unverified', 'pending_payment')
  ) n;
$$;

-- Clean-up: unverified nominations older than a day go away.
create or replace function public.expire_nominations()
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (
    delete from public.nominations where status = 'unverified' and created_at < now() - interval '1 day' returning 1
  ), p as (
    update public.nominations set status = 'unverified' where status = 'pending_payment' and created_at < now() - interval '1 day' returning 1
  )
  select (select count(*) from d)::integer + (select count(*) from p)::integer;
$$;

revoke execute on function public.start_nomination(uuid, uuid, text, jsonb, text, boolean, text) from public, anon, authenticated;
revoke execute on function public.resend_nomination_code(text, text) from public, anon, authenticated;
revoke execute on function public.confirm_nomination(text, text) from public, anon, authenticated;
revoke execute on function public.credit_nomination(text, text, bigint, text, text) from public, anon, authenticated;
revoke execute on function public.expire_nominations() from public, anon, authenticated;
grant execute on function public.start_nomination(uuid, uuid, text, jsonb, text, boolean, text) to service_role;
grant execute on function public.resend_nomination_code(text, text) to service_role;
grant execute on function public.confirm_nomination(text, text) to service_role;
grant execute on function public.credit_nomination(text, text, bigint, text, text) to service_role;
grant execute on function public.expire_nominations() to service_role;
revoke execute on function public.nomination_receipt(text) from public;
revoke execute on function public.nominations_status(uuid) from public;
grant execute on function public.nomination_receipt(text) to anon, authenticated;
grant execute on function public.nominations_status(uuid) to anon, authenticated;
revoke execute on function public.shortlist_nomination(uuid) from public, anon;
revoke execute on function public.reject_nomination(uuid, text) from public, anon;
revoke execute on function public.reopen_nomination(uuid) from public, anon;
revoke execute on function public.merge_nominations(uuid, uuid[]) from public, anon;
revoke execute on function public.nomination_counts(uuid) from public, anon;
grant execute on function public.shortlist_nomination(uuid) to authenticated;
grant execute on function public.reject_nomination(uuid, text) to authenticated;
grant execute on function public.reopen_nomination(uuid) to authenticated;
grant execute on function public.merge_nominations(uuid, uuid[]) to authenticated;
grant execute on function public.nomination_counts(uuid) to authenticated;
revoke execute on function private.require_nomination_editor(uuid) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('votex-nomination-expiry', '17 * * * *', 'select public.expire_nominations()');
  end if;
end;
$$;

-- Nominations-only events: closing them by date works like voting (advance_event_statuses already does).
-- Publishing a nominations-only event needs a category (no contestants needed).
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
  return v_out;
end;
$$;

-- Default form for a new nominations event: "Why they deserve it". Organisers change it in the builder.
create or replace function private.default_nomination_form()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type = 'nominations' then
    insert into public.nomination_fields (tenant_id, event_id, position, kind, label, required)
      values (new.tenant_id, new.id, 0, 'long_text', 'Why they deserve it', false);
  end if;
  return new;
end;
$$;
create trigger events_default_nomination_form after insert on public.events
  for each row execute function private.default_nomination_form();
