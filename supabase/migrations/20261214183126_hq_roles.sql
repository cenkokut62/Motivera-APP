-- HQ roles (PR 1.4, doc §18 "HQ ekibi"): dynamic HQ permissions on top of hq_staff.
-- Every check still requires is_hq(), i.e. an HQ staff row and a 2FA (aal2) session.

------------------------------------------------------------------------------
-- Catalog, roles, grants
------------------------------------------------------------------------------
create table public.hq_permissions (
  key text primary key check (key ~ '^hq\.[a-z_]+\.[a-z_]+$'),
  module text not null
);

-- Mirrors HQ_PERMISSIONS in packages/shared (sync.test.ts).
-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.staff.view', 'staff'),
  ('hq.staff.manage', 'staff'),
  ('hq.roles.manage', 'roles'),
  ('hq.tenants.view', 'tenants'),
  ('hq.email_templates.edit', 'email_templates');
-- sync:hq-permissions:end

create table public.hq_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 100),
  description text check (length(description) <= 500),
  created_at timestamptz not null default now()
);

create table public.hq_role_permissions (
  role_id uuid not null references public.hq_roles (id) on delete cascade,
  permission_key text not null references public.hq_permissions (key) on delete cascade,
  primary key (role_id, permission_key)
);

create table public.hq_role_assignments (
  user_id uuid not null references public.hq_staff (user_id) on delete cascade,
  role_id uuid not null references public.hq_roles (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create index hq_role_permissions_key_idx on public.hq_role_permissions (permission_key);
create index hq_role_assignments_role_idx on public.hq_role_assignments (role_id);
create index hq_role_assignments_created_by_idx on public.hq_role_assignments (created_by);

-- Starter role holding every HQ permission; the first HQ user is assigned to it by hand.
insert into public.hq_roles (name, description)
values ('Yönetici', 'Tüm HQ yetkileri. HQ ekibini ve rollerini yönetir.');
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, p.key from public.hq_roles r cross join public.hq_permissions p where r.name = 'Yönetici';

------------------------------------------------------------------------------
-- Access functions
------------------------------------------------------------------------------
create function private.hq_has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_hq()) and exists (
    select 1
    from public.hq_role_assignments ra
    join public.hq_role_permissions rp on rp.role_id = ra.role_id
    where ra.user_id = (select auth.uid()) and rp.permission_key = p_key
  )
$$;

-- Same grant rule as tenants (doc §5): only roles whose every permission the caller holds.
create function private.hq_can_grant_role(p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.hq_role_permissions rp
    where rp.role_id = p_role_id and not private.hq_has_permission(rp.permission_key)
  )
$$;

-- Removing someone drops their roles too, so the grant rule applies to each of them.
-- Definer: the caller may lack hq.staff.view, and RLS would then hide the roles being checked.
create function private.hq_can_manage_staff(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.hq_role_assignments ra
    where ra.user_id = p_user_id and not private.hq_can_grant_role(ra.role_id)
  )
$$;

revoke all on function private.hq_has_permission(text), private.hq_can_grant_role(uuid),
  private.hq_can_manage_staff(uuid) from public;
grant execute on function private.hq_has_permission(text), private.hq_can_grant_role(uuid),
  private.hq_can_manage_staff(uuid) to authenticated, service_role;

-- The HQ app hides what the caller cannot do; RLS still decides.
create function public.my_hq_permissions()
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select p.key from public.hq_permissions p where private.hq_has_permission(p.key)
$$;

revoke all on function public.my_hq_permissions() from public, anon;
grant execute on function public.my_hq_permissions() to authenticated;

------------------------------------------------------------------------------
-- HQ can never lock itself out: someone must keep staff and role management.
-- Deferred, so a role can be swapped within one transaction.
------------------------------------------------------------------------------
create function private.keep_hq_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
begin
  foreach k in array array['hq.staff.manage', 'hq.roles.manage'] loop
    if not exists (
      select 1
      from public.hq_role_assignments ra
      join public.hq_role_permissions rp on rp.role_id = ra.role_id
      where rp.permission_key = k
    ) then
      raise exception 'HQ ekibinde % yetkisine sahip en az bir kişi kalmalı', k using errcode = 'P0001';
    end if;
  end loop;
  return null;
end
$$;

revoke all on function private.keep_hq_admin() from public, anon, authenticated;

create constraint trigger hq_role_permissions_keep_admin
  after delete on public.hq_role_permissions
  deferrable initially deferred
  for each row execute function private.keep_hq_admin();
create constraint trigger hq_role_assignments_keep_admin
  after delete on public.hq_role_assignments
  deferrable initially deferred
  for each row execute function private.keep_hq_admin();

------------------------------------------------------------------------------
-- Staff invitations (BFF, service_role): the BFF checks the inviter with their own session.
------------------------------------------------------------------------------
create function public.hq_invite_check(p_role_ids uuid[])
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select private.hq_has_permission('hq.staff.manage')
    and coalesce(array_length(p_role_ids, 1), 0) = (
      select count(*) from public.hq_roles r
      where r.id = any (p_role_ids) and private.hq_can_grant_role(r.id)
    )
$$;

revoke all on function public.hq_invite_check(uuid[]) from public, anon;
grant execute on function public.hq_invite_check(uuid[]) to authenticated;

-- False when the user is already HQ staff.
create function public.add_hq_staff(p_user_id uuid, p_role_ids uuid[], p_actor uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.hq_staff (user_id) values (p_user_id) on conflict do nothing;
  if not found then
    return false;
  end if;
  insert into public.hq_role_assignments (user_id, role_id, created_by)
  select p_user_id, r.id, p_actor from public.hq_roles r where r.id = any (p_role_ids);
  return true;
end
$$;

revoke all on function public.add_hq_staff(uuid, uuid[], uuid) from public, anon, authenticated;
grant execute on function public.add_hq_staff(uuid, uuid[], uuid) to service_role;

------------------------------------------------------------------------------
-- Audit
------------------------------------------------------------------------------
create trigger audit_hq_roles after insert or update or delete on public.hq_roles
  for each row execute function private.write_audit_log();
create trigger audit_hq_role_permissions after insert or update or delete on public.hq_role_permissions
  for each row execute function private.write_audit_log();
create trigger audit_hq_role_assignments after insert or update or delete on public.hq_role_assignments
  for each row execute function private.write_audit_log();

------------------------------------------------------------------------------
-- Grants and RLS
------------------------------------------------------------------------------
alter table public.hq_permissions enable row level security;
alter table public.hq_roles enable row level security;
alter table public.hq_role_permissions enable row level security;
alter table public.hq_role_assignments enable row level security;

grant all on public.hq_permissions, public.hq_roles, public.hq_role_permissions,
  public.hq_role_assignments to service_role;
grant select on public.hq_permissions to authenticated;
grant select, insert, delete on public.hq_roles to authenticated;
grant update (name, description) on public.hq_roles to authenticated;
grant select, insert, delete on public.hq_role_permissions to authenticated;
grant select, insert, delete on public.hq_role_assignments to authenticated;
grant delete on public.hq_staff to authenticated;

create policy "hq read permission catalog"
  on public.hq_permissions for select to authenticated
  using ((select private.is_hq()));

create policy "hq read roles"
  on public.hq_roles for select to authenticated
  using ((select private.is_hq()));
create policy "create hq roles with hq.roles.manage"
  on public.hq_roles for insert to authenticated
  with check ((select private.hq_has_permission('hq.roles.manage')));
create policy "edit hq roles with hq.roles.manage"
  on public.hq_roles for update to authenticated
  using ((select private.hq_has_permission('hq.roles.manage')))
  with check ((select private.hq_has_permission('hq.roles.manage')));
create policy "delete hq roles with hq.roles.manage"
  on public.hq_roles for delete to authenticated
  using ((select private.hq_has_permission('hq.roles.manage')) and private.hq_can_grant_role(id));

create policy "hq read role permissions"
  on public.hq_role_permissions for select to authenticated
  using ((select private.is_hq()));
create policy "add held hq permissions with hq.roles.manage"
  on public.hq_role_permissions for insert to authenticated
  with check ((select private.hq_has_permission('hq.roles.manage'))
    and private.hq_has_permission(permission_key));
create policy "remove held hq permissions with hq.roles.manage"
  on public.hq_role_permissions for delete to authenticated
  using ((select private.hq_has_permission('hq.roles.manage'))
    and private.hq_has_permission(permission_key));

create policy "read hq assignments: own or hq.staff.view"
  on public.hq_role_assignments for select to authenticated
  using ((user_id = (select auth.uid()) and (select private.is_hq()))
    or (select private.hq_has_permission('hq.staff.view')));
create policy "assign hq roles with hq.staff.manage"
  on public.hq_role_assignments for insert to authenticated
  with check ((select private.hq_has_permission('hq.staff.manage'))
    and private.hq_can_grant_role(role_id)
    and created_by = (select auth.uid()));
create policy "revoke hq roles with hq.staff.manage"
  on public.hq_role_assignments for delete to authenticated
  using ((select private.hq_has_permission('hq.staff.manage'))
    and private.hq_can_grant_role(role_id));

-- hq_staff: the own-row policy (rbac_core) stays; hq.staff.view lists everyone.
create policy "list hq staff with hq.staff.view"
  on public.hq_staff for select to authenticated
  using ((select private.hq_has_permission('hq.staff.view')));
create policy "remove hq staff with hq.staff.manage"
  on public.hq_staff for delete to authenticated
  using ((select private.hq_has_permission('hq.staff.manage'))
    and user_id <> (select auth.uid())
    and private.hq_can_manage_staff(user_id));
