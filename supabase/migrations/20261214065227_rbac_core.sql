-- RBAC core (decision doc §5, step 1a): permission catalog, tenant roles, role assignments,
-- tenant owner and status, HQ staff, role templates, audit log.
-- Scope: only "tenant" (whole company) scope is active; organization/department/team scopes come in 1b.
-- Every check goes through private.has_permission(); permissions are read from the DB on each
-- request (never from the JWT), so changes reach open sessions at once.

------------------------------------------------------------------------------
-- Tenants: owner, status, reserved slugs
------------------------------------------------------------------------------

create type public.tenant_status as enum ('trial', 'active', 'locked', 'anonymization_ready', 'anonymized');

alter table public.tenants
  add column owner_user_id uuid not null references auth.users (id) on delete restrict,
  add column status public.tenant_status not null default 'trial',
  add column trial_ends_at timestamptz;

create index tenants_owner_user_id_idx on public.tenants (owner_user_id);

-- Mirrors RESERVED_TENANT_SLUGS in packages/shared (sync.test.ts).
alter table public.tenants add constraint tenants_slug_not_reserved check (
  slug <> all (array[
-- sync:reserved-slugs:start
    'hq', 'admin', 'api', 'login', 'app', 'm', 'www', 'destek', 'giris', 'kayit', 'sifre'
-- sync:reserved-slugs:end
  ]::text[])
);

------------------------------------------------------------------------------
-- Permission catalog (global, read-only for clients)
------------------------------------------------------------------------------

create table public.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_.]+$'),
  module text not null
);

-- Mirrors PERMISSIONS in packages/shared (sync.test.ts).
-- sync:permissions:start
insert into public.permissions (key, module) values
  ('panel.access', 'panel'),
  ('roles.view', 'roles'),
  ('roles.create', 'roles'),
  ('roles.edit', 'roles'),
  ('roles.delete', 'roles'),
  ('members.view', 'members'),
  ('members.invite', 'members'),
  ('members.edit', 'members'),
  ('members.remove', 'members'),
  ('settings.edit', 'settings'),
  ('audit.view', 'audit');
-- sync:permissions:end

------------------------------------------------------------------------------
-- Tenant roles
------------------------------------------------------------------------------

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  description text check (length(description) <= 500),
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);

create table public.role_permissions (
  role_id uuid not null,
  tenant_id uuid not null,
  permission_key text not null references public.permissions (key) on delete cascade,
  primary key (role_id, permission_key),
  foreign key (role_id, tenant_id) references public.roles (id, tenant_id) on delete cascade
);

create index role_permissions_tenant_id_idx on public.role_permissions (tenant_id);
create index role_permissions_permission_key_idx on public.role_permissions (permission_key);

create type public.role_scope as enum ('tenant', 'organization', 'location', 'department', 'team', 'own_team');

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  user_id uuid not null,
  role_id uuid not null,
  -- Step 1a: whole-company scope only; 1b relaxes this check and adds scope_id targets.
  scope_type public.role_scope not null default 'tenant' check (scope_type = 'tenant'),
  scope_id uuid check (scope_id is null),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (role_id, tenant_id) references public.roles (id, tenant_id) on delete cascade,
  foreign key (tenant_id, user_id) references public.tenant_members (tenant_id, user_id) on delete cascade,
  unique nulls not distinct (user_id, role_id, scope_type, scope_id)
);

create index role_assignments_tenant_user_idx on public.role_assignments (tenant_id, user_id);
create index role_assignments_role_id_idx on public.role_assignments (role_id);
create index role_assignments_created_by_idx on public.role_assignments (created_by);

------------------------------------------------------------------------------
-- HQ staff and global role templates
------------------------------------------------------------------------------

create table public.hq_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.role_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 1 and 100),
  description text,
  permission_keys text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- Editable starter roles copied into every new tenant (doc §5). Tenants may change or delete them.
insert into public.role_templates (name, description, permission_keys) values
  ('İK', 'Yetkilileri ve rolleri yönetir.',
    array['panel.access', 'roles.view', 'roles.create', 'roles.edit', 'roles.delete',
          'members.view', 'members.invite', 'members.edit', 'members.remove']),
  ('Finans', 'Finans süreçlerine panelden erişir.', array['panel.access']),
  ('Yönetici', 'Ekibinin süreçlerine panelden erişir.', array['panel.access', 'members.view']),
  ('Çalışan', 'Yalnızca mobil uygulamayı kullanır; panele giremez.', array[]::text[]);

------------------------------------------------------------------------------
-- Audit log
------------------------------------------------------------------------------

create table public.audit_log (
  id bigint generated always as identity primary key,
  tenant_id uuid references public.tenants (id) on delete set null,
  actor_user_id uuid,
  action text not null check (action in ('insert', 'update', 'delete')),
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_tenant_created_idx on public.audit_log (tenant_id, created_at desc);

------------------------------------------------------------------------------
-- Access functions
------------------------------------------------------------------------------

-- HQ access requires a second factor (aal2): doc §16, HQ 2FA is mandatory.
create function private.is_hq()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false)
    and exists (select 1 from public.hq_staff h where h.user_id = (select auth.uid()))
