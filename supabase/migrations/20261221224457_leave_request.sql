-- Annual leave request (Faz 4, F4.2; doc §10): working-day counting, balance check, the flow template and the
-- effect of an approved request.
-- * private.leave_work_days(tenant, person, from, to): days the person's work calendar works in the range;
--   a half-day holiday (arife) counts 0.5. Weekends and public holidays are not leave days.
-- * Flow read source "leave" ({range, half, days_var}): balance, pending (days of the person's other open requests
--   of the same flow, read from their days_var), days (a half day is 0.5 and needs a single date) and single.
--   Pending days are held against the balance so two open requests cannot both spend the same days.
-- * End node effect {"effect": {"leave_use": {"days": <expr>}}}: an approved end writes one 'used' ledger row.
-- * Template "annual_leave" (policy template annual_leave): date range + full/half day, rules (half day allowed L-05,
--   a single day for half day, at least one working day, enough balance), manager approval (48 business hours, escalates).
--   No exception route: a request above the balance is rejected. Overlapping requests are not checked yet.
-- * The editor keeps keys it does not know; the leave source and the effect are made by the template.

create function private.leave_work_days(p_tenant uuid, p_employee uuid, p_from date, p_to date)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.work_calendars := private.resolve_calendar(p_tenant,
    (select e.work_calendar_id from public.employees e where e.id = p_employee));
  v_day date := p_from;
  v_sum numeric := 0;
begin
  if p_to < p_from or p_to - p_from > 366 then
    raise exception 'İzin tarih aralığı geçersiz' using errcode = '22023';
  end if;
  while v_day <= p_to loop
    if jsonb_array_length(private.calendar_day_hours(p_tenant, v_cal, v_day)) > 0 then
      v_sum := v_sum + case when exists (select 1 from public.holidays h where h.day = v_day and h.half_day) then 0.5 else 1 end;
    end if;
    v_day := v_day + 1;
  end loop;
  return v_sum;
