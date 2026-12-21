-- Leave calendar (Faz 4, F4.3; doc §10): overlap check and the team's leave calendar.
-- * Flow read source "leave" gets field "overlap": the number of the person's other requests of the same flow,
--   open or approved, whose dates touch the requested range. The template "annual_leave" rejects when it is not 0.
--   Firms that copied the template earlier keep their copy until they add the check themselves.
-- * leave_calendar(tenant, from, to): who is on leave in a range (approved and still waiting requests of every
--   flow that reads the leave source), for people the caller may see leave of (employees.leave.view, or own).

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
    when 'leave' then array['balance', 'pending', 'days', 'single', 'overlap']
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
      v_range := private.flow_eval(p_node -> 'range', p_run.context);
      v_from := private.try_date(v_range ->> 'from');
      v_to := private.try_date(v_range ->> 'to');
      if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 366 then
        raise exception 'İzin tarih aralığı geçersiz' using errcode = '22023';
      end if;
      v_half := coalesce(private.flow_eval(p_node -> 'half', p_run.context) = 'true'::jsonb, false);
      v_days := private.leave_work_days(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to);
      -- Other requests of the same flow and person, open or approved, whose dates touch this range.
      select count(*)::int into v_overlap
      from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
      where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
        and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
        and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'from') <= v_to
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'to') >= v_from;
      select jsonb_build_object('balance', l.balance, 'overlap', v_overlap,
        'pending', coalesce((select sum((r.context -> 'vars' ->> (p_node ->> 'days_var'))::numeric)
          from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
            and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
            and r.status in ('running', 'waiting')), 0),
        'days', case when v_half and v_from = v_to then 0.5 else v_days end,
        'single', v_from = v_to)
      into v_row
      from private.employee_leave(p_run.subject_employee_id) l;
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
end
$$;

update public.flow_templates set definition = $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}, {"key": "sure", "label": "Süre", "type": "list", "required": true, "options": ["Tam gün", "Yarım gün"]}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "half": {"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}, "days_var": "gun", "fields": {"bakiye": "balance", "bekleyen": "pending", "gun": "days", "tek": "single", "cakisma": "overlap"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "L-05", "label": "Yarım gün izin açık", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}]}, {"param": "L-05"}]}}, {"id": "YG", "label": "Yarım gün tek bir gün için istenir", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}]}, {"var": "vars.tek"}]}}, {"id": "IG", "label": "Seçilen tarihlerde iş günü var", "ok": {"op": "gt", "args": [{"var": "vars.gun"}, 0]}}, {"id": "CK", "label": "Aynı tarihlerde başka izin talebi yok", "ok": {"op": "eq", "args": [{"var": "vars.cakisma"}, 0]}}, {"id": "BK", "label": "Kalan izin yeterli", "ok": {"op": "gte", "args": [{"op": "sub", "args": [{"var": "vars.bakiye"}, {"var": "vars.bekleyen"}]}, {"var": "vars.gun"}]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved", "effect": {"leave_use": {"days": {"var": "vars.gun"}}}}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb where key = 'annual_leave';

create function private.leave_calendar(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_id uuid, full_name text, from_date date, to_date date, half boolean, pending boolean, run_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_to < p_from or p_to - p_from > 93 then
    raise exception 'Tarih aralığı geçersiz' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
    union all select 1 from public.employees e where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select x.eid, x.nm, x.f, x.t, x.h, x.pend, x.rid
  from (
    select r.subject_employee_id as eid, e.first_name || ' ' || e.last_name as nm, r.id as rid,
      private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'from') as f,
      private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'to') as t,
      coalesce(private.flow_eval(n.node -> 'half', r.context) = 'true'::jsonb, false) as h,
      r.status <> 'completed' as pend
    from public.flow_runs r
    join public.flow_versions v on v.id = r.flow_version_id
    join public.employees e on e.id = r.subject_employee_id
    cross join lateral (select jsonb_path_query_first(v.definition, '$.nodes.* ? (@.type == "read" && @.source == "leave")') as node) n
    where r.tenant_id = p_tenant_id and n.node is not null
      and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
      and (private.can_on_employee(r.subject_employee_id, 'employees.leave.view') or private.is_my_employee(r.subject_employee_id))
  ) x
  where x.f is not null and x.t is not null and x.f <= p_to and x.t >= p_from
  order by x.nm, x.f;
end
$$;

create function public.leave_calendar(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_id uuid, full_name text, from_date date, to_date date, half boolean, pending boolean, run_id uuid)
language sql stable security invoker set search_path = ''
as $$ select * from private.leave_calendar(p_tenant_id, p_from, p_to) $$;

revoke all on function private.leave_calendar(uuid, date, date), public.leave_calendar(uuid, date, date) from public, anon, authenticated;
grant execute on function private.leave_calendar(uuid, date, date), public.leave_calendar(uuid, date, date) to authenticated;