$$;

-- The single permission check. Owner holds every permission while the tenant is in trial/active;
-- a locked tenant leaves only the owner with panel access (billing and export screens come later).
create function private.has_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and (
        (t.owner_user_id = (select auth.uid())
          and (t.status in ('trial', 'active') or (t.status = 'locked' and p_key = 'panel.access')))
        or (t.status in ('trial', 'active') and exists (
          select 1
          from public.role_assignments ra
          join public.role_permissions rp on rp.role_id = ra.role_id
          where ra.tenant_id = p_tenant_id
            and ra.user_id = (select auth.uid())
            and rp.permission_key = p_key))
      )
  )
$$;

-- A user can grant or revoke a role only if they hold every permission in it (doc §5).
create function private.can_grant_role(p_tenant_id uuid, p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = p_role_id
      and rp.tenant_id = p_tenant_id
      and not private.has_permission(p_tenant_id, rp.permission_key)
  )
$$;

-- Roles the current user holds (lets every member see their own roles without roles.view).
create function private.user_role_ids(p_tenant_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ra.role_id
  from public.role_assignments ra
  where ra.tenant_id = p_tenant_id
    and ra.user_id = (select auth.uid())
$$;

revoke all on function private.is_hq(), private.has_permission(uuid, text),
  private.can_grant_role(uuid, uuid), private.user_role_ids(uuid) from public;
grant execute on function private.is_hq(), private.has_permission(uuid, text),
  private.can_grant_role(uuid, uuid), private.user_role_ids(uuid) to authenticated, service_role;

------------------------------------------------------------------------------
-- Integrity triggers
------------------------------------------------------------------------------

-- The owner membership cannot be removed (doc §5: one undeletable Firma Sahibi).
create function private.protect_owner_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.tenants t
    where t.id = old.tenant_id and t.owner_user_id = old.user_id
  ) then
    raise exception 'Firma sahibinin üyeliği kaldırılamaz' using errcode = 'P0001';
  end if;
  return old;
end
$$;

create trigger tenant_members_protect_owner
  before delete on public.tenant_members
  for each row execute function private.protect_owner_membership();

