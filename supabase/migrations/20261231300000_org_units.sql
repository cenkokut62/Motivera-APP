-- Organization units (doc §4, decision 2026-12-27): a firm with projects needs
-- coordinator > regional manager > team lead > team. Every level is a department with a kind,
-- so the existing tree, head, budget and cycle check keep working. Existing rows stay 'department'.
alter table public.departments
  add column kind text not null default 'department'
    check (kind in ('executive', 'department', 'project', 'region', 'team')),
  -- What the head is called here, e.g. "Bölge Satış Müdürü".
  add column manager_title text check (length(btrim(manager_title)) between 1 and 100),
  -- A shared department (HR) that looks after every project, including ones opened later.
  add column serves_all boolean not null default false;
grant update (kind, manager_title, serves_all) on public.departments to authenticated;

-- "Marmara" may exist under two projects: names are unique among siblings only.
alter table public.departments drop constraint departments_organization_id_name_key;
alter table public.departments add constraint departments_sibling_name_key
  unique nulls not distinct (organization_id, parent_department_id, name);

-- Which projects a shared department looks after, and who in it. It never changes approvals.
create table public.department_services (
  department_id uuid not null,
  project_id uuid not null,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  contact_employee_id uuid,
  primary key (department_id, project_id),
  foreign key (department_id, tenant_id) references public.departments (id, tenant_id) on delete cascade,
  foreign key (project_id, tenant_id) references public.departments (id, tenant_id) on delete cascade,
  foreign key (contact_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (contact_employee_id),
  check (department_id <> project_id)
);
create index department_services_tenant_idx on public.department_services (tenant_id);
create index department_services_project_idx on public.department_services (project_id, tenant_id);
create index department_services_contact_idx on public.department_services (contact_employee_id, tenant_id);
alter table public.department_services enable row level security;
revoke all on public.department_services from anon, authenticated;
grant select, insert, delete on public.department_services to authenticated;
grant update (contact_employee_id) on public.department_services to authenticated;
grant all on public.department_services to service_role;
create policy "members read department services" on public.department_services for select to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
create policy "org.edit adds department services" on public.department_services for insert to authenticated
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit changes department services" on public.department_services for update to authenticated
  using (private.has_permission(tenant_id, 'org.edit'))
  with check (private.has_permission(tenant_id, 'org.edit'));
create policy "org.edit deletes department services" on public.department_services for delete to authenticated
  using (private.has_permission(tenant_id, 'org.edit'));
create trigger audit_department_services after insert or update or delete on public.department_services
  for each row execute function private.write_audit_log();
create trigger notify_access_change after insert or update or delete on public.department_services
  for each row execute function private.notify_access_change();

-- Per organization: the firm's own manager titles by level, the direct-report warning limit, and
-- whether a unit head counts as a manager. Off until the new organization screen turns it on:
-- switched on, it gives approvers to people who have none today.
alter table public.organizations
  add column ladder jsonb not null default '{}' check (jsonb_typeof(ladder) = 'object'),
  add column report_limit int not null default 8 check (report_limit between 1 and 200),
  add column head_approval boolean not null default false;
grant update (ladder, report_limit, head_approval) on public.organizations to authenticated;

-- The nearest head at or above the person's unit. Never the person or somebody who left, and never
-- a head below a unit the person heads (that head reports to them). Null when the parent position
-- has a single holder: that person is the manager, even where the caller cannot see the card.
create function private.unit_head(p_employee uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up (parent, head, depth) as (
    select d.parent_department_id, d.manager_employee_id, 0
    from public.employees e
    join public.positions p on p.id = e.position_id
    join public.departments d on d.id = p.department_id
    join public.organizations o on o.id = d.organization_id and o.head_approval
    where e.id = p_employee
      and (select count(*) from public.employees x
        where x.position_id = p.parent_position_id and x.status <> 'left') <> 1
    union all
    select d.parent_department_id, d.manager_employee_id, up.depth + 1
    from up join public.departments d on d.id = up.parent
    where up.depth < 20
  )
  select up.head from up join public.employees h on h.id = up.head
  where h.id <> p_employee and h.status <> 'left'
    and up.depth > coalesce((select max(depth) from up where head = p_employee), -1)
  order by up.depth limit 1
$$;
revoke all on function private.unit_head(uuid) from public, anon;
grant execute on function private.unit_head(uuid) to authenticated, service_role;

-- Order: direct manager, then the single holder of the parent position, then the unit head.
create or replace view public.employee_managers with (security_invoker = true) as
select
  e.id as employee_id,
  e.tenant_id,
  coalesce(e.manager_employee_id, case when h.n = 1 then h.ids[1] end, u.head) as manager_employee_id,
  case
    when e.manager_employee_id is not null then 'direct'
    when h.n = 1 then 'position'
    when u.head is not null then 'unit'
    when p.parent_position_id is null then 'top'
    else 'ambiguous'
  end as source,
  coalesce(e.location_id, p.location_id) as location_id
from public.employees e
left join public.positions p on p.id = e.position_id
left join lateral (
  select count(*) as n, array_agg(x.id order by x.id) as ids
  from public.employees x
  where x.position_id = p.parent_position_id and x.status <> 'left'
) h on true
left join lateral (
  select private.unit_head(e.id) as head
  -- Organizations without the switch never pay for the climb.
  where e.manager_employee_id is null and h.n is distinct from 1
    and exists (select 1 from public.organizations o where o.id = e.organization_id and o.head_approval)
) u on true
where p.id is not null or e.manager_employee_id is not null;

-- "Department head" means the head of the nearest unit of kind 'department', not of a team or region.
-- A project or team with no department above it falls back to the nearest project, then itself,
-- so the approval step never ends up with nobody.
create function private.department_of(p_unit uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up (id, parent, kind, depth) as (
    select d.id, d.parent_department_id, d.kind, 0 from public.departments d where d.id = p_unit
    union all
    select d.id, d.parent_department_id, d.kind, up.depth + 1
    from up join public.departments d on d.id = up.parent
    where up.depth < 20
  )
  select id from up order by (kind = 'department') desc, (kind = 'project') desc, depth limit 1
$$;
revoke all on function private.department_of(uuid) from public, anon, authenticated;

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;
select pg_temp.patch('private.flow_people(public.flow_runs, jsonb)',
  'join public.departments d on d.id = p.department_id
      where e.id = v_subject)',
  'join public.departments d on d.id = private.department_of(p.department_id)
      where e.id = v_subject)');
