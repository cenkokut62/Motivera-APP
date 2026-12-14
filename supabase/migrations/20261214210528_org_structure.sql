-- Organization structure (doc §4, decisions 2026-12-15):
-- * Organization → Department → Team, and Location as a separate list of each organization.
-- * A position is one seat, independent of the person: it sits in a department (optionally a team and a
--   location) and reports to another position; the line manager is derived from that chain later.
-- * Every tenant has at least one organization: a default one named after the tenant is created with it.
--   The panel hides the organization layer while there is only one.
-- * Everyone in the tenant reads the structure (personnel card: "Herkes"); org.edit changes it.
-- Employees, dated history and the org chart come with the personnel card.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('org.edit', 'org');
-- sync:permissions:end

update public.role_templates set permission_keys = permission_keys || array['org.edit'] where name = 'İK';

------------------------------------------------------------------------------
-- Tables. (id, tenant_id) and (id, parent) uniques let child rows point only inside their own tenant.
-- Parent links use the default "no action": a department with positions cannot be deleted, while deleting
-- the tenant removes the whole structure in one statement.
------------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  organization_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  foreign key (organization_id, tenant_id) references public.organizations (id, tenant_id),
  unique (organization_id, name),
  unique (id, organization_id)
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  organization_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  foreign key (organization_id, tenant_id) references public.organizations (id, tenant_id),
  unique (organization_id, name),
  unique (id, organization_id)
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  department_id uuid not null references public.departments (id),
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (department_id, name),
  unique (id, department_id)
);

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  organization_id uuid not null,
  department_id uuid not null,
  team_id uuid,
  location_id uuid,
  parent_position_id uuid,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (id, tenant_id),
  foreign key (department_id, organization_id) references public.departments (id, organization_id),
  foreign key (team_id, department_id) references public.teams (id, department_id),
  foreign key (location_id, organization_id) references public.locations (id, organization_id),
  -- The manager may sit in another department or organization, never in another tenant.
  foreign key (parent_position_id, tenant_id) references public.positions (id, tenant_id)
    on delete set null (parent_position_id),
  check (parent_position_id <> id)
);

create index locations_tenant_idx on public.locations (tenant_id);
create index locations_organization_idx on public.locations (organization_id, tenant_id);
create index departments_tenant_idx on public.departments (tenant_id);
create index departments_organization_idx on public.departments (organization_id, tenant_id);
create index teams_tenant_idx on public.teams (tenant_id);
create index positions_tenant_idx on public.positions (tenant_id);
create index positions_organization_idx on public.positions (organization_id);
create index positions_department_idx on public.positions (department_id, organization_id);
create index positions_team_idx on public.positions (team_id, department_id);
create index positions_location_idx on public.positions (location_id, organization_id);
create index positions_parent_idx on public.positions (parent_position_id, tenant_id);

------------------------------------------------------------------------------
-- Integrity
------------------------------------------------------------------------------

-- A department's or team's tenant comes from its parent, so the client cannot set it wrong.
create function private.inherit_org_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'teams' then
    select d.tenant_id into new.tenant_id from public.departments d where d.id = new.department_id;
  elsif tg_table_name = 'positions' then
    select d.tenant_id, d.organization_id into new.tenant_id, new.organization_id
    from public.departments d where d.id = new.department_id;
  else
    select o.tenant_id into new.tenant_id from public.organizations o where o.id = new.organization_id;
  end if;
  return new;
end
$$;

create trigger inherit_tenant before insert or update of organization_id on public.locations
  for each row execute function private.inherit_org_tenant();
create trigger inherit_tenant before insert or update of organization_id on public.departments
  for each row execute function private.inherit_org_tenant();
create trigger inherit_tenant before insert or update of department_id on public.teams
  for each row execute function private.inherit_org_tenant();
create trigger inherit_tenant before insert or update of department_id on public.positions
  for each row execute function private.inherit_org_tenant();

