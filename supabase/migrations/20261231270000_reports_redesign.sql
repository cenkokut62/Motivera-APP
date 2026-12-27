-- Reports redesign (doc §10).
-- * A saved report also keeps its view: chosen filter values, shown columns and sort. Still no report rows.
-- * "Last 30 days" is a period.
-- * report_exports: who downloaded which report, in which format, how many rows. Written only by log_report_export,
--   which checks the report's own permission. No rows, search text or person names are stored. People see their own
--   lines; holders of audit.view see all of the firm's.

alter table public.saved_reports add column view jsonb not null default '{}'
  constraint saved_reports_view check (jsonb_typeof(view) = 'object' and pg_column_size(view) <= 8000);
grant insert (view) on public.saved_reports to authenticated;
alter table public.saved_reports drop constraint saved_reports_period_check;
alter table public.saved_reports add constraint saved_reports_period_check
  check (period in ('this_month', 'last_week', 'last_month', 'last_30_days', 'this_year', 'custom'));

create table public.report_exports (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- No foreign key, like audit_log: the line stays when the account goes.
  user_id uuid not null,
  report text not null,
  format text not null check (format in ('xlsx', 'pdf', 'csv')),
  row_count integer not null check (row_count between 0 and 100000),
  scope text not null default '' check (length(scope) <= 500),
  created_at timestamptz not null default now()
);
create index report_exports_tenant on public.report_exports (tenant_id, created_at desc);

alter table public.report_exports enable row level security;
revoke all on public.report_exports from anon, authenticated;
grant all on public.report_exports to service_role;
grant select on public.report_exports to authenticated;
create policy report_exports_read on public.report_exports for select to authenticated
  using (private.has_permission(tenant_id, 'panel.access')
    and (user_id = (select auth.uid()) or private.has_permission(tenant_id, 'audit.view')));

create function private.log_report_export(p_tenant_id uuid, p_report text, p_format text, p_rows integer, p_scope text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := case p_report
    when 'personel' then 'employees.view'
    when 'izin' then 'employees.leave.view'
    when 'devamsizlik' then 'employees.leave.view'
    when 'izin-kullanim' then 'employees.leave.view'
    when 'avans' then 'advances.view'
    when 'butce' then 'org.edit'
    when 'tutar' then 'flows.view'
    when 'zimmet' then 'assets.manage'
    when 'evrak' then 'documents.manage' end;
begin
  if v_key is null or not private.has_permission(p_tenant_id, 'panel.access')
    or not private.has_permission(p_tenant_id, v_key) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.report_exports (tenant_id, user_id, report, format, row_count, scope)
  values (p_tenant_id, auth.uid(), p_report, p_format, p_rows, left(coalesce(p_scope, ''), 500));
end
$$;

-- The log with the downloader's name and card; the card is named only to those who may open it.
create function private.report_export_list(p_tenant_id uuid)
returns table (id bigint, employee_id uuid, who text, report text, format text, row_count integer, scope text,
  created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id, case when private.can_on_employee(e.id, 'employees.view') then e.id end,
    coalesce(e.first_name || ' ' || e.last_name, u.full_name, ''), x.report, x.format, x.row_count, x.scope,
    x.created_at
  from public.report_exports x
  left join public.employees e on e.tenant_id = x.tenant_id and e.user_id = x.user_id
  left join public.user_profiles u on u.user_id = x.user_id
  where x.tenant_id = p_tenant_id and private.has_permission(p_tenant_id, 'panel.access')
    and (x.user_id = auth.uid() or private.has_permission(p_tenant_id, 'audit.view'))
  order by x.created_at desc, x.id desc
  limit 1000
$$;

create function public.log_report_export(p_tenant_id uuid, p_report text, p_format text, p_rows integer, p_scope text)
returns void language sql security invoker set search_path = ''
as $$ select private.log_report_export(p_tenant_id, p_report, p_format, p_rows, p_scope) $$;
create function public.report_export_list(p_tenant_id uuid)
returns table (id bigint, employee_id uuid, who text, report text, format text, row_count integer, scope text,
  created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.report_export_list(p_tenant_id) $$;

-- The advance and document reports with the person's department. The wrapped functions keep their own permission
-- checks.
create function private.advance_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, name text, department text, kind text, amount numeric,
  installments integer, status text, paid_on date, remaining numeric, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.employee_id, a.employee_no, a.name, d.name, a.kind, a.amount, a.installments, a.status, a.paid_on,
    a.remaining, a.created_at
  from private.advance_list(p_tenant_id) a
  left join public.employees e on e.id = a.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
$$;

create function private.document_ack_departments(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz, department text)
language sql
stable
security definer
set search_path = ''
as $$
  select r.title, r.version, r.employee_no, r.full_name, r.acked_at, d.name
  from private.document_ack_report(p_tenant_id) r
  left join public.employees e on e.tenant_id = p_tenant_id and e.employee_no = r.employee_no
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
$$;

create function public.advance_report(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, name text, department text, kind text, amount numeric,
  installments integer, status text, paid_on date, remaining numeric, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.advance_report(p_tenant_id) $$;
create function public.document_ack_departments(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz, department text)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_ack_departments(p_tenant_id) $$;

revoke all on function private.advance_report(uuid), private.document_ack_departments(uuid),
  public.advance_report(uuid), public.document_ack_departments(uuid) from public, anon, authenticated;
grant execute on function private.advance_report(uuid), private.document_ack_departments(uuid),
  public.advance_report(uuid), public.document_ack_departments(uuid) to authenticated;

revoke all on function private.log_report_export(uuid, text, text, integer, text), private.report_export_list(uuid),
  public.log_report_export(uuid, text, text, integer, text), public.report_export_list(uuid)
  from public, anon, authenticated;
grant execute on function private.log_report_export(uuid, text, text, integer, text), private.report_export_list(uuid),
  public.log_report_export(uuid, text, text, integer, text), public.report_export_list(uuid) to authenticated;
