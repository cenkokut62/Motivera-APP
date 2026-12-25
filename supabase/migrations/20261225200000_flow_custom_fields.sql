-- The firm's own card fields in flow conditions (doc §4, §8.2): a read step with source "custom" names fields by
-- id. A field outside the person's organization or department reads empty. A field a published flow uses cannot
-- be deleted.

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
      if not (select payroll_data_enabled from public.tenants where id = p_run.tenant_id)
        and p_node ->> 'optional' is distinct from 'true' then
        raise exception 'Ücret ve banka bilgileri kapalı, maaş okunamaz' using errcode = '22023';
      end if;
      select jsonb_build_object('net', private.unseal(s.tenant_id, s.net)::numeric,
          'gross', private.unseal(s.tenant_id, s.gross)::numeric, 'currency', s.currency, 'pay_type', s.pay_type,
          'valid_from', s.valid_from)
      into v_row
      from private.employee_salaries s
      where s.employee_id = p_run.subject_employee_id and s.valid_from <= current_date
        and (select payroll_data_enabled from public.tenants where id = p_run.tenant_id)
      order by s.valid_from desc
      limit 1;
    when 'discipline' then
      v_n := private.flow_num(private.flow_eval(p_node -> 'since_months', p_run.context));
      select jsonb_build_object('count', count(*), 'last_issued_on', max(d.issued_on))
      into v_row
      from public.employee_discipline d
      where d.employee_id = p_run.subject_employee_id
        and d.issued_on > current_date - make_interval(months => v_n::int);
    when 'custom' then
      select coalesce(jsonb_object_agg(f.id, (coalesce(e.custom, '{}') || coalesce(p.custom, '{}')) -> f.id::text), '{}')
      into v_row
      from public.employees e
      left join public.employee_personal p on p.employee_id = e.id
      left join public.positions pos on pos.id = e.position_id
      left join public.departments d on d.id = pos.department_id
      join public.custom_fields f on f.tenant_id = e.tenant_id
        and (f.department_id is null or f.department_id = d.id)
        and (f.organization_id is null or f.organization_id = d.organization_id)
      where e.id = p_run.subject_employee_id;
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
    when 'advance' then
      -- Open records and requests still on their way to one. The lock makes a second request filed at the same
      -- moment wait for the first, so it sees it.
      perform pg_advisory_xact_lock(hashtextextended('advance:' || p_run.subject_employee_id::text, 0));
      select jsonb_build_object('open',
        (select count(*) from public.advances a
          where a.employee_id = p_run.subject_employee_id and a.kind = 'salary' and a.status in ('approved', 'paid'))
        + (select count(*) from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
            and r.status in ('running', 'waiting') and jsonb_path_exists(v.definition, '$.nodes.*.effect.advance ? (!exists(@.kind) || @.kind == "salary")')))
      into v_row;
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
end
$$;

create or replace function private.flow_validate_nodes(p_def jsonb)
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
        if v_node ->> 'channel' = 'app' then
          if jsonb_typeof(v_node -> 'recipients') is distinct from 'array'
            or jsonb_array_length(v_node -> 'recipients') not between 1 and 10 then
            raise exception '"%" bildirim düğümünde 1 ile 10 arası alıcı seçimi olmalı', v_id using errcode = '22023';
          end if;
          for v_x in select value from jsonb_array_elements(v_node -> 'recipients') loop
            if coalesce(v_x ->> 'kind', '') not in ('subject', 'manager', 'department_head', 'role', 'position', 'person')
              or (v_x ->> 'kind' in ('role', 'position', 'person')
                and coalesce(v_x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
              raise exception '"%" bildirim düğümünde alıcı seçilmemiş', v_id using errcode = '22023';
            end if;
          end loop;
          -- Plain text the firm writes: no values are filled in, so nothing personal gets in by itself.
          if jsonb_typeof(v_node -> 'title') is distinct from 'string'
            or length(btrim(v_node ->> 'title')) not between 1 and 80
            or jsonb_typeof(coalesce(v_node -> 'text', '""')) <> 'string'
            or length(coalesce(v_node ->> 'text', '')) > 300 then
            raise exception '"%" bildirim düğümünde başlık 1–80, metin en çok 300 karakter olmalı', v_id
              using errcode = '22023';
          end if;
        elsif coalesce(v_node ->> 'channel', '') not in ('email', 'sms', 'push', 'webhook')
          or coalesce(v_node ->> 'template', '') = '' or not (v_node ? 'to') then
          raise exception '"%" bildirim düğümünde kanal, şablon veya alıcı eksik', v_id using errcode = '22023';
        end if;
        if v_node ? 'to' then
          perform private.flow_check_expr(v_node -> 'to');
        end if;
        for v_x in select value from jsonb_each(coalesce(v_node -> 'data', '{}')) loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'read' then
        if jsonb_typeof(v_node -> 'fields') <> 'object' or v_node -> 'fields' = '{}'::jsonb then
          raise exception '"%" veri okuma düğümünde alan yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'fields') loop
          if not coalesce(case when v_node ->> 'source' = 'custom' then v_x #>> '{}' ~ '^[0-9a-f-]{36}$'
              else v_x #>> '{}' = any (private.flow_read_fields(v_node ->> 'source')) end, false) then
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
          if coalesce(v_x ->> 'kind', '') not in ('manager', 'top_manager', 'department_head', 'role', 'position', 'person') then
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

create function private.keep_used_custom_field()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_flow text;
begin
  -- A firm being deleted takes its flows with it.
  select f.name into v_flow from public.flow_versions v join public.flows f on f.id = v.flow_id
  where v.tenant_id = old.tenant_id and v.status = 'published' and v.definition::text like '%"' || old.id || '"%'
    and exists (select 1 from public.tenants t where t.id = old.tenant_id)
  limit 1;
  if v_flow is not null then
    raise exception 'Bu alan "%" akışında kullanılıyor. Önce akıştan çıkarıp yeniden yayınlayın.', v_flow
      using errcode = '23503';
  end if;
  return old;
end
$$;
revoke all on function private.keep_used_custom_field() from public, anon, authenticated;
create trigger keep_used_custom_field before delete on public.custom_fields
  for each row execute function private.keep_used_custom_field();