-- A position cannot report to itself through a chain.
create function private.check_position_cycle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.parent_position_id is not null and exists (
    with recursive up as (
      select p.id, p.parent_position_id from public.positions p where p.id = new.parent_position_id
      union
      select p.id, p.parent_position_id from public.positions p join up on p.id = up.parent_position_id
    )
    select 1 from up where up.id = new.id
  ) then
    raise exception 'Pozisyon kendi altındaki bir pozisyona bağlanamaz' using errcode = 'P0001';
  end if;
  return new;
end
$$;

create trigger positions_no_cycle before insert or update of parent_position_id on public.positions
  for each row execute function private.check_position_cycle();

-- The last organization of a live tenant stays (the panel hides the layer, it never disappears).
create function private.keep_one_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.tenants t where t.id = old.tenant_id)
    and not exists (select 1 from public.organizations o where o.tenant_id = old.tenant_id and o.id <> old.id)
  then
    raise exception 'Firmanın son organizasyonu silinemez' using errcode = 'P0001';
  end if;
  return old;
end
$$;

create trigger organizations_keep_one before delete on public.organizations
  for each row execute function private.keep_one_organization();

revoke all on function private.inherit_org_tenant(), private.check_position_cycle(),
  private.keep_one_organization() from public, anon, authenticated;

------------------------------------------------------------------------------
-- Default organization for new and existing tenants
------------------------------------------------------------------------------
create or replace function public.create_tenant_with_owner(p_name text, p_slug text, p_owner_user_id uuid)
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
  insert into public.organizations (tenant_id, name) values (new_tenant_id, left(p_name, 100));
  return new_tenant_id;
end
$$;

insert into public.organizations (tenant_id, name)
select t.id, left(t.name, 100) from public.tenants t
where not exists (select 1 from public.organizations o where o.tenant_id = t.id);

------------------------------------------------------------------------------
-- Audit, realtime, grants, RLS
------------------------------------------------------------------------------
create trigger audit_organizations after insert or update or delete on public.organizations
  for each row execute function private.write_audit_log();
create trigger audit_locations after insert or update or delete on public.locations
  for each row execute function private.write_audit_log();
create trigger audit_departments after insert or update or delete on public.departments
  for each row execute function private.write_audit_log();
create trigger audit_teams after insert or update or delete on public.teams
  for each row execute function private.write_audit_log();
create trigger audit_positions after insert or update or delete on public.positions
  for each row execute function private.write_audit_log();

-- Open panels reload on the tenant's access topic (same channel as roles; carries only the table name).
create trigger notify_access_change after insert or update or delete on public.organizations
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.locations
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.departments
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.teams
  for each row execute function private.notify_access_change();
create trigger notify_access_change after insert or update or delete on public.positions
  for each row execute function private.notify_access_change();

alter table public.organizations enable row level security;
alter table public.locations enable row level security;
alter table public.departments enable row level security;
alter table public.teams enable row level security;
alter table public.positions enable row level security;

grant all on public.organizations, public.locations, public.departments, public.teams, public.positions
  to service_role;
grant select, insert, delete on public.organizations, public.locations, public.departments, public.teams,
  public.positions to authenticated;
-- Moving a department, team or location to another parent is not offered: only names change.
grant update (name) on public.organizations, public.locations, public.departments, public.teams
  to authenticated;
grant update (name, team_id, location_id, parent_position_id) on public.positions to authenticated;

create policy "members read organizations" on public.organizations for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds organizations" on public.organizations for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes organizations" on public.organizations for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes organizations" on public.organizations for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

create policy "members read locations" on public.locations for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds locations" on public.locations for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes locations" on public.locations for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes locations" on public.locations for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

create policy "members read departments" on public.departments for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds departments" on public.departments for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes departments" on public.departments for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes departments" on public.departments for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

create policy "members read teams" on public.teams for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds teams" on public.teams for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes teams" on public.teams for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes teams" on public.teams for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));

create policy "members read positions" on public.positions for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds positions" on public.positions for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes positions" on public.positions for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes positions" on public.positions for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));
