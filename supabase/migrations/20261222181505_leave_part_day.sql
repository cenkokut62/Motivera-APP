-- Leave, part days and maternity (doc §10).
-- * Flow read source "leave" gets span (calendar days), hours (working hours of the request) and month_hours (hours of
--   the person's other requests of that month), and the options start, end, hours_var and group. An hourly leave is a
--   fraction of the day in "days". Two hourly leaves on one day overlap only when their hours touch.
-- * Template "excuse_leave": personal excuse for a whole day, half a day or hours, limited by M-04 hours per month (no
--   statutory figure; the firm decides). The whole request counts in the month it starts in.
-- * Fatherhood example 5 -> 10 days: Labour Act additional art. 2 as amended by Act 7578 (Official Gazette 1 May 2026).
-- * Template "maternity_leave": Labour Act art. 74 as amended by Act 7578: 24 weeks, 2 more in a multiple pregnancy.
--   It asks for dates only, no health data. It never asks about a multiple pregnancy, so the rule allows A-01 + A-02.
-- * leave_calendar also returns start_time and end_time.
-- Firms that copied the excuse template earlier keep their copy (none live when this was written).

create function private.leave_work_hours(p_tenant uuid, p_employee uuid, p_from date, p_to date, p_start text, p_end text)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.work_calendars := private.resolve_calendar(p_tenant,
    (select e.work_calendar_id from public.employees e where e.id = p_employee));
  v_sum numeric := 0;
begin
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'İzin tarih aralığı geçersiz' using errcode = '22023';
  end if;
  if coalesce(p_start, '00:00') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    or coalesce(p_end, '24:00') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' then
    raise exception 'İzin saati geçersiz' using errcode = '22023';
  end if;
  select coalesce(sum(extract(epoch from w.b::time - w.a::time)) / 3600, 0) into v_sum
  from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
  cross join lateral jsonb_array_elements(private.calendar_day_hours(p_tenant, v_cal, d::date)) h
  cross join lateral (select greatest(h ->> 0, p_start) as a, least(h ->> 1, p_end) as b) w
  where w.b > w.a;
  return v_sum;
end
$$;
revoke all on function private.leave_work_hours(uuid, uuid, date, date, text, text) from public, anon, authenticated;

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
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
end
$$;

create or replace function private.flow_validate(p_def jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_id text;
  v_node jsonb;
  v_next text;
  v_x jsonb;
begin
  if jsonb_typeof(p_def -> 'nodes') <> 'object' or p_def -> 'nodes' = '{}'::jsonb then
    raise exception 'Akışta düğüm yok' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_def -> 'nodes')) > 200 then
    raise exception 'Akış en fazla 200 düğüm içerebilir' using errcode = '22023';
  end if;
  if not (p_def -> 'nodes' ? coalesce(p_def ->> 'start', '')) then
    raise exception 'Başlangıç düğümü tanımlı değil' using errcode = '22023';
  end if;

  if p_def ? 'form' then
    perform private.flow_form_check(p_def -> 'form');
  end if;

  for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes') loop
    case v_node ->> 'type'
      when 'compute' then
        if jsonb_typeof(v_node -> 'assign') <> 'object' then
          raise exception '"%" düğümünde hesaplanacak değer yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'assign') loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'condition' then
        if jsonb_typeof(v_node -> 'branches') <> 'array' or jsonb_array_length(v_node -> 'branches') = 0 then
          raise exception '"%" koşul düğümünde dal yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          perform private.flow_check_expr(v_x -> 'when');
          if not (p_def -> 'nodes' ? coalesce(v_x ->> 'next', '')) then
            raise exception '"%" düğümünün bir dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
          end if;
        end loop;
        if v_node ? 'else' and not (p_def -> 'nodes' ? (v_node ->> 'else')) then
          raise exception '"%" düğümünün "değilse" dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'wait' then
        if (v_node ? 'seconds') = (v_node ? 'until') then
          raise exception '"%" bekleme düğümü ya süre ya tarih içermeli', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'seconds', v_node -> 'until'));
      when 'notify' then
        if coalesce(v_node ->> 'channel', '') not in ('email', 'sms', 'push', 'webhook')
          or coalesce(v_node ->> 'template', '') = '' or not (v_node ? 'to') then
          raise exception '"%" bildirim düğümünde kanal, şablon veya alıcı eksik', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(v_node -> 'to');
        for v_x in select value from jsonb_each(coalesce(v_node -> 'data', '{}')) loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'read' then
        if jsonb_typeof(v_node -> 'fields') <> 'object' or v_node -> 'fields' = '{}'::jsonb then
          raise exception '"%" veri okuma düğümünde alan yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'fields') loop
          if not coalesce(v_x #>> '{}' = any (private.flow_read_fields(v_node ->> 'source')), false) then
            raise exception '"%" düğümünde okunamayan alan: %', v_id, v_x #>> '{}' using errcode = '22023';
          end if;
        end loop;
        if v_node ->> 'source' = 'leave' then
          if not (v_node ? 'range') or coalesce(v_node ->> 'days_var', '') = '' then
            raise exception '"%" izin okumasında tarih aralığı veya gün değişkeni eksik', v_id using errcode = '22023';
          end if;
          perform private.flow_check_expr(v_node -> 'range');
          perform private.flow_check_expr(coalesce(v_node -> 'half', 'false'::jsonb));
          perform private.flow_check_expr(v_node -> 'start');
          perform private.flow_check_expr(v_node -> 'end');
          perform private.flow_check_expr(v_node -> 'group');
          if v_node -> 'fields' @? '$.* ? (@ == "month_hours")' and coalesce(v_node ->> 'hours_var', '') = '' then
            raise exception '"%" izin okumasında saat değişkeni eksik', v_id using errcode = '22023';
          end if;
        end if;
        if v_node ->> 'source' = 'discipline' and not (v_node ? 'since_months') then
          raise exception '"%" disiplin okumasında süre (ay) eksik', v_id using errcode = '22023';
        end if;
        if coalesce(v_node ->> 'outcome', 'approved') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" düğümünde sonuç filtresi geçersiz', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'since_months', v_node -> 'since_days'));
      when 'approval' then
        if jsonb_typeof(v_node -> 'approvers') <> 'array' or jsonb_array_length(v_node -> 'approvers') not between 1 and 10 then
          raise exception '"%" onay düğümünde 1 ile 10 arası onaylayıcı seçimi olmalı', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'approvers') loop
          if coalesce(v_x ->> 'kind', '') not in ('manager', 'department_head', 'role', 'position', 'person') then
            raise exception '"%" onay düğümünde onaylayıcı türü geçersiz', v_id using errcode = '22023';
          end if;
          if v_x ->> 'kind' in ('role', 'position', 'person')
            and coalesce(v_x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            raise exception '"%" onay düğümünde rol, pozisyon veya kişi seçilmemiş', v_id using errcode = '22023';
          end if;
        end loop;
        if coalesce(v_node ->> 'quorum', 'any') not in ('any', 'all') then
          raise exception '"%" onay düğümünde "biri yeter / hepsi" seçimi geçersiz', v_id using errcode = '22023';
        end if;
        if v_node ? 'sla' then
          if jsonb_typeof(v_node -> 'sla') <> 'object'
            or jsonb_typeof(v_node -> 'sla' -> 'hours') <> 'number'
            or (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160
            or coalesce(v_node -> 'sla' ->> 'mode', 'business') not in ('business', 'calendar') then
            raise exception '"%" onay düğümünün süresi geçersiz (1–2160 saat, iş saati ya da takvim saati)', v_id
              using errcode = '22023';
          end if;
        elsif v_node ? 'on_timeout' then
          raise exception '"%" onay düğümünde süre aşımı davranışı için önce süre girilmeli', v_id using errcode = '22023';
        end if;
        if coalesce(v_node ->> 'on_timeout', 'escalate') not in ('escalate', 'approve', 'reject', 'remind') then
          raise exception '"%" onay düğümünde süre aşımı davranışı geçersiz', v_id using errcode = '22023';
        end if;
        if not (p_def -> 'nodes' ? coalesce(v_node ->> 'approved', ''))
          or not (p_def -> 'nodes' ? coalesce(v_node ->> 'rejected', '')) then
          raise exception '"%" onay düğümünün onay ya da ret dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'rules' then
        if jsonb_typeof(v_node -> 'checks') <> 'array' or jsonb_array_length(v_node -> 'checks') not between 1 and 30 then
          raise exception '"%" kural düğümünde 1 ile 30 arası kural olmalı', v_id using errcode = '22023';
        end if;
        if (select count(distinct c ->> 'id') from jsonb_array_elements(v_node -> 'checks') c)
          <> jsonb_array_length(v_node -> 'checks') then
          raise exception '"%" kural düğümünde aynı kural kodu iki kez kullanılmış', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'checks') loop
          if coalesce(v_x ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,32}$'
            or length(btrim(coalesce(v_x ->> 'label', ''))) not between 1 and 200 or not (v_x ? 'ok') then
            raise exception '"%" kural düğümünde kodu, adı ya da koşulu eksik bir kural var', v_id using errcode = '22023';
          end if;
          perform private.flow_check_expr(v_x -> 'ok');
          if v_x ? 'detail' then
            perform private.flow_check_expr(v_x -> 'detail');
          end if;
        end loop;
        if not (p_def -> 'nodes' ? coalesce(v_node ->> 'pass', '')) or not (p_def -> 'nodes' ? coalesce(v_node ->> 'reject', ''))
          or (v_node ? 'exception' and not (p_def -> 'nodes' ? coalesce(v_node ->> 'exception', ''))) then
          raise exception '"%" kural düğümünün bir dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
        if v_node ? 'wait_hours' and (jsonb_typeof(v_node -> 'wait_hours') <> 'number'
          or (v_node ->> 'wait_hours')::numeric not between 1 and 720) then
          raise exception '"%" kural düğümünde istisna bekleme süresi 1–720 saat olmalı', v_id using errcode = '22023';
        end if;
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
        end if;
        if v_node #> '{effect,leave_use,days}' is not null then
          perform private.flow_check_expr(v_node #> '{effect,leave_use,days}');
        end if;
      else
        raise exception '"%" düğümünün tipi bilinmiyor: %', v_id, coalesce(v_node ->> 'type', '(yok)')
          using errcode = '22023';
    end case;
    -- Salary is read for expressions only (decision 2026-12-17): a bare value is never kept or sent.
    for v_x in select value from jsonb_each(coalesce(v_node -> 'assign', '{}') || coalesce(v_node -> 'data', '{}'))
      union all select v_node -> 'to' where v_node ? 'to' loop
      if v_x ->> 'var' like 'secret.%' then
        raise exception '"%" düğümünde maaş değeri olduğu gibi kullanılamaz, yalnızca hesapta kullanılır', v_id
          using errcode = '22023';
      end if;
    end loop;
    if v_node ->> 'type' in ('compute', 'wait', 'notify', 'read') then
      v_next := v_node ->> 'next';
      if not (p_def -> 'nodes' ? coalesce(v_next, '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
    end if;
  end loop;
end
$$;

drop function public.leave_calendar(uuid, date, date);
drop function private.leave_calendar(uuid, date, date);
create function private.leave_calendar(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_id uuid, full_name text, from_date date, to_date date, half boolean, pending boolean, run_id uuid,
  start_time text, end_time text)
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
  select x.eid, x.nm, x.f, x.t, x.h, x.pend, x.rid, x.st, x.en
  from (
    select r.subject_employee_id as eid, e.first_name || ' ' || e.last_name as nm, r.id as rid,
      private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'from') as f,
      private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'to') as t,
      coalesce(private.flow_eval(n.node -> 'half', r.context) = 'true'::jsonb, false) as h,
      r.status <> 'completed' as pend,
      private.flow_eval(n.node -> 'start', r.context) #>> '{}' as st,
      private.flow_eval(n.node -> 'end', r.context) #>> '{}' as en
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
returns table (employee_id uuid, full_name text, from_date date, to_date date, half boolean, pending boolean, run_id uuid,
  start_time text, end_time text)
language sql stable security invoker set search_path = ''
as $$ select * from private.leave_calendar(p_tenant_id, p_from, p_to) $$;
revoke all on function private.leave_calendar(uuid, date, date), public.leave_calendar(uuid, date, date) from public, anon, authenticated;
grant execute on function private.leave_calendar(uuid, date, date), public.leave_calendar(uuid, date, date) to authenticated;

-- templates -----------------------------------------------------------------------------------------------------
update public.policy_templates set
  summary = 'Evlilik, yakın vefatı, babalık ve kişisel mazeret için ücretli izin sınırları.',
  body = replace(body, '## 3. Mevzuat', $b$## 3. Kişisel mazeret
Kişisel işler için tam gün, yarım gün ya da saatlik izin istenebilir. Saatler çalışanın çalışma takviminden sayılır ve aylık sınırı aşamaz.

## 4. Mevzuat$b$)
where key = 'excuse_leave';
update public.policy_template_parameters set value = '10',
  help = 'İş Kanunu ek madde 2 (7578 sayılı Kanunla değişik, 1 Mayıs 2026) 10 gün verir; sözleşmeniz daha fazlasını veriyorsa artırın.'
where template_key = 'excuse_leave' and code = 'M-03';
insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, value, sort) values
('excuse_leave', 'M-04', 'Kişisel mazeret izni', 'Mazeret izni',
 'Kişisel mazeret için bir ayda en fazla {value} ücretli izin kullanılabilir.',
 'Kanunda bir sayı yoktur, sınırı firma belirler. Örnek değer 9 saattir (varsayılan takvimde bir iş günü); 0 yazarsanız kişisel mazeret izni kapanır.', 'number', 'saat', '9', 4);
update public.flow_templates set
  summary = 'Evlilik, yakın vefatı, babalık ya da kişisel mazeret (tam gün, yarım gün, saatlik); sınırlar ve çakışma kontrol edilir, yöneticinin onayından sonra biter. Yıllık izin bakiyesinden düşmez.',
  definition = $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tur", "label": "İzin türü", "type": "list", "required": true, "options": ["Evlilik", "Yakın vefatı", "Babalık izni", "Kişisel mazeret (tam gün)", "Kişisel mazeret (yarım gün)", "Kişisel mazeret (saatlik)"]}, {"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}, {"key": "baslangic", "label": "Başlangıç saati", "type": "list", "required": true, "options": ["00:00", "00:30", "01:00", "01:30", "02:00", "02:30", "03:00", "03:30", "04:00", "04:30", "05:00", "05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30", "23:00", "23:30"], "show_if": {"op": "eq", "args": [{"var": "input.tur"}, "Kişisel mazeret (saatlik)"]}}, {"key": "bitis", "label": "Bitiş saati", "type": "list", "required": true, "options": ["00:30", "01:00", "01:30", "02:00", "02:30", "03:00", "03:30", "04:00", "04:30", "05:00", "05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00", "14:30", "15:00", "15:30", "16:00", "16:30", "17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30", "22:00", "22:30", "23:00", "23:30", "24:00"], "show_if": {"op": "eq", "args": [{"var": "input.tur"}, "Kişisel mazeret (saatlik)"]}}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "half": {"op": "eq", "args": [{"var": "input.tur"}, "Kişisel mazeret (yarım gün)"]}, "start": {"var": "input.baslangic"}, "end": {"var": "input.bitis"}, "group": {"op": "in", "args": [{"var": "input.tur"}, ["Kişisel mazeret (tam gün)", "Kişisel mazeret (yarım gün)", "Kişisel mazeret (saatlik)"]]}, "days_var": "gun", "hours_var": "saat", "fields": {"gun": "days", "tek": "single", "saat": "hours", "ay_saat": "month_hours", "cakisma": "overlap"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "TG", "label": "Yarım gün ve saatlik izin tek bir gün için istenir", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "in", "args": [{"var": "input.tur"}, ["Kişisel mazeret (yarım gün)", "Kişisel mazeret (saatlik)"]]}]}, {"var": "vars.tek"}]}}, {"id": "SA", "label": "Bitiş saati başlangıçtan sonra", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Kişisel mazeret (saatlik)"]}]}, {"op": "lt", "args": [{"var": "input.baslangic"}, {"var": "input.bitis"}]}]}}, {"id": "IG", "label": "Seçilen zamanda çalışma saati var", "ok": {"op": "gt", "args": [{"var": "vars.gun"}, 0]}}, {"id": "M-01", "label": "Evlilik izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Evlilik"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-01"}]}]}}, {"id": "M-02", "label": "Yakın vefatı izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Yakın vefatı"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-02"}]}]}}, {"id": "M-03", "label": "Babalık izni en fazla yönetmelikteki gün kadar", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.tur"}, "Babalık izni"]}]}, {"op": "lte", "args": [{"var": "vars.gun"}, {"param": "M-03"}]}]}}, {"id": "M-04", "label": "Kişisel mazeret izni ay içinde yönetmelikteki saati aşmaz", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "in", "args": [{"var": "input.tur"}, ["Kişisel mazeret (tam gün)", "Kişisel mazeret (yarım gün)", "Kişisel mazeret (saatlik)"]]}]}, {"op": "lte", "args": [{"op": "add", "args": [{"var": "vars.ay_saat"}, {"var": "vars.saat"}]}, {"param": "M-04"}]}]}}, {"id": "CK", "label": "Aynı zamanda başka mazeret izni talebi yok", "ok": {"op": "eq", "args": [{"var": "vars.cakisma"}, 0]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb
where key = 'excuse_leave';

update public.policy_templates set sort = sort + 1 where key in ('unpaid_leave', 'expense');
update public.flow_templates set sort = sort + 1 where key in ('unpaid_leave', 'expense');
insert into public.policy_templates (key, name, summary, body, sort) values
('maternity_leave', 'Analık İzni Yönetmeliği',
 'Doğum öncesi ve sonrası analık izninin süresi.',
 $body$## 1. Amaç
Bu yönetmelik, analık izninin süresini ve talebin nasıl yapılacağını belirler.

## 2. Süre
İş Kanunu madde 74'e göre doğumdan önce 8, doğumdan sonra 16 hafta izin kullanılır. Çoğul gebelikte doğumdan önceki süreye 2 hafta eklenir. Doğumdan önce kullanılamayan süre doğum sonrasına eklenir.

## 3. Kapsam
Analık izni yıllık izin bakiyesinden düşmez. Talepte yalnızca tarih istenir; rapor ve sağlık bilgisi yazılmaz.

## 4. Mevzuat
Süreler 7578 sayılı Kanunla değişen metne göredir (1 Mayıs 2026). Firma güncel mevzuatı kontrol eder; kanuni sürenin altına inilemez.$body$, 4);
insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, value, sort) values
('maternity_leave', 'A-01', 'Analık izni süresi', 'Analık izni',
 'Analık izni en fazla {value} kullanılabilir.',
 'İş Kanunu madde 74: doğumdan önce 8, sonra 16, toplam 24 hafta. Azaltmayın; sözleşmeniz daha fazlasını veriyorsa artırın.', 'number', 'hafta', '24', 1),
('maternity_leave', 'A-02', 'Çoğul gebelik eki', 'Analık izni',
 'Çoğul gebelikte bu süreye {value} eklenir.',
 'İş Kanunu madde 74: 2 hafta. Talepte çoğul gebelik sorulmaz; 24 haftayı aşan talep reddedilmez, yöneticinin onayına gider.', 'number', 'hafta', '2', 2);
insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('maternity_leave', 'Analık izni talebi',
 'Yalnızca tarih aralığı istenir, sağlık bilgisi sorulmaz; hafta sınırı ve çakışma kontrol edilir, yöneticinin onayından sonra biter. Yıllık izin bakiyesinden düşmez.',
 'maternity_leave', $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "days_var": "gun", "fields": {"gun": "days", "sure": "span", "cakisma": "overlap"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "A-01", "label": "Süre yönetmelikteki hafta sınırını aşmaz (çoğul gebelik eki dahil)", "ok": {"op": "lte", "args": [{"var": "vars.sure"}, {"op": "mul", "args": [7, {"op": "add", "args": [{"param": "A-01"}, {"param": "A-02"}]}]}]}}, {"id": "CK", "label": "Aynı tarihlerde başka analık izni talebi yok", "ok": {"op": "eq", "args": [{"var": "vars.cakisma"}, 0]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 4);