-- Copies the role templates into a tenant. Called by create_tenant_with_owner.
create function private.seed_tenant_roles(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tpl record;
  new_role_id uuid;
begin
  for tpl in select * from public.role_templates order by created_at, name loop
    insert into public.roles (tenant_id, name, description)
    values (p_tenant_id, tpl.name, tpl.description)
    returning id into new_role_id;

    insert into public.role_permissions (role_id, tenant_id, permission_key)
    select new_role_id, p_tenant_id, k from unnest(tpl.permission_keys) as k;
  end loop;
end
$$;

-- Signup entry point (BFF, service_role only): tenant + owner membership + starter roles in one transaction.
create function public.create_tenant_with_owner(p_name text, p_slug text, p_owner_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_tenant_id uuid;
begin
  insert into public.tenants (name, slug, owner_user_id, trial_ends_at)
  values (p_name, p_slug, p_owner_user_id, now() + interval '14 days')
  returning id into new_tenant_id;

  insert into public.tenant_members (tenant_id, user_id) values (new_tenant_id, p_owner_user_id);
  perform private.seed_tenant_roles(new_tenant_id);
  return new_tenant_id;
end
$$;

revoke all on function private.protect_owner_membership(), private.seed_tenant_roles(uuid),
  public.create_tenant_with_owner(text, text, uuid) from public, anon, authenticated;
grant execute on function public.create_tenant_with_owner(text, text, uuid) to service_role;

-- Generic audit trigger: who, what, when, old and new values (doc §2, §5).
create function private.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  row_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  row_any jsonb := coalesce(row_new, row_old);
begin
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, old_data, new_data)
  values (
    -- Skip the tenant link when the tenant itself is being deleted (cascade).
    (select t.id from public.tenants t
      where t.id = coalesce((row_any ->> 'tenant_id')::uuid,
                            case when tg_table_name = 'tenants' then (row_any ->> 'id')::uuid end)),
    (select auth.uid()),
    lower(tg_op),
    tg_table_name,
    coalesce(row_any ->> 'id', row_any ->> 'role_id', row_any ->> 'user_id'),
    row_old,
    row_new
  );
  return null;
end
$$;

revoke all on function private.write_audit_log() from public, anon, authenticated;

create trigger audit_tenants after insert or update or delete on public.tenants
  for each row execute function private.write_audit_log();
create trigger audit_tenant_members after insert or update or delete on public.tenant_members
  for each row execute function private.write_audit_log();
create trigger audit_roles after insert or update or delete on public.roles
  for each row execute function private.write_audit_log();
create trigger audit_role_permissions after insert or update or delete on public.role_permissions
  for each row execute function private.write_audit_log();
create trigger audit_role_assignments after insert or update or delete on public.role_assignments
  for each row execute function private.write_audit_log();
create trigger audit_hq_staff after insert or update or delete on public.hq_staff
  for each row execute function private.write_audit_log();
create trigger audit_role_templates after insert or update or delete on public.role_templates
  for each row execute function private.write_audit_log();

------------------------------------------------------------------------------
-- Grants (this project gives new tables no default privileges) and RLS
------------------------------------------------------------------------------

alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.role_assignments enable row level security;
alter table public.hq_staff enable row level security;
alter table public.role_templates enable row level security;
alter table public.audit_log enable row level security;

grant all on public.permissions, public.roles, public.role_permissions, public.role_assignments,
  public.hq_staff, public.role_templates, public.audit_log to service_role;

grant select on public.permissions to authenticated;
grant select, insert, delete on public.roles to authenticated;
grant update (name, description) on public.roles to authenticated;
grant select, insert, delete on public.role_permissions to authenticated;
grant select, insert, delete on public.role_assignments to authenticated;
grant select on public.hq_staff to authenticated;
grant select, insert, update, delete on public.role_templates to authenticated;
grant select on public.audit_log to authenticated;
grant update (name) on public.tenants to authenticated;

-- permissions: everyone signed in can read the catalog.
create policy "authenticated read permission catalog"
  on public.permissions for select to authenticated using (true);

-- tenants: members already read their own (tenancy migration); HQ reads all; settings.edit renames.
create policy "hq read all tenants"
  on public.tenants for select to authenticated
  using ((select private.is_hq()));
create policy "settings editors update tenant"
  on public.tenants for update to authenticated
  using (private.has_permission(id, 'settings.edit'))
  with check (private.has_permission(id, 'settings.edit'));

-- tenant_members: HQ reads all.
create policy "hq read all memberships"
  on public.tenant_members for select to authenticated
  using ((select private.is_hq()));

-- roles
create policy "read roles with roles.view or own roles"
  on public.roles for select to authenticated
  using (private.has_permission(tenant_id, 'roles.view')
    or id in (select private.user_role_ids(tenant_id)));
create policy "create roles with roles.create"
  on public.roles for insert to authenticated
  with check (private.has_permission(tenant_id, 'roles.create'));
create policy "edit roles with roles.edit"
  on public.roles for update to authenticated
  using (private.has_permission(tenant_id, 'roles.edit'))
  with check (private.has_permission(tenant_id, 'roles.edit'));
-- Deleting a role also removes it from its holders, so it needs the grant rule too.
create policy "delete roles with roles.delete"
  on public.roles for delete to authenticated
  using (private.has_permission(tenant_id, 'roles.delete') and private.can_grant_role(tenant_id, id));

-- role_permissions: only permissions the editor holds can be added or removed.
create policy "read role permissions with roles.view or own roles"
  on public.role_permissions for select to authenticated
  using (private.has_permission(tenant_id, 'roles.view')
    or role_id in (select private.user_role_ids(tenant_id)));
create policy "add held permissions with roles.edit"
  on public.role_permissions for insert to authenticated
  with check (private.has_permission(tenant_id, 'roles.edit')
    and private.has_permission(tenant_id, permission_key));
create policy "remove held permissions with roles.edit"
  on public.role_permissions for delete to authenticated
  using (private.has_permission(tenant_id, 'roles.edit')
    and private.has_permission(tenant_id, permission_key));

-- role_assignments: members.edit plus the grant rule.
create policy "read assignments with members.view or own"
  on public.role_assignments for select to authenticated
  using (user_id = (select auth.uid()) or private.has_permission(tenant_id, 'members.view'));
create policy "assign roles with members.edit"
  on public.role_assignments for insert to authenticated
  with check (private.has_permission(tenant_id, 'members.edit')
    and private.can_grant_role(tenant_id, role_id)
    and created_by = (select auth.uid()));
create policy "revoke roles with members.edit"
  on public.role_assignments for delete to authenticated
  using (private.has_permission(tenant_id, 'members.edit')
    and private.can_grant_role(tenant_id, role_id));

-- hq_staff: a user can see whether they are HQ staff (the HQ app's first check, before MFA).
create policy "read own hq staff row"
  on public.hq_staff for select to authenticated
  using (user_id = (select auth.uid()));

-- role_templates: HQ only.
create policy "hq manage role templates"
  on public.role_templates for all to authenticated
  using ((select private.is_hq()))
  with check ((select private.is_hq()));

-- audit_log: audit.view within the tenant, HQ everything. Nobody writes from the client.
create policy "read audit log with audit.view or hq"
  on public.audit_log for select to authenticated
  using ((select private.is_hq()) or private.has_permission(tenant_id, 'audit.view'));
