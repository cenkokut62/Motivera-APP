-- Doc §10 gaps: department budget usage, shared saved reports, VAT on expense lines, data copy completion.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

------------------------------------------------------------------------------------------------ budget usage
-- One row per department with a budget or a claim, per month of the range. Budgets are read with org.edit only,
-- so the report is too. Only the current budget is kept: past months are compared with it.
create function private.department_budget_report(p_tenant_id uuid, p_from date, p_to date)
returns table (month date, department text, budget numeric, approved numeric, waiting numeric, remaining numeric)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'org.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'Tarih aralığı en çok iki yıl olabilir' using errcode = '22023';
  end if;
  return query
  with claims as (
    select date_trunc('month', r.started_at at time zone 'Europe/Istanbul')::date as month, pos.department_id,
      coalesce(sum((r.context #>> array['input', x.f ->> 'key', 'total'])::numeric)
        filter (where r.status = 'completed'), 0) as approved,
      coalesce(sum((r.context #>> array['input', x.f ->> 'key', 'total'])::numeric)
        filter (where r.status <> 'completed'), 0) as waiting
    from public.flow_runs r
    join public.flow_versions v on v.id = r.flow_version_id
    join public.employees e on e.id = r.subject_employee_id
    join public.positions pos on pos.id = e.position_id
    cross join lateral jsonb_array_elements(coalesce(v.definition #> '{form,fields}', '[]')) x(f)
    where r.tenant_id = p_tenant_id and x.f ->> 'type' = 'expense_lines'
      and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
      and (r.started_at at time zone 'Europe/Istanbul')::date between date_trunc('month', p_from)::date and p_to
    group by 1, 2
  ), months as (
    select generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month')::date as month
  ), rows as (
    select m.month, b.department_id from months m
    cross join public.department_budgets b where b.tenant_id = p_tenant_id
    union
    select c.month, c.department_id from claims c
  )
  select w.month, d.name, b.amount, coalesce(c.approved, 0), coalesce(c.waiting, 0),
    b.amount - coalesce(c.approved, 0) - coalesce(c.waiting, 0)
  from rows w
  join public.departments d on d.id = w.department_id
  left join public.department_budgets b on b.department_id = w.department_id
  left join claims c on c.month = w.month and c.department_id = w.department_id
  order by w.month desc, d.name
  limit 2000;
end
$$;
create function public.department_budget_report(p_tenant_id uuid, p_from date, p_to date)
returns table (month date, department text, budget numeric, approved numeric, waiting numeric, remaining numeric)
language sql stable security invoker set search_path = ''
as $$ select * from private.department_budget_report(p_tenant_id, p_from, p_to) $$;
revoke all on function private.department_budget_report(uuid, date, date),
  public.department_budget_report(uuid, date, date) from public, anon;
grant execute on function private.department_budget_report(uuid, date, date),
  public.department_budget_report(uuid, date, date) to authenticated;

------------------------------------------------------------------------------------------------ saved reports
-- A shared report is a shared view definition: the rows are still read with the viewer's own permissions.
alter table public.saved_reports add column shared boolean not null default false;
alter table public.saved_reports drop constraint saved_reports_report_check;
alter table public.saved_reports add constraint saved_reports_report_check check (report in
  ('personel', 'avans', 'izin', 'izin-kullanim', 'tutar', 'butce', 'zimmet', 'evrak'));
alter table public.saved_reports drop constraint saved_reports_period;
alter table public.saved_reports add constraint saved_reports_period
  check ((period is not null) = (report in ('izin-kullanim', 'tutar', 'butce')));
grant insert (shared), update (shared) on public.saved_reports to authenticated;
-- One policy per command: own rows, plus the shared ones for reading.
drop policy saved_reports_own on public.saved_reports;
create policy saved_reports_read on public.saved_reports for select to authenticated
  using ((shared or owner_id = (select auth.uid())) and private.has_permission(tenant_id, 'panel.access'));
create policy saved_reports_add on public.saved_reports for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'));
create policy saved_reports_change on public.saved_reports for update to authenticated
  using (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'))
  with check (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'));
create policy saved_reports_remove on public.saved_reports for delete to authenticated
  using (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'));
drop trigger audit_saved_reports on public.saved_reports;
create trigger audit_saved_reports after insert or delete or update of name, schedule, shared on public.saved_reports
  for each row execute function private.write_audit_log_redacted();
select pg_temp.patch('private.run_scheduled_reports(date)', $a$when 'izin' then 'employees.leave.view'$a$,
  $b$when 'izin' then 'employees.leave.view'
        when 'avans' then 'advances.view'
        when 'butce' then 'org.edit'$b$);

------------------------------------------------------------------------------------------------ VAT
-- Optional VAT part of an expense line, in the line's currency; kept as written, no rate is assumed.
select pg_temp.patch('private.expense_lines(uuid, jsonb, jsonb, jsonb)',
  $a$    v_limit := private.flow_eval($a$,
  $b$    if jsonb_typeof(coalesce(v_x -> 'vat', 'null')) <> 'null' and (jsonb_typeof(v_x -> 'vat') <> 'number'
      or (v_x ->> 'vat')::numeric < 0 or (v_x ->> 'vat')::numeric >= v_amount
      or (v_x ->> 'vat')::numeric <> round((v_x ->> 'vat')::numeric, 2)) then
      raise exception '%: KDV tutarı geçersiz', v_at using errcode = '22023';
    end if;
    v_limit := private.flow_eval($b$);
select pg_temp.patch('private.expense_lines(uuid, jsonb, jsonb, jsonb)', $a$'over', v_over, 'file', v_x -> 'file',$a$,
  $b$'over', v_over, 'file', v_x -> 'file', 'vat', v_x -> 'vat',$b$);

------------------------------------------------------------------------------------------------ data copy
select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    'positions', (select$a$,
  $b$    'department_budgets', (select jsonb_agg(jsonb_build_object('department', d.name, 'amount', b.amount)
        order by d.name)
      from public.department_budgets b join public.departments d on d.id = b.department_id
      where b.tenant_id = p_tenant_id),
    'positions', (select$b$);
select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    union all
    select 'request-files'$a$,
  $b$    union all
    select 'logos', tp.logo_path, 'firma', 'logo' from public.tenant_profiles tp
    where tp.tenant_id = p_tenant_id and tp.logo_path is not null
    union all
    select 'announcement-files', an.file_path, 'duyurular', an.title
    from public.announcements an where an.tenant_id = p_tenant_id and an.file_path is not null
    union all
    select 'request-files'$b$);
create policy "owner reads announcement files and logo after an export" on storage.objects for select to authenticated
  using (bucket_id in ('announcement-files', 'logos')
    and split_part(name, '/', 1) in (select private.exported_tenants(false)));
