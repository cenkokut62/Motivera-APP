-- Monthly expense budget per department (doc §10, decision 2026-12-22).
-- * department_budgets: amount in TL per month; no row = no limit. Read and written with org.edit only.
-- * Flow read source "expense": budget, spent, over. A claim over the budget is not refused; the template sends it to
--   the department head after the manager, and the approvers see the budget and what was used before it.
-- * my_approvals no longer returns an empty exception_reason.

create table public.department_budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  department_id uuid not null,
  amount numeric(14, 2) not null check (amount > 0),
  unique (department_id, tenant_id),
  foreign key (department_id, tenant_id) references public.departments (id, tenant_id) on delete cascade
);
create index department_budgets_tenant on public.department_budgets (tenant_id);
alter table public.department_budgets enable row level security;
create policy "org.edit manages department budgets" on public.department_budgets for all to authenticated
  using (private.has_permission(tenant_id, 'org.edit')) with check (private.has_permission(tenant_id, 'org.edit'));
revoke all on public.department_budgets from anon, authenticated;
grant select, insert, update, delete on public.department_budgets to authenticated;
grant all on public.department_budgets to service_role;
create trigger audit_department_budgets after insert or update or delete on public.department_budgets
  for each row execute function private.write_audit_log();

create or replace function private.flow_read_fields(p_source text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_source
    when 'employee' then array['first_name', 'last_name', 'employee_no', 'title', 'hire_date',
      'group_seniority_date', 'contract_type', 'contract_end_date', 'probation_end_date', 'work_mode', 'status',
      'leave_date', 'leave_reason', 'organization_id', 'department_id', 'team_id', 'position_id', 'location_id',
      'manager_employee_id', 'deputy_employee_id', 'education_level', 'salary_band_id', 'cost_center_id',
      'driving_licences', 'licence_expiry_date', 'osh_training_date', 'birth_date', 'gender', 'nationality',
      'marital_status', 'children_count', 'city', 'retired']
    when 'salary' then array['net', 'gross', 'currency', 'pay_type', 'valid_from']
    when 'discipline' then array['count', 'last_issued_on']
    when 'runs' then array['count', 'last_started_at']
    when 'leave' then array['balance', 'pending', 'days', 'single', 'overlap', 'span', 'hours', 'month_hours']
    when 'expense' then array['budget', 'spent', 'over']
  end
$$;

create or replace function private.flow_read(p_run public.flow_runs, p_node jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_n numeric;
  v_range jsonb;
  v_from date;
  v_to date;
  v_half boolean;
  v_days numeric;
  v_overlap int;
  v_start text;
  v_end text;
  v_hours numeric;
  v_day_hours numeric;
  v_month numeric;
begin
  if p_run.subject_employee_id is null then
    raise exception 'Akışın çalışanı yok, veri okunamaz' using errcode = '22023';
  end if;
  case p_node ->> 'source'
    when 'employee' then
      select to_jsonb(e) || coalesce(to_jsonb(p) - 'custom', '{}')
        || jsonb_build_object('department_id', pos.department_id, 'team_id', pos.team_id)
      into v_row
      from public.employees e
      left join public.employee_personal p on p.employee_id = e.id
      left join public.positions pos on pos.id = e.position_id
      where e.id = p_run.subject_employee_id;
    when 'salary' then
      if not (select payroll_data_enabled from public.tenants where id = p_run.tenant_id) then
        raise exception 'Ücret ve banka bilgileri kapalı, maaş okunamaz' using errcode = '22023';
      end if;
      select jsonb_build_object('net', private.unseal(s.tenant_id, s.net)::numeric,
          'gross', private.unseal(s.tenant_id, s.gross)::numeric, 'currency', s.currency, 'pay_type', s.pay_type,
          'valid_from', s.valid_from)
      into v_row
      from private.employee_salaries s
      where s.employee_id = p_run.subject_employee_id and s.valid_from <= current_date
      order by s.valid_from desc
      limit 1;
    when 'discipline' then
      v_n := private.flow_num(private.flow_eval(p_node -> 'since_months', p_run.context));
      select jsonb_build_object('count', count(*), 'last_issued_on', max(d.issued_on))
      into v_row
      from public.employee_discipline d
      where d.employee_id = p_run.subject_employee_id
        and d.issued_on > current_date - make_interval(months => v_n::int);
    when 'runs' then
      -- Earlier runs of the same flow for the same employee; failed and cancelled runs do not count.
      v_n := private.flow_num(private.flow_eval(p_node -> 'since_days', p_run.context));
      select jsonb_build_object('count', count(*), 'last_started_at', max(r.started_at))
      into v_row
      from public.flow_runs r
      join public.flow_versions v on v.id = r.flow_version_id
      where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
        and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
        and r.status not in ('failed', 'cancelled')
        and (not (p_node ? 'outcome') or r.outcome = p_node ->> 'outcome')
        and (v_n is null or r.started_at > now() - make_interval(days => v_n::int));
    when 'leave' then
      -- p_node.range = {from, to} (the request's date range), half = true for a half day,
      -- days_var = the variable that holds this flow's requested days (summed over the person's other open runs).
      -- start, end = 'HH:MM' of an hourly leave; hours_var = the variable with the counted hours, summed into
      -- month_hours over the other requests of the same calendar month with the same value of "group".
      v_range := private.flow_eval(p_node -> 'range', p_run.context);
      v_from := private.try_date(v_range ->> 'from');
      v_to := private.try_date(v_range ->> 'to');
      if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 366 then
        raise exception 'İzin tarih aralığı geçersiz' using errcode = '22023';
      end if;
      v_half := coalesce(private.flow_eval(p_node -> 'half', p_run.context) = 'true'::jsonb, false);
      v_days := private.leave_work_days(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to);
      v_start := private.flow_eval(p_node -> 'start', p_run.context) #>> '{}';
      v_end := private.flow_eval(p_node -> 'end', p_run.context) #>> '{}';
      v_day_hours := private.leave_work_hours(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to, null, null);
      if v_start is not null and v_end is not null then
        v_hours := private.leave_work_hours(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to, v_start, v_end);
        v_days := case when v_day_hours > 0 then round(v_days * v_hours / v_day_hours, 2) else 0 end;
      else
        v_hours := case when v_half then v_day_hours / 2 else v_day_hours end;
      end if;
      if p_node ? 'hours_var' then
        select coalesce(sum((r.context -> 'vars' ->> (p_node ->> 'hours_var'))::numeric), 0) into v_month
        from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
        where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
          and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
          and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
          and date_trunc('month', private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'from')::timestamp)
            = date_trunc('month', v_from::timestamp)
          and private.flow_eval(p_node -> 'group', r.context) = private.flow_eval(p_node -> 'group', p_run.context);
      end if;
      -- Other requests of the same flow and person, open or approved, whose dates touch this range.
      select count(*)::int into v_overlap
      from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
      where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
        and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
        and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'from') <= v_to
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'to') >= v_from
        -- Two hourly leaves on one day are fine when their hours do not touch.
        and not coalesce(private.flow_eval(p_node -> 'end', r.context) #>> '{}' <= v_start
          or private.flow_eval(p_node -> 'start', r.context) #>> '{}' >= v_end, false);
      select jsonb_build_object('balance', l.balance, 'overlap', v_overlap,
        'pending', coalesce((select sum((r.context -> 'vars' ->> (p_node ->> 'days_var'))::numeric)
          from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
            and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
            and r.status in ('running', 'waiting')), 0),
        'days', case when v_half and v_from = v_to then 0.5 else v_days end,
        'single', v_from = v_to, 'span', v_to - v_from + 1, 'hours', round(v_hours, 2), 'month_hours', v_month)
      into v_row
      from private.employee_leave(p_run.subject_employee_id) l;
    when 'expense' then
      -- Monthly expense budget of the employee's department. spent = the department's other open or approved claims
      -- opened in the same month (Istanbul), over any flow with expense lines. No budget: over is false.
      with claims as (
        select r.id, sum((r.context #>> array['input', x.f ->> 'key', 'total'])::numeric) as total
        from public.flow_runs r
        join public.flow_versions v on v.id = r.flow_version_id
        join public.employees e on e.id = r.subject_employee_id
        join public.positions pos on pos.id = e.position_id
        cross join lateral jsonb_array_elements(coalesce(v.definition #> '{form,fields}', '[]')) x(f)
        where r.tenant_id = p_run.tenant_id and x.f ->> 'type' = 'expense_lines'
          and pos.department_id = (select p.department_id from public.employees me
            join public.positions p on p.id = me.position_id where me.id = p_run.subject_employee_id)
          and date_trunc('month', r.started_at at time zone 'Europe/Istanbul')
            = date_trunc('month', p_run.started_at at time zone 'Europe/Istanbul')
          and (r.id = p_run.id or r.status in ('running', 'waiting')
            or (r.status = 'completed' and r.outcome = 'approved'))
        group by r.id
      ), sums as (
        select coalesce(sum(c.total) filter (where c.id <> p_run.id), 0) as spent, coalesce(sum(c.total), 0) as total
        from claims c
      )
      select jsonb_build_object('budget', b.amount, 'spent', s.spent, 'over', coalesce(s.total > b.amount, false))
      into v_row
      from sums s
      left join public.department_budgets b on b.department_id = (select p.department_id from public.employees me
        join public.positions p on p.id = me.position_id where me.id = p_run.subject_employee_id);
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
end
$$;

create or replace function private.my_approvals(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, requested_at timestamptz, input jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.run_id, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), ''), a.created_at,
    r.context -> 'input' || jsonb_strip_nulls(jsonb_build_object(
      'exception_reason', r.context -> 'vars' -> 'exception_reason',
      'Bölüm bütçesi aşılıyor', (
        select format('Aylık bütçe %s TL, bu talepten önce kullanılan %s TL',
          translate(to_char((r.context -> 'vars' ->> b.budget)::numeric, 'FM999,999,999,990.00'), ',.', '.,'),
          translate(to_char((r.context -> 'vars' ->> b.spent)::numeric, 'FM999,999,999,990.00'), ',.', '.,'))
        from (select max(f.key) filter (where f.value = 'budget') as budget,
            max(f.key) filter (where f.value = 'spent') as spent, max(f.key) filter (where f.value = 'over') as over
          from jsonb_each(v.definition -> 'nodes') n cross join lateral jsonb_each_text(n.value -> 'fields') f
          where n.value ->> 'type' = 'read' and n.value ->> 'source' = 'expense' group by n.key) b
        where r.context -> 'vars' -> b.over = 'true' limit 1)))
  from public.flow_approvals a
  join public.employees me on me.id = a.approver_employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
  join public.flow_runs r on r.id = a.run_id
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where a.tenant_id = p_tenant_id and a.status = 'pending' and r.status = 'waiting'
  order by a.created_at
$$;

-- templates -----------------------------------------------------------------------------------------------------
update public.policy_templates set
  body = replace(body, 'bir fiş kendi türünün limitini aşarsa departman müdürü de onaylar.',
    'bir fiş kendi türünün limitini aşarsa departman müdürü de onaylar. Bölümün aylık masraf bütçesi aşıldığında da departman müdürünün onayı gerekir.')
where key = 'expense';
update public.flow_templates set
  summary = replace(summary, 'büyük tutarda ya da limit aşımında', 'büyük tutarda, limit ya da bölüm bütçesi aşımında'),
  definition = jsonb_set(jsonb_set(jsonb_set(definition,
    '{nodes,butce}', '{"type": "read", "source": "expense", "fields": {"butce": "budget", "butce_kullanilan": "spent", "butce_asildi": "over"}, "next": "dal"}'),
    '{nodes,kural,pass}', '"butce"'),
    '{nodes,dal,branches,0,when,args,2}', '{"op": "eq", "args": [{"var": "vars.butce_asildi"}, true]}')
where key = 'expense';
