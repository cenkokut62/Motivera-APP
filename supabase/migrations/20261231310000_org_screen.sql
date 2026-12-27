-- Organization screen (doc §4): the screen saves every edit, undo and draft as one set of changes.

-- A unit head needs a position, and so does somebody placed in a unit without a job title yet.
-- The screen creates these two itself, only when needed.
alter table public.positions add column seat text check (seat in ('head', 'unassigned'));
create unique index positions_seat_key on public.positions (department_id, seat) where seat is not null;

-- With head_approval on, the chart decides: a direct manager, else the unit head. Reporting lines
-- between positions count only while the switch is off, exactly as before.
create or replace view public.employee_managers with (security_invoker = true) as
select
  e.id as employee_id,
  e.tenant_id,
  coalesce(e.manager_employee_id, case
    when o.head_approval then u.head
    when h.n = 1 then h.ids[1]
  end) as manager_employee_id,
  case
    when e.manager_employee_id is not null then 'direct'
    when o.head_approval then case when u.head is null then 'top' else 'unit' end
    when h.n = 1 then 'position'
    when p.parent_position_id is null then 'top'
    else 'ambiguous'
  end as source,
  coalesce(e.location_id, p.location_id) as location_id
from public.employees e
left join public.positions p on p.id = e.position_id
left join public.organizations o on o.id = e.organization_id
left join lateral (
  select count(*) as n, array_agg(x.id order by x.id) as ids
  from public.employees x
  where x.position_id = p.parent_position_id and x.status <> 'left'
) h on true
left join lateral (
  select private.unit_head(e.id) as head
  where e.manager_employee_id is null and o.head_approval
) u on true
where p.id is not null or e.manager_employee_id is not null;

create or replace function private.unit_head(p_employee uuid)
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

