-- A direct manager counts even when the person has no position. The view joined positions, so the
-- firm owner from sign-up (no position) had no row, no approver, and could not open a request.
create or replace view public.employee_managers with (security_invoker = true) as
select
  e.id as employee_id,
  e.tenant_id,
  coalesce(e.manager_employee_id, case when h.n = 1 then h.ids[1] end) as manager_employee_id,
  case
    when e.manager_employee_id is not null then 'direct'
    when p.parent_position_id is null then 'top'
    when h.n = 1 then 'position'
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
where p.id is not null or e.manager_employee_id is not null;
