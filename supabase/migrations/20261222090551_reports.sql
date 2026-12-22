-- Raporlar (Faz 6): tenant-wide tables behind the panel's report page and CSV download.
-- * employee_report: one row per person the caller may view (employees.view, scope aware): no, name, department,
--   position, manager, status, dates, contract, work mode. No ID number, pay or bank data.
-- * leave_report: annual leave per active person the caller may see (employees.leave.view, scope aware).
-- * document_ack_report: for every active document that asks for confirmation, who confirmed the current version
--   and who did not (documents.manage). Asset report reuses list_assets; no new function.
-- * Read only, no new permission and no new data processing; the CSV is built in the browser from these rows.
-- * Shortcut: at most 2000 rows per report (the page says so), no filters or saved reports, leave report calls
--   employee_leave per person (fine for hundreds; revisit for thousands).
create function private.employee_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, position_name text, manager_name text, status text,
  hire_date date, leave_date date, contract_type text, work_mode text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, p.name, m.first_name || ' ' || m.last_name,
    e.status, e.hire_date, e.leave_date, e.contract_type, e.work_mode
  from public.employees e
  join public.positions p on p.id = e.position_id
  join public.departments d on d.id = p.department_id
  left join public.employees m on m.id = e.manager_employee_id
  where e.tenant_id = p_tenant_id and private.can_on_employee(e.id, 'employees.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create function private.leave_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, hire_date date, accrued numeric, adjusted numeric,
  used numeric, balance numeric, next_accrual_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, e.hire_date, l.accrued, l.adjusted, l.used,
    l.balance, l.next_accrual_on
  from public.employees e
  join public.positions p on p.id = e.position_id
  join public.departments d on d.id = p.department_id
  cross join lateral private.employee_leave(e.id) l
  where e.tenant_id = p_tenant_id and e.status <> 'left' and private.can_on_employee(e.id, 'employees.leave.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create function private.document_ack_report(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.title, d.current_version, e.employee_no, e.first_name || ' ' || e.last_name, k.acked_at
  from public.company_documents d
  join public.employees e on e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and d.status = 'active' and d.requires_ack
  order by d.title, k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create function public.employee_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, position_name text, manager_name text, status text,
  hire_date date, leave_date date, contract_type text, work_mode text)
language sql stable security invoker set search_path = ''
as $$ select * from private.employee_report(p_tenant_id) $$;
create function public.leave_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, hire_date date, accrued numeric, adjusted numeric,
  used numeric, balance numeric, next_accrual_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.leave_report(p_tenant_id) $$;
create function public.document_ack_report(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_ack_report(p_tenant_id) $$;

revoke all on function private.employee_report(uuid), private.leave_report(uuid), private.document_ack_report(uuid),
  public.employee_report(uuid), public.leave_report(uuid), public.document_ack_report(uuid)
  from public, anon, authenticated;
grant execute on function private.employee_report(uuid), private.leave_report(uuid), private.document_ack_report(uuid),
  public.employee_report(uuid), public.leave_report(uuid), public.document_ack_report(uuid) to authenticated;