end
$$;
revoke all on function private.leave_work_days(uuid, uuid, date, date) from public, anon, authenticated;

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
    when 'leave' then array['balance', 'pending', 'days', 'single']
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
      select jsonb_build_object('balance', l.balance,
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

create or replace function private.flow_advance(p_run_id uuid, p_node text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_def jsonb;
  v_node jsonb;
  v_cur text := p_node;
  v_next text;
  v_out jsonb;
  v_x record;
  v_n int := 0;
  v_due timestamptz;
  v_viol jsonb;
  v_paused boolean;
begin
  select * into v_run from public.flow_runs where id = p_run_id for update;
  select v.definition into v_def from public.flow_versions v where v.id = v_run.flow_version_id;

  loop
    v_n := v_n + 1;
    -- Doc §8.4 "döngü sınırı": a loop without a wait cannot run forever.
    if v_n > 100 then
      raise exception 'Akış bekleme olmadan 100 adımı aştı' using errcode = '54000';
    end if;
    v_node := v_def -> 'nodes' -> v_cur;
    if v_node is null then
      raise exception 'Akışta "%" düğümü yok', v_cur using errcode = '22023';
    end if;
    v_run.seq := v_run.seq + 1;
    v_next := null;
    v_out := null;
    v_paused := false;

    case v_node ->> 'type'
      when 'compute' then
        v_out := '{}';
        for v_x in select key, value from jsonb_each(v_node -> 'assign') loop
          v_out := v_out || jsonb_build_object(v_x.key, private.flow_eval(v_x.value, v_run.context));
          v_run.context := jsonb_set(v_run.context, '{vars}',
            coalesce(v_run.context -> 'vars', '{}') || jsonb_build_object(v_x.key, v_out -> v_x.key));
        end loop;
        v_next := v_node ->> 'next';
      when 'condition' then
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          if private.flow_eval(v_x.value -> 'when', v_run.context) = 'true'::jsonb then
            v_next := v_x.value ->> 'next';
            exit;
          end if;
        end loop;
        v_next := coalesce(v_next, v_node ->> 'else');
        if v_next is null then
          raise exception '"%" koşul düğümünde uyan dal yok', v_cur using errcode = '22023';
        end if;
        v_out := jsonb_build_object('next', v_next);
      when 'notify' then
        insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
        values (v_run.tenant_id, v_run.id, v_run.id || ':' || v_run.seq, v_node ->> 'channel',
          v_node ->> 'template', private.flow_eval(v_node -> 'to', v_run.context),
          coalesce((select jsonb_object_agg(d.key, private.flow_eval(d.value, v_run.context))
            from jsonb_each(coalesce(v_node -> 'data', '{}')) d), '{}'))
        on conflict (idempotency_key) do nothing;
        v_out := jsonb_build_object('channel', v_node ->> 'channel', 'template', v_node ->> 'template');
        v_next := v_node ->> 'next';
      when 'wait' then
        v_due := case when v_node ? 'seconds'
          then now() + make_interval(secs => private.flow_num(private.flow_eval(v_node -> 'seconds', v_run.context)))
          else (private.flow_eval(v_node -> 'until', v_run.context) #>> '{}')::timestamptz end;
        if v_due is null then
          raise exception '"%" bekleme düğümünün zamanı boş', v_cur using errcode = '22023';
        end if;
        insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
        values (v_run.tenant_id, v_run.id, v_cur, v_run.seq, v_due)
        on conflict (run_id, step_seq) do nothing;
        v_out := jsonb_build_object('due_at', v_due);
      when 'read' then
        v_out := private.flow_read(v_run, v_node);
        if v_node ->> 'source' = 'salary' then
          v_run.context := jsonb_set(v_run.context, '{secret}', coalesce(v_run.context -> 'secret', '{}') || v_out);
          v_out := jsonb_build_object('source', 'salary', 'fields', (select jsonb_agg(k) from jsonb_object_keys(v_out) k));
        else
          v_run.context := jsonb_set(v_run.context, '{vars}', coalesce(v_run.context -> 'vars', '{}') || v_out);
        end if;
        v_next := v_node ->> 'next';
      when 'approval' then
        v_out := private.flow_open_approval(v_run, v_cur, v_node);
      when 'rules' then
        v_viol := private.flow_violations(v_run.context, v_node);
        v_out := jsonb_build_object('violations', v_viol);
        if jsonb_array_length(v_viol) = 0 then
          v_next := v_node ->> 'pass';
        else
          v_run.context := jsonb_set(v_run.context, '{vars}',
            coalesce(v_run.context -> 'vars', '{}') || jsonb_build_object('violations', v_viol));
          if v_node ? 'exception' and private.flow_exception_allowed(v_node, v_viol) then
            perform private.flow_open_exception(v_run, v_cur, v_node, v_viol);
            v_paused := true;
          else
            perform private.notify_employee(v_run.tenant_id, v_run.subject_employee_id, 'rules_rejected', v_run.id,
              jsonb_build_object('violations', v_viol));
            v_next := v_node ->> 'reject';
          end if;
        end if;
      when 'end' then
        v_out := jsonb_build_object('outcome', v_node ->> 'outcome');
        -- Effect of an approved leave request: the days leave the balance (one entry per run).
        if v_node ->> 'outcome' = 'approved' and v_node #> '{effect,leave_use,days}' is not null
          and v_run.subject_employee_id is not null then
          insert into public.leave_entries (tenant_id, employee_id, kind, days, run_id)
          select v_run.tenant_id, v_run.subject_employee_id, 'used', -d.n, v_run.id
          from (select private.flow_num(private.flow_eval(v_node #> '{effect,leave_use,days}', v_run.context)) as n) d
          where d.n > 0
          on conflict do nothing;
        end if;
      else
        raise exception '"%" düğümünün tipi bilinmiyor', v_cur using errcode = '22023';
    end case;

    insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
    values (v_run.id, v_run.tenant_id, v_run.seq, v_cur, v_node ->> 'type', v_out);

    if v_node ->> 'type' in ('wait', 'approval', 'end') or v_paused then
      v_run.context := v_run.context - 'secret';
    end if;
    if v_node ->> 'type' in ('wait', 'approval') or v_paused then
      update public.flow_runs set status = 'waiting', current_node = v_cur, context = v_run.context,
        seq = v_run.seq
      where id = v_run.id;
      return;
    elsif v_node ->> 'type' = 'end' then
      update public.flow_runs set status = 'completed', outcome = v_node ->> 'outcome', current_node = v_cur,
        context = v_run.context, seq = v_run.seq, ended_at = now()
      where id = v_run.id;
      return;
    end if;
    v_cur := v_next;
  end loop;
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

insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort) values
('annual_leave', 'Yıllık izin talebi',
 'Tarih aralığı ve tam ya da yarım gün; iş günü sayılır, bakiye kontrol edilir, yöneticinin onayından sonra bakiyeden düşer.',
 'annual_leave', $tpl${"start": "oku", "form": {"duplicate_minutes": 1, "fields": [{"key": "tarih", "label": "İzin tarihleri", "type": "date_range", "required": true}, {"key": "sure", "label": "Süre", "type": "list", "required": true, "options": ["Tam gün", "Yarım gün"]}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "half": {"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}, "days_var": "gun", "fields": {"bakiye": "balance", "bekleyen": "pending", "gun": "days", "tek": "single"}, "next": "kural"}, "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [{"id": "L-05", "label": "Yarım gün izin açık", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}]}, {"param": "L-05"}]}}, {"id": "YG", "label": "Yarım gün tek bir gün için istenir", "ok": {"op": "or", "args": [{"op": "not", "args": [{"op": "eq", "args": [{"var": "input.sure"}, "Yarım gün"]}]}, {"var": "vars.tek"}]}}, {"id": "IG", "label": "Seçilen tarihlerde iş günü var", "ok": {"op": "gt", "args": [{"var": "vars.gun"}, 0]}}, {"id": "BK", "label": "Kalan izin yeterli", "ok": {"op": "gte", "args": [{"op": "sub", "args": [{"var": "vars.bakiye"}, {"var": "vars.bekleyen"}]}, {"var": "vars.gun"}]}}]}, "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved", "effect": {"leave_use": {"days": {"var": "vars.gun"}}}}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 2)
on conflict (key) do nothing;
