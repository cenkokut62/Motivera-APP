-- Panel members and roles (PR 1.3b): user directory, invitations, member removal, realtime,
-- plus two fixes to 1.3a (panel_access as invoker, password reset clears the login lock).

------------------------------------------------------------------------------
-- 1.3a fixes
------------------------------------------------------------------------------

-- Advisor 0029: no SECURITY DEFINER needed; tenants RLS already limits rows to the caller's tenants.
create or replace function public.panel_access(p_slug text)
returns table (tenant_id uuid, tenant_name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.name
  from public.tenants t
  where t.slug = p_slug and private.has_permission(t.id, 'panel.access')
$$;

-- A password change (reset e-mail, settings) lifts the login lock: the lock message says so.
create function private.clear_login_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.login_failures where email_hash = private.login_email_hash(new.email);
  return null;
end
$$;

revoke all on function private.clear_login_lock() from public, anon, authenticated;

create trigger clear_login_lock_on_password_change
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password and new.email is not null)
  execute function private.clear_login_lock();

------------------------------------------------------------------------------
-- User profiles: the name and e-mail colleagues see. Copied from auth.users by trigger,
-- because auth.users is not readable from the client.
------------------------------------------------------------------------------
create table public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  -- False until an invited user sets a password (doc §5: pending invitation).
  activated boolean not null default false
);

-- The BFF finds an invitee by address (auth stores e-mails lower-case).
create index user_profiles_email_idx on public.user_profiles (email);

create function private.sync_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_profiles (user_id, email, full_name, activated)
  values (
    new.id,
    new.email,
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    new.email_confirmed_at is not null and new.encrypted_password is not null and new.encrypted_password <> ''
  )
  on conflict (user_id) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    activated = excluded.activated;
  return null;
end
$$;

revoke all on function private.sync_user_profile() from public, anon, authenticated;

create trigger sync_user_profile
  after insert or update of email, raw_user_meta_data, email_confirmed_at, encrypted_password
  on auth.users
  for each row execute function private.sync_user_profile();

insert into public.user_profiles (user_id, email, full_name, activated)
select u.id, u.email, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
  u.email_confirmed_at is not null and coalesce(u.encrypted_password, '') <> ''
from auth.users u
on conflict (user_id) do nothing;

-- Whether the caller may see this user: themselves, or a member of a tenant where the caller has members.view.
create function private.can_view_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id = (select auth.uid())
    or exists (
      select 1 from public.tenant_members tm
      where tm.user_id = p_user_id and private.has_permission(tm.tenant_id, 'members.view')
    )
$$;

revoke all on function private.can_view_user(uuid) from public;
grant execute on function private.can_view_user(uuid) to authenticated;

alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from anon, authenticated;
grant select on public.user_profiles to authenticated;
grant all on public.user_profiles to service_role;

create policy "read own or managed profiles"
  on public.user_profiles for select to authenticated
  using (private.can_view_user(user_id) or (select private.is_hq()));

------------------------------------------------------------------------------
-- Removing a member: members.remove, never the owner (trigger), never someone holding a role
-- the remover could not grant (doc §5: no one manages a wider role than their own).
------------------------------------------------------------------------------
create function private.can_manage_member(p_tenant_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.role_assignments ra
    where ra.tenant_id = p_tenant_id and ra.user_id = p_user_id
      and not private.can_grant_role(p_tenant_id, ra.role_id)
  )
$$;

revoke all on function private.can_manage_member(uuid, uuid) from public;
grant execute on function private.can_manage_member(uuid, uuid) to authenticated;

grant delete on public.tenant_members to authenticated;

create policy "remove members with members.remove"
  on public.tenant_members for delete to authenticated
  using (private.has_permission(tenant_id, 'members.remove')
    and user_id <> (select auth.uid())
    and private.can_manage_member(tenant_id, user_id));

------------------------------------------------------------------------------
-- Caller's permission keys in a tenant (UI hides what the user cannot do; RLS still decides).
------------------------------------------------------------------------------
create function public.my_permissions(p_tenant_id uuid)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select p.key from public.permissions p where private.has_permission(p_tenant_id, p.key)
$$;

revoke all on function public.my_permissions(uuid) from public, anon;
grant execute on function public.my_permissions(uuid) to authenticated;

------------------------------------------------------------------------------
-- Invitations (BFF, service_role): the BFF checks the inviter with the inviter's own session
-- (invite_check, below), then adds the member and the roles here in one transaction.
------------------------------------------------------------------------------

-- Tenant id when the caller may invite into this tenant with these roles; otherwise null.
create function public.invite_check(p_slug text, p_role_ids uuid[])
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id
  from public.tenants t
  where t.slug = p_slug
    and private.has_permission(t.id, 'members.invite')
    and coalesce(array_length(p_role_ids, 1), 0) = (
      select count(*) from public.roles r
      where r.tenant_id = t.id and r.id = any (p_role_ids) and private.can_grant_role(t.id, r.id)
    )
$$;

revoke all on function public.invite_check(text, uuid[]) from public, anon;
grant execute on function public.invite_check(text, uuid[]) to authenticated;

-- Returns false when the user is already a member.
create function public.add_invited_member(
  p_tenant_id uuid, p_user_id uuid, p_role_ids uuid[], p_actor uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tenant_members (tenant_id, user_id) values (p_tenant_id, p_user_id)
  on conflict do nothing;
  if not found then
    return false;
  end if;
  insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
  select p_tenant_id, p_user_id, r.id, p_actor
  from public.roles r where r.tenant_id = p_tenant_id and r.id = any (p_role_ids);
  return true;
end
$$;

revoke all on function public.add_invited_member(uuid, uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.add_invited_member(uuid, uuid, uuid[], uuid) to service_role;

------------------------------------------------------------------------------
-- Realtime (doc §2, §5): open panels refresh when members, roles or grants change.
-- A private broadcast topic per tenant, not postgres_changes: Realtime does not apply RLS to
-- DELETE events, which would leak other tenants' keys. The message carries only the table name.
------------------------------------------------------------------------------
create function private.notify_access_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('table', tg_table_name),
    'changed',
    'tenant:' || coalesce(new.tenant_id, old.tenant_id) || ':access',
    true
  );
  return null;
end
$$;

revoke all on function private.notify_access_change() from public, anon, authenticated;

create trigger notify_access_change after insert or update or delete on public.tenant_members
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.roles
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.role_permissions
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.role_assignments
  for each row execute function private.notify_access_change();

-- Members of a tenant may join its topic (tenant:<id>:access); nobody may send from the client.
create function private.can_join_access_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_topic in (select 'tenant:' || t || ':access' from private.user_tenant_ids() t)
$$;

revoke all on function private.can_join_access_topic(text) from public;
grant execute on function private.can_join_access_topic(text) to authenticated;

create policy "members receive their tenant's access changes"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and private.can_join_access_topic((select realtime.topic()))
  );

------------------------------------------------------------------------------
-- /davet catches invitation links whose redirect fell back to the site URL.
-- Mirrors RESERVED_TENANT_SLUGS in packages/shared (sync.test.ts).
------------------------------------------------------------------------------
alter table public.tenants drop constraint tenants_slug_not_reserved;
alter table public.tenants add constraint tenants_slug_not_reserved check (
  slug <> all (array[
-- sync:reserved-slugs:start
    'hq', 'admin', 'api', 'login', 'app', 'm', 'www', 'destek', 'giris', 'kayit', 'sifre',
    'dogrula', 'sifre-yenile', 'sifremi-unuttum', 'davet'
-- sync:reserved-slugs:end
  ]::text[])
);