-- Security invoker: RLS and column grants decide who may write what (org.edit for the structure,
-- employees.edit to move people). RLS skips a row silently, so every write checks its row count.
create function public.apply_org_changes(p_tenant_id uuid, p_changes jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v jsonb;
  n int;
  denied constant text := 'Bu değişiklik kaydedilemedi: yetkiniz yok ya da kayıt başkası tarafından değiştirildi. Sayfayı yenileyin.';
begin
  -- Organizations: settings only.
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'orgs', '[]')) loop
    update public.organizations set
      ladder = case when v ? 'ladder' then v -> 'ladder' else ladder end,
      report_limit = case when v ? 'report_limit' then (v ->> 'report_limit')::int else report_limit end,
      head_approval = case when v ? 'head_approval' then (v ->> 'head_approval')::boolean else head_approval end
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;

  -- New locations and units come first (parents before children, the caller orders them).
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'locations', '[]')) loop
    insert into public.locations (id, organization_id, name)
    values ((v ->> 'id')::uuid, (v ->> 'organization_id')::uuid, v ->> 'name');
  end loop;
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'set_locations', '[]')) loop
    update public.locations set name = v ->> 'name' where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'add_units', '[]')) loop
    insert into public.departments (id, organization_id, parent_department_id, kind, name, manager_title, serves_all)
    values ((v ->> 'id')::uuid, (v ->> 'organization_id')::uuid, (v ->> 'parent')::uuid, v ->> 'kind',
      v ->> 'name', v ->> 'title', coalesce((v ->> 'serves_all')::boolean, false));
  end loop;
  -- Ordered by the caller from the top of the new tree down, so no step ever forms a loop.
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'set_units', '[]')) loop
    update public.departments set
      name = case when v ? 'name' then v ->> 'name' else name end,
      parent_department_id = case when v ? 'parent' then (v ->> 'parent')::uuid else parent_department_id end,
      manager_title = case when v ? 'title' then v ->> 'title' else manager_title end,
      serves_all = case when v ? 'serves_all' then (v ->> 'serves_all')::boolean else serves_all end
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id
      and (not v ? 'old_parent' or parent_department_id is not distinct from (v ->> 'old_parent')::uuid);
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'add_roles', '[]')) loop
    insert into public.positions (id, department_id, name, headcount, location_id, seat, team_id)
    values ((v ->> 'id')::uuid, (v ->> 'unit')::uuid, v ->> 'name', (v ->> 'headcount')::int,
      (v ->> 'location_id')::uuid, v ->> 'seat', (v ->> 'team_id')::uuid);
  end loop;
  -- Reporting lines after every insert: a manager may be in the same batch. Undo restores them this way.
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'add_roles', '[]'))
    where value ->> 'parent' is not null loop
    update public.positions set parent_position_id = (v ->> 'parent')::uuid
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'set_roles', '[]')) loop
    update public.positions set
      name = case when v ? 'name' then v ->> 'name' else name end,
      headcount = case when v ? 'headcount' then (v ->> 'headcount')::int else headcount end,
      location_id = case when v ? 'location_id' then (v ->> 'location_id')::uuid else location_id end,
      parent_position_id = case when v ? 'parent' then (v ->> 'parent')::uuid else parent_position_id end
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'people', '[]')) loop
    update public.employees set
      position_id = case when v ? 'position_id' then (v ->> 'position_id')::uuid else position_id end,
      manager_employee_id = case when v ? 'manager' then (v ->> 'manager')::uuid else manager_employee_id end,
      location_id = case when v ? 'location_id' then (v ->> 'location_id')::uuid else location_id end,
      deputy_employee_id = case when v ? 'deputy' then (v ->> 'deputy')::uuid else deputy_employee_id end
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id
      and (not v ? 'old_position_id' or position_id is not distinct from (v ->> 'old_position_id')::uuid);
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'heads', '[]')) loop
    update public.departments set manager_employee_id = (v ->> 'head')::uuid
    where id = (v ->> 'id')::uuid and tenant_id = p_tenant_id
      and (not v ? 'old_head' or manager_employee_id is not distinct from (v ->> 'old_head')::uuid);
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'del_services', '[]')) loop
    delete from public.department_services
    where department_id = (v ->> 'unit')::uuid and project_id = (v ->> 'project')::uuid and tenant_id = p_tenant_id;
    get diagnostics n = row_count;
    if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
  end loop;
  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'services', '[]')) loop
    insert into public.department_services (department_id, project_id, tenant_id, contact_employee_id)
    values ((v ->> 'unit')::uuid, (v ->> 'project')::uuid, p_tenant_id, (v ->> 'contact')::uuid)
    on conflict (department_id, project_id) do update set contact_employee_id = excluded.contact_employee_id;
  end loop;

  for v in select value from jsonb_array_elements(coalesce(p_changes -> 'budgets', '[]')) loop
    if v ->> 'amount' is null then
      delete from public.department_budgets where department_id = (v ->> 'unit')::uuid and tenant_id = p_tenant_id;
    else
      insert into public.department_budgets (department_id, tenant_id, amount)
      values ((v ->> 'unit')::uuid, p_tenant_id, (v ->> 'amount')::numeric)
      on conflict (department_id, tenant_id) do update set amount = excluded.amount;
    end if;
  end loop;

  begin
    for v in select value from jsonb_array_elements(coalesce(p_changes -> 'del_roles', '[]')) loop
      delete from public.positions where id = (v #>> '{}')::uuid and tenant_id = p_tenant_id;
      get diagnostics n = row_count;
      if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
    end loop;
    -- Children before parents, the caller orders them.
    for v in select value from jsonb_array_elements(coalesce(p_changes -> 'del_units', '[]')) loop
      delete from public.departments where id = (v #>> '{}')::uuid and tenant_id = p_tenant_id;
      get diagnostics n = row_count;
      if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
    end loop;
    for v in select value from jsonb_array_elements(coalesce(p_changes -> 'del_locations', '[]')) loop
      delete from public.locations where id = (v #>> '{}')::uuid and tenant_id = p_tenant_id;
      get diagnostics n = row_count;
      if n <> 1 then raise exception '%', denied using errcode = '42501'; end if;
    end loop;
  exception when foreign_key_violation then
    raise exception 'Silinemedi: bu kayıt (birim, görev ya da lokasyon) başka kayıtlarda kullanılıyor (ör. işten ayrılan personel, duyuru ya da özel alan).'
      using errcode = '23503';
  end;
end
$$;
revoke all on function public.apply_org_changes(uuid, jsonb) from public, anon;
grant execute on function public.apply_org_changes(uuid, jsonb) to authenticated;
