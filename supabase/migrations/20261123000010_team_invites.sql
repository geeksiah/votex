-- Team and roles (O18): invites, role changes and removals, all written to the activity log.
--
-- There is no invite email yet. An owner or admin adds an email and a role; the team page tells them to
-- ask that person to sign in at votex.eventpeepo.com/sign-in with that email. On their first sign-in,
-- accept_my_invites() matches the signed-in email and adds them to the team with the invited role.
--
-- Role changes and removals use the existing tenant_members rules (owners manage everyone, admins manage
-- everyone but owners; an organiser always keeps one owner). Triggers write the activity log in the same
-- transaction, so every change is logged however it is made.

create table public.tenant_invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Stored trimmed and lower case (set by the trigger below), so matching ignores case.
  email text not null check (
    email = lower(email) and char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  role public.member_role not null,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  check (accepted_at is null or revoked_at is null)
);
create index tenant_invites_tenant_idx on public.tenant_invites (tenant_id, created_at desc);
-- One pending invite per email per organiser.
create unique index tenant_invites_pending_idx on public.tenant_invites (tenant_id, email)
  where accepted_at is null and revoked_at is null;
-- accept_my_invites() looks invites up by email.
create index tenant_invites_email_idx on public.tenant_invites (email)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- New invites: tidy the email, record who invited, refuse people already on the team.
-- Revokes: stamp the time and who did it (people cannot pick the time themselves).
create or replace function private.tenant_invites_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.email := lower(trim(new.email));
    new.invited_by := coalesce((select auth.uid()), new.invited_by);
    new.created_at := now();
    new.accepted_at := null;
    new.accepted_by := null;
    new.revoked_at := null;
    new.revoked_by := null;
    if exists (
      select 1 from public.tenant_members m
      join auth.users u on u.id = m.user_id
      where m.tenant_id = new.tenant_id and lower(u.email) = new.email
    ) then
      raise exception 'Already on your team' using errcode = 'unique_violation';
    end if;
  elsif tg_op = 'UPDATE' and old.revoked_at is null and new.revoked_at is not null then
    new.revoked_at := now();
    new.revoked_by := (select auth.uid());
  end if;
  return new;
end;
$$;

create trigger tenant_invites_before before insert or update on public.tenant_invites
  for each row execute function private.tenant_invites_before();

create or replace function private.tenant_invites_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (new.tenant_id, (select auth.uid()), 'team.invited', 'invite', new.id::text,
              jsonb_build_object('email', new.email, 'role', new.role));
  elsif old.revoked_at is null and new.revoked_at is not null then
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (new.tenant_id, (select auth.uid()), 'team.invite_revoked', 'invite', new.id::text,
              jsonb_build_object('email', new.email, 'role', new.role));
  end if;
  return null;
end;
$$;

create trigger tenant_invites_log after insert or update on public.tenant_invites
  for each row execute function private.tenant_invites_log();

-- Role changes and removals. Skipped while the whole organiser is being deleted.
create or replace function private.tenant_members_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if not exists (select 1 from public.tenants where id = old.tenant_id) then
    return null;
  end if;
  select u.email into v_email from auth.users u where u.id = old.user_id;
  if tg_op = 'UPDATE' then
    if new.role is distinct from old.role then
      insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
        values (new.tenant_id, (select auth.uid()), 'team.role_changed', 'member', new.user_id::text,
                jsonb_build_object('email', v_email, 'from', old.role, 'to', new.role));
    end if;
  else
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (old.tenant_id, (select auth.uid()), 'team.removed', 'member', old.user_id::text,
              jsonb_build_object('email', v_email, 'role', old.role));
  end if;
  return null;
end;
$$;

create trigger tenant_members_log after update or delete on public.tenant_members
  for each row execute function private.tenant_members_log();

-- ---------------------------------------------------------------------------
-- Accepting invites
-- ---------------------------------------------------------------------------

-- Called on sign-in. Joins every organiser that invited the signed-in email; returns how many.
-- Only the caller's own email (from auth.users, verified by the email-code sign-in) is ever matched.
create or replace function public.accept_my_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_email text;
  v_count integer := 0;
  i public.tenant_invites;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  select lower(trim(u.email)) into v_email from auth.users u where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is null or v_email = '' then
    return 0;
  end if;
  for i in
    select * from public.tenant_invites
    where email = v_email and accepted_at is null and revoked_at is null
    order by created_at
    for update
  loop
    insert into public.tenant_members (tenant_id, user_id, role)
      values (i.tenant_id, v_user, i.role)
      on conflict (tenant_id, user_id) do nothing;
    update public.tenant_invites set accepted_at = now(), accepted_by = v_user where id = i.id;
    insert into public.audit_log (tenant_id, actor_id, action, target_type, target_id, data)
      values (i.tenant_id, v_user, 'team.joined', 'member', v_user::text,
              jsonb_build_object('email', v_email, 'role', i.role, 'invite', i.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.accept_my_invites() from public, anon;
grant execute on function public.accept_my_invites() to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.tenant_invites enable row level security;

revoke all on public.tenant_invites from anon, authenticated;
grant select on public.tenant_invites to authenticated;
grant insert (tenant_id, email, role) on public.tenant_invites to authenticated;
grant update (revoked_at) on public.tenant_invites to authenticated;

-- The whole team sees who has been invited.
create policy invites_select on public.tenant_invites for select to authenticated
  using (private.is_member(tenant_id));

-- Owners invite anyone; admins invite anyone but owners.
create policy invites_insert on public.tenant_invites for insert to authenticated
  with check (
    private.has_role(tenant_id, array['owner']::public.member_role[])
    or (role <> 'owner' and private.has_role(tenant_id, array['admin']::public.member_role[]))
  );

-- Revoking: only pending invites, and only to revoked (never back).
create policy invites_revoke on public.tenant_invites for update to authenticated
  using (
    accepted_at is null and revoked_at is null and (
      private.has_role(tenant_id, array['owner']::public.member_role[])
      or (role <> 'owner' and private.has_role(tenant_id, array['admin']::public.member_role[]))
    )
  )
  with check (revoked_at is not null);
