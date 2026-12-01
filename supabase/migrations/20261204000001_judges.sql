-- Judges and scoring (master plan §3 "Judges", Figma O9, O9b and O5).
-- A judges round has scoring criteria with weights. Organisers invite judges by email and give each one
-- categories. Judges sign in with an email code to their own portal, score each entry 0–10 per criterion
-- (or mark "did not perform"), then submit a category, which locks it. Scores stay hidden from everyone
-- (organisers included) until the organiser releases them; release needs every judge to have submitted,
-- or a reason. The final result mixes rounds by their share (e.g. public vote 70%, judges 30%).

-- ---------------------------------------------------------------------------
-- Criteria (per judges round)
-- ---------------------------------------------------------------------------
create table public.judging_criteria (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  round_id uuid not null references public.rounds (id) on delete cascade,
  position integer not null default 0,
  name text not null check (char_length(name) between 1 and 60),
  weight_pct smallint not null check (weight_pct between 1 and 100),
  created_at timestamptz not null default now()
);
create index judging_criteria_round on public.judging_criteria (round_id, position);
create trigger judging_criteria_tenant_matches before insert or update on public.judging_criteria
  for each row execute function private.event_tenant_matches();

alter table public.rounds add column scores_released_at timestamptz;

-- Who can manage judging: owners, admins and judge coordinators.
create or replace function private.can_manage_judges(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role(p_tenant, array['owner', 'admin', 'judge_coordinator']::public.member_role[]);
$$;
grant execute on function private.can_manage_judges(uuid) to authenticated;

-- Criteria cannot change once any judge has scored in the round.
create or replace function private.criteria_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.judge_scores s join public.judges j on j.id = s.judge_id where j.round_id = coalesce(old.round_id, new.round_id)) then
    raise exception 'Judges have started scoring. Criteria cannot change now.' using errcode = 'check_violation';
  end if;
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- Judges and their categories
-- ---------------------------------------------------------------------------
create table public.judges (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  round_id uuid not null references public.rounds (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  -- Set when the judge first signs in with this email.
  user_id uuid references auth.users (id) on delete set null,
  category_ids uuid[] not null default '{}',
  invited_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index judges_round_email on public.judges (round_id, lower(email));
create index judges_user on public.judges (user_id);
create trigger judges_tenant_matches before insert or update on public.judges
  for each row execute function private.event_tenant_matches();

create table public.judge_scores (
  judge_id uuid not null references public.judges (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  contestant_id uuid not null references public.contestants (id) on delete cascade,
  criterion_id uuid not null references public.judging_criteria (id) on delete cascade,
  score smallint not null check (score between 0 and 10),
  updated_at timestamptz not null default now(),
  primary key (judge_id, category_id, contestant_id, criterion_id)
);

-- "Did not perform": the entry is skipped by this judge and left out of their average.
create table public.judge_skips (
  judge_id uuid not null references public.judges (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  contestant_id uuid not null references public.contestants (id) on delete cascade,
  primary key (judge_id, category_id, contestant_id)
);

create table public.judge_submissions (
  judge_id uuid not null references public.judges (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  submitted_at timestamptz not null default now(),
  primary key (judge_id, category_id)
);

create trigger judging_criteria_lock before update or delete on public.judging_criteria
  for each row execute function private.criteria_lock();

alter table public.judging_criteria enable row level security;
alter table public.judges enable row level security;
alter table public.judge_scores enable row level security;
alter table public.judge_skips enable row level security;
alter table public.judge_submissions enable row level security;

-- Criteria: the team, and judges of the round, can read them.
grant select, insert, update, delete on public.judging_criteria to authenticated;
create policy criteria_select on public.judging_criteria for select to authenticated
  using (private.is_member(tenant_id) or exists (select 1 from public.judges j where j.round_id = judging_criteria.round_id and j.user_id = (select auth.uid())));
create policy criteria_insert on public.judging_criteria for insert to authenticated with check (private.can_manage_judges(tenant_id));
create policy criteria_update on public.judging_criteria for update to authenticated using (private.can_manage_judges(tenant_id)) with check (private.can_manage_judges(tenant_id));
create policy criteria_delete on public.judging_criteria for delete to authenticated using (private.can_manage_judges(tenant_id));

-- Judges: the team sees and manages them; a judge sees their own rows.
grant select, insert, delete on public.judges to authenticated;
grant update (name, email, category_ids) on public.judges to authenticated;
create policy judges_select on public.judges for select to authenticated using (private.is_member(tenant_id) or user_id = (select auth.uid()));
create policy judges_insert on public.judges for insert to authenticated with check (private.can_manage_judges(tenant_id));
create policy judges_update on public.judges for update to authenticated using (private.can_manage_judges(tenant_id)) with check (private.can_manage_judges(tenant_id));
create policy judges_delete on public.judges for delete to authenticated
  using (private.can_manage_judges(tenant_id) and not exists (select 1 from public.judge_scores s where s.judge_id = judges.id));

-- Scores: only through functions. A judge reads their own; nobody else reads raw scores.
revoke all on public.judge_scores, public.judge_skips, public.judge_submissions from anon, authenticated;
grant select on public.judge_scores, public.judge_skips, public.judge_submissions to authenticated;
create policy scores_select_own on public.judge_scores for select to authenticated
  using (exists (select 1 from public.judges j where j.id = judge_id and j.user_id = (select auth.uid())));
create policy skips_select_own on public.judge_skips for select to authenticated
  using (exists (select 1 from public.judges j where j.id = judge_id and j.user_id = (select auth.uid())));
create policy submissions_select on public.judge_submissions for select to authenticated
  using (exists (select 1 from public.judges j where j.id = judge_id and (j.user_id = (select auth.uid()) or private.is_member(j.tenant_id))));

-- ---------------------------------------------------------------------------
-- Judge portal (O9b)
-- ---------------------------------------------------------------------------
-- First sign-in: link every invite for this email to the signed-in person.
create or replace function public.claim_judge_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_n integer;
begin
  select lower(u.email) into v_email from auth.users u where u.id = (select auth.uid());
  if v_email is null then
    return 0;
  end if;
  update public.judges set user_id = (select auth.uid()) where lower(email) = v_email and user_id is null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- The judge's home: each assigned category with progress.
create or replace function public.judge_home()
returns table (
  judge_id uuid, judge_name text, event_id uuid, event_name text, event_slug text, round_id uuid, round_name text,
  round_opens_at timestamptz, round_closes_at timestamptz, category_id uuid, category_name text,
  entries bigint, scored bigint, submitted_at timestamptz, country text
)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.name, e.id, e.name, e.slug, r.id, r.name, r.opens_at, r.closes_at, c.id, c.name,
    (select count(*) from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
      where ce.category_id = c.id and k.deleted_at is null),
    (select count(*) from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
      where ce.category_id = c.id and k.deleted_at is null
        and (exists (select 1 from public.judge_skips s where s.judge_id = j.id and s.category_id = c.id and s.contestant_id = k.id)
             or (select count(*) from public.judge_scores s where s.judge_id = j.id and s.category_id = c.id and s.contestant_id = k.id)
                = (select count(*) from public.judging_criteria x where x.round_id = r.id))),
    (select sub.submitted_at from public.judge_submissions sub where sub.judge_id = j.id and sub.category_id = c.id),
    t.country::text
  from public.judges j
  join public.events e on e.id = j.event_id
  join public.tenants t on t.id = j.tenant_id
  join public.rounds r on r.id = j.round_id
  join public.categories c on c.id = any (j.category_ids) and c.deleted_at is null
  where j.user_id = (select auth.uid()) and e.status <> 'draft'
  order by e.name, c.position, c.name;
$$;

-- A judge's own access to one category, or an error.
create or replace function private.judge_category(p_judge uuid, p_category uuid, p_write boolean)
returns public.judges
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.judges;
  r public.rounds;
  e public.events;
begin
  select * into j from public.judges where id = p_judge and user_id = (select auth.uid());
  if not found or not (p_category = any (j.category_ids)) then
    raise exception 'Not one of your categories' using errcode = 'insufficient_privilege';
  end if;
  if p_write then
    select * into r from public.rounds where id = j.round_id;
    select * into e from public.events where id = j.event_id;
    -- Judges may score after public voting closes (the final night); the judges round's own closing
    -- time, or the release, ends scoring.
    if e.status = 'draft' then
      raise exception 'The event is not published yet' using errcode = 'check_violation';
    end if;
    if r.scores_released_at is not null then
      raise exception 'Scores have been released' using errcode = 'check_violation';
    end if;
    if r.opens_at is not null and r.opens_at > now() then
      raise exception 'Scoring has not opened yet' using errcode = 'check_violation';
    end if;
    if r.closes_at is not null and r.closes_at <= now() then
      raise exception 'Scoring is closed' using errcode = 'check_violation';
    end if;
    if exists (select 1 from public.judge_submissions s where s.judge_id = j.id and s.category_id = p_category) then
      raise exception 'You submitted this category. Scores cannot change now.' using errcode = 'check_violation';
    end if;
  end if;
  return j;
end;
$$;

create or replace function public.save_judge_score(p_judge uuid, p_category uuid, p_contestant uuid, p_criterion uuid, p_score smallint)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.judges;
begin
  j := private.judge_category(p_judge, p_category, true);
  if not exists (select 1 from public.judging_criteria x where x.id = p_criterion and x.round_id = j.round_id) then
    raise exception 'Criterion not found' using errcode = 'no_data_found';
  end if;
  if not exists (select 1 from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
                 where ce.category_id = p_category and ce.contestant_id = p_contestant and k.deleted_at is null) then
    raise exception 'Contestant not found' using errcode = 'no_data_found';
  end if;
  if p_score is null then
    delete from public.judge_scores where judge_id = j.id and category_id = p_category and contestant_id = p_contestant and criterion_id = p_criterion;
  else
    if p_score < 0 or p_score > 10 then
      raise exception 'Score 0 to 10' using errcode = 'check_violation';
    end if;
    insert into public.judge_scores (judge_id, category_id, contestant_id, criterion_id, score)
      values (j.id, p_category, p_contestant, p_criterion, p_score)
      on conflict (judge_id, category_id, contestant_id, criterion_id) do update set score = excluded.score, updated_at = now();
  end if;
  delete from public.judge_skips where judge_id = j.id and category_id = p_category and contestant_id = p_contestant;
  return now();
end;
$$;

create or replace function public.set_judge_skip(p_judge uuid, p_category uuid, p_contestant uuid, p_skip boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.judges;
begin
  j := private.judge_category(p_judge, p_category, true);
  if not exists (select 1 from public.category_entries ce where ce.category_id = p_category and ce.contestant_id = p_contestant) then
    raise exception 'Contestant not found' using errcode = 'no_data_found';
  end if;
  if p_skip then
    delete from public.judge_scores where judge_id = j.id and category_id = p_category and contestant_id = p_contestant;
    insert into public.judge_skips (judge_id, category_id, contestant_id) values (j.id, p_category, p_contestant) on conflict do nothing;
  else
    delete from public.judge_skips where judge_id = j.id and category_id = p_category and contestant_id = p_contestant;
  end if;
end;
$$;

-- One category for the judge: entries with this judge's own scores, the criteria, and the lock state.
create or replace function public.judge_entries(p_judge uuid, p_category uuid)
returns table (contestant_id uuid, name text, code text, subtitle text, photo_path text, skipped boolean, scores jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  j public.judges;
begin
  j := private.judge_category(p_judge, p_category, false);
  return query
  select k.id, k.name, k.code, k.subtitle, k.photo_path,
    exists (select 1 from public.judge_skips s where s.judge_id = j.id and s.category_id = p_category and s.contestant_id = k.id),
    coalesce((select jsonb_object_agg(s.criterion_id, s.score) from public.judge_scores s
              where s.judge_id = j.id and s.category_id = p_category and s.contestant_id = k.id), '{}'::jsonb)
  from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
  where ce.category_id = p_category and k.deleted_at is null
  order by k.code, k.name;
end;
$$;

-- Check and submit: every entry scored on every criterion, or marked "did not perform". Locks the category.
create or replace function public.submit_judge_category(p_judge uuid, p_category uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  j public.judges;
  v_missing integer;
  v_scored integer;
begin
  j := private.judge_category(p_judge, p_category, true);
  select count(*) into v_missing
  from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
  where ce.category_id = p_category and k.deleted_at is null
    and not exists (select 1 from public.judge_skips s where s.judge_id = j.id and s.category_id = p_category and s.contestant_id = k.id)
    and (select count(*) from public.judge_scores s where s.judge_id = j.id and s.category_id = p_category and s.contestant_id = k.id)
        < (select count(*) from public.judging_criteria x where x.round_id = j.round_id);
  if v_missing > 0 then
    raise exception '% % no score yet', v_missing, case when v_missing = 1 then 'entry has' else 'entries have' end using errcode = 'check_violation';
  end if;
  select count(distinct contestant_id) into v_scored from public.judge_scores where judge_id = j.id and category_id = p_category;
  insert into public.judge_submissions (judge_id, category_id) values (j.id, p_category);
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
    values (j.tenant_id, (select auth.uid()), 'judge.submitted', 'event', j.event_id::text,
      jsonb_build_object('event_id', j.event_id, 'judge', j.name, 'category_id', p_category, 'scored', v_scored));
  return v_scored;
end;
$$;

-- ---------------------------------------------------------------------------
-- Organiser (O9)
-- ---------------------------------------------------------------------------
-- Progress per judge: never the scores themselves.
create or replace function public.judging_progress(p_round uuid)
returns table (judge_id uuid, name text, email text, signed_in boolean, category_ids uuid[], entries bigint, scored bigint, submitted bigint, assigned bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select j.id, j.name, j.email, j.user_id is not null, j.category_ids,
    (select count(*) from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
      where ce.category_id = any (j.category_ids) and k.deleted_at is null),
    (select count(*) from public.category_entries ce join public.contestants k on k.id = ce.contestant_id
      where ce.category_id = any (j.category_ids) and k.deleted_at is null
        and (exists (select 1 from public.judge_skips s where s.judge_id = j.id and s.category_id = ce.category_id and s.contestant_id = k.id)
             or (select count(*) from public.judge_scores s where s.judge_id = j.id and s.category_id = ce.category_id and s.contestant_id = k.id)
                >= greatest(1, (select count(*) from public.judging_criteria x where x.round_id = j.round_id)))),
    (select count(*) from public.judge_submissions s where s.judge_id = j.id and s.category_id = any (j.category_ids)),
    cardinality(j.category_ids)::bigint
  from public.judges j join public.rounds r on r.id = j.round_id
  where j.round_id = p_round and private.is_member(r.tenant_id)
  order by j.name;
$$;

-- Release: every judge has submitted every category, or the organiser gives a reason. Logged.
create or replace function public.release_judge_scores(p_round uuid, p_reason text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.rounds;
  v_open integer;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into r from public.rounds where id = p_round for update;
  if not found or not private.has_role(r.tenant_id, array['owner', 'admin']::public.member_role[]) then
    raise exception 'Only owners and admins can release scores' using errcode = 'insufficient_privilege';
  end if;
  if r.mode <> 'judges' then
    raise exception 'Not a judges round' using errcode = 'check_violation';
  end if;
  if r.scores_released_at is not null then
    return 'already';
  end if;
  if (select coalesce(sum(weight_pct), 0) from public.judging_criteria where round_id = r.id) <> 100 then
    raise exception 'Criteria weights must add up to 100%%' using errcode = 'check_violation';
  end if;
  select count(*) into v_open
  from public.judges j cross join lateral unnest(j.category_ids) c(id)
  where j.round_id = r.id and not exists (select 1 from public.judge_submissions s where s.judge_id = j.id and s.category_id = c.id);
  if v_open > 0 and (v_reason is null or char_length(v_reason) < 3) then
    raise exception 'Not every judge has submitted. Enter a reason to release anyway.' using errcode = 'check_violation';
  end if;
  update public.rounds set scores_released_at = now() where id = r.id;
  insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, reason, data)
    values (r.tenant_id, (select auth.uid()), 'round.scores_released', 'event', r.event_id::text, v_reason,
      jsonb_build_object('event_id', r.event_id, 'round', r.name, 'not_submitted', v_open));
  return 'released';
end;
$$;

-- Judges' result per entry after release: each judge's weighted score (0–10), averaged over the judges
-- who scored it. Submitted scores only.
create or replace function public.judge_results(p_round uuid)
returns table (category_id uuid, contestant_id uuid, score numeric, judges bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select x.* from public.rounds x join public.events e on e.id = x.event_id
    where x.id = p_round and x.scores_released_at is not null
      and (private.is_member(x.tenant_id) or e.status = 'closed')
  ), per_judge as (
    select s.category_id, s.contestant_id, s.judge_id, sum(s.score * c.weight_pct) / 100.0 as weighted
    from public.judge_scores s
    join public.judges j on j.id = s.judge_id
    join r on r.id = j.round_id
    join public.judging_criteria c on c.id = s.criterion_id
    join public.judge_submissions sub on sub.judge_id = s.judge_id and sub.category_id = s.category_id
    group by s.category_id, s.contestant_id, s.judge_id
  )
  select category_id, contestant_id, round(avg(weighted), 2), count(*) from per_judge group by category_id, contestant_id;
$$;

revoke execute on function public.claim_judge_invites() from public, anon;
revoke execute on function public.judge_home() from public, anon;
revoke execute on function public.judge_entries(uuid, uuid) from public, anon;
revoke execute on function public.save_judge_score(uuid, uuid, uuid, uuid, smallint) from public, anon;
revoke execute on function public.set_judge_skip(uuid, uuid, uuid, boolean) from public, anon;
revoke execute on function public.submit_judge_category(uuid, uuid) from public, anon;
revoke execute on function public.judging_progress(uuid) from public, anon;
revoke execute on function public.release_judge_scores(uuid, text) from public, anon;
revoke execute on function public.judge_results(uuid) from public;
revoke execute on function private.judge_category(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_judge_invites() to authenticated;
grant execute on function public.judge_home() to authenticated;
grant execute on function public.judge_entries(uuid, uuid) to authenticated;
grant execute on function public.save_judge_score(uuid, uuid, uuid, uuid, smallint) to authenticated;
grant execute on function public.set_judge_skip(uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.submit_judge_category(uuid, uuid) to authenticated;
grant execute on function public.judging_progress(uuid) to authenticated;
grant execute on function public.release_judge_scores(uuid, text) to authenticated;
grant execute on function public.judge_results(uuid) to anon, authenticated;


-- Publishing: a judges round needs criteria adding to 100%.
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
  if exists (select 1 from public.rounds r where r.event_id = e.id and r.mode = 'judges'
             and (select coalesce(sum(x.weight_pct), 0) from public.judging_criteria x where x.round_id = r.id) <> 100) then
    v_out := array_append(v_out, 'criteria');
  end if;
  return v_out;
end;
$$;

