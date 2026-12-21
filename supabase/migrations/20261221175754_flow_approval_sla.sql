-- Approval deadlines (Faz 2, PR F2.4b; doc §8.2 SLA, eskalasyon).
-- Decisions 2026-12-21:
-- * An approval node may carry "sla": {"hours": n, "mode": "business" | "calendar"} (default business)
--   and "on_timeout": "escalate" (default) | "approve" | "reject" | "remind".
-- * Business hours follow the APPROVER's work calendar (their card, else the firm's default, else the
--   built-in Monday–Friday 09:00–18:00): calendar exceptions win over public holidays, an arife
--   (half-day holiday) ends work at 13:00, a lunch break is not counted.
-- * Escalation replaces the late approval with the next person up (deputy rules of F2.4a apply) and
--   starts a new deadline; with nobody above, or after 5 levels, the run fails and the owner is told.
--   "approve" / "reject" decide for the system (the history says auto); "remind" reminds once.
-- * pg_cron runs private.flow_approval_tick() every minute.

alter table public.flow_approvals
  add column due_at timestamptz,
  add column level int not null default 0,
  add column auto boolean not null default false,
  add column attempts int not null default 0;
alter table public.flow_approvals drop constraint flow_approvals_status_check;
alter table public.flow_approvals add constraint flow_approvals_status_check
  check (status in ('pending', 'approved', 'rejected', 'cancelled', 'escalated'));
create index flow_approvals_due on public.flow_approvals (due_at) where status = 'pending' and due_at is not null;

-- When p_seconds of work, counted in the employee's calendar, are used up from p_from.
-- shortcut: scans 120 days ahead, then falls back to plain clock time; fine for deadlines of days.
create function private.work_due(p_tenant uuid, p_employee uuid, p_from timestamptz, p_seconds numeric)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cal public.work_calendars;
  v_week jsonb;
  v_tz text;
  v_day date;
  v_last date;
  v_left numeric := p_seconds;
  v_hours jsonb;
  v_ex public.calendar_exceptions;
  v_hol public.holidays;
  v_iv jsonb;
  v_a timestamptz;
  v_b timestamptz;
  v_from timestamptz;
  v_avail numeric;
begin
  select c.* into v_cal from public.work_calendars c
  where c.tenant_id = p_tenant
    and c.id = (select e.work_calendar_id from public.employees e where e.id = p_employee);
  if v_cal.id is null then
    select c.* into v_cal from public.work_calendars c where c.tenant_id = p_tenant and c.is_default;
  end if;
  v_week := coalesce(v_cal.week, '{"1": [["09:00", "18:00"]], "2": [["09:00", "18:00"]], "3": [["09:00", "18:00"]],
    "4": [["09:00", "18:00"]], "5": [["09:00", "18:00"]]}'::jsonb);
  v_tz := coalesce(v_cal.timezone, 'Europe/Istanbul');
  v_day := (p_from at time zone v_tz)::date;
  v_last := v_day + 120;
  while v_day <= v_last loop
    select x.* into v_ex from public.calendar_exceptions x
    where x.tenant_id = p_tenant and x.day = v_day and (x.calendar_id = v_cal.id or x.calendar_id is null)
    order by x.calendar_id is null
    limit 1;
    if found then
      v_hours := v_ex.hours;
    else
      v_hours := v_week -> extract(isodow from v_day)::int::text;
      select h.* into v_hol from public.holidays h where h.day = v_day;
      if found then
        if v_hol.half_day then
          v_hours := (select jsonb_agg(jsonb_build_array(i ->> 0, least(i ->> 1, '13:00')))
            from jsonb_array_elements(coalesce(v_hours, '[]')) i where (i ->> 0) < '13:00');
        else
          v_hours := null;
        end if;
      end if;
    end if;
    for v_iv in select value from jsonb_array_elements(coalesce(v_hours, '[]')) loop
      v_a := (v_day + (v_iv ->> 0)::time) at time zone v_tz;
      v_b := (v_day + (v_iv ->> 1)::time) at time zone v_tz;
      v_from := greatest(v_a, p_from);
      if v_from >= v_b then
        continue;
      end if;
      v_avail := extract(epoch from v_b - v_from);
      if v_left <= v_avail then
        return v_from + make_interval(secs => v_left::double precision);
      end if;
      v_left := v_left - v_avail;
    end loop;
    v_day := v_day + 1;
  end loop;
  return p_from + make_interval(secs => p_seconds::double precision);
end
$$;

-- The deadline of an approver's turn that starts at p_from; null when the node has no sla.
create function private.flow_approval_due(p_node jsonb, p_tenant uuid, p_employee uuid, p_from timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not (p_node ? 'sla') then null
    when coalesce(p_node -> 'sla' ->> 'mode', 'business') = 'calendar'
      then p_from + make_interval(secs => ((p_node -> 'sla' ->> 'hours')::numeric * 3600)::double precision)
    else private.work_due(p_tenant, p_employee, p_from, (p_node -> 'sla' ->> 'hours')::numeric * 3600)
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
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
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

create or replace function private.flow_open_approval(p_run public.flow_runs, p_node_id text, p_node jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := private.flow_approvers(p_run, p_node);
  v_id uuid;
begin
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception '"%" onay düğümünde onaylayıcı bulunamadı', p_node_id using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, due_at)
    values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, v_id,
      private.flow_approval_due(p_node, p_run.tenant_id, v_id, now()));
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (p_run.tenant_id, p_run.id, p_run.id || ':' || p_run.seq || ':approval:' || v_id, 'email',
      'approval_requested', jsonb_build_object('employee_id', v_id), jsonb_build_object('run_id', p_run.id))
    on conflict (idempotency_key) do nothing;
  end loop;
  return jsonb_build_object('approvers', to_jsonb(v_ids), 'quorum', coalesce(p_node ->> 'quorum', 'any'));
end
$$;

-- The decision itself (after the caller is known): used by people (decide_approval) and by the deadline.
create function private.flow_apply_decision(p_approval_id uuid, p_approve boolean, p_comment text, p_auto boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_final text;
begin
  select * into v_a from public.flow_approvals where id = p_approval_id for update;
  if v_a.status <> 'pending' then
    raise exception 'Bu onay zaten verildi' using errcode = '22023';
  end if;
  select * into v_run from public.flow_runs where id = v_a.run_id for update;
  if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
    raise exception 'Bu talep artık onay beklemiyor' using errcode = '22023';
  end if;
  update public.flow_approvals
  set status = case when p_approve then 'approved' else 'rejected' end, comment = p_comment,
    decided_at = now(), auto = p_auto, due_at = null
  where id = v_a.id;
  select v.definition -> 'nodes' -> v_a.node_id into v_node
  from public.flow_versions v where v.id = v_run.flow_version_id;
  v_final := case
    when not p_approve then 'rejected'
    when coalesce(v_node ->> 'quorum', 'any') = 'any' then 'approved'
    when exists (select 1 from public.flow_approvals x
      where x.run_id = v_a.run_id and x.step_seq = v_a.step_seq and x.status = 'pending') then null
    else 'approved' end;
  if v_final is null then
    return 'pending';
  end if;
  update public.flow_approvals set status = 'cancelled', due_at = null
  where run_id = v_a.run_id and step_seq = v_a.step_seq and status = 'pending';
  insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
  values (v_run.id, v_run.tenant_id, v_run.seq + 1, v_a.node_id, 'approval_decision',
    jsonb_build_object('decision', v_final) || case when p_auto then '{"auto": true}'::jsonb else '{}'::jsonb end);
  update public.flow_runs set seq = seq + 1, status = 'running' where id = v_run.id;
  perform private.flow_advance(v_run.id, v_node ->> v_final);
  return v_final;
end
$$;

create or replace function private.decide_approval(p_approval_id uuid, p_approve boolean, p_comment text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into v_a from public.flow_approvals where id = p_approval_id for update;
  if v_a.id is null or not exists (
    select 1 from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    where e.id = v_a.approver_employee_id and e.user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(v_comment) > 500 then
    raise exception 'Açıklama en fazla 500 karakter olabilir' using errcode = '22023';
  end if;
  return private.flow_apply_decision(p_approval_id, p_approve, v_comment, false);
end
$$;

create function private.flow_fail(p_run uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  update public.flow_runs set status = 'failed', error = p_error, ended_at = now()
  where id = p_run and status in ('running', 'waiting')
  returning tenant_id into v_tenant;
  if v_tenant is null then
    return;
  end if;
  update public.flow_approvals set status = 'cancelled', due_at = null where run_id = p_run and status = 'pending';
  insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient)
  values (v_tenant, p_run, p_run || ':failed', 'email', 'flow_failed', '{"tenant_owner": true}')
  on conflict (idempotency_key) do nothing;
end
$$;

-- pg_cron, every minute: approvals past their deadline (doc §8.2). Each in its own subtransaction;
-- a failing one is retried after 5 minutes and after the fifth failure the run stops as failed.
create function private.flow_approval_tick(p_limit int default 100)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_act text;
  v_new uuid;
  v_done int := 0;
  v_attempts int;
begin
  for v_a in
    select a.* from public.flow_approvals a
    join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
    where a.status = 'pending' and a.due_at <= now()
    order by a.due_at
    limit p_limit
    for update of a skip locked
  loop
    begin
      select * into v_run from public.flow_runs where id = v_a.run_id for update;
      if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
        update public.flow_approvals set status = 'cancelled', due_at = null where id = v_a.id;
      else
        select v.definition -> 'nodes' -> v_a.node_id into v_node
        from public.flow_versions v where v.id = v_run.flow_version_id;
        v_act := coalesce(v_node ->> 'on_timeout', 'escalate');
        if v_act = 'remind' then
          insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
          values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':remind:' || v_a.approver_employee_id,
            'email', 'approval_reminder', jsonb_build_object('employee_id', v_a.approver_employee_id),
            jsonb_build_object('run_id', v_a.run_id))
          on conflict (idempotency_key) do nothing;
          update public.flow_approvals set due_at = null where id = v_a.id;
        elsif v_act in ('approve', 'reject') then
          perform private.flow_apply_decision(v_a.id, v_act = 'approve', null, true);
        else
          v_new := case when v_a.level >= 5 then null
            else private.flow_substitute(private.flow_upper(v_a.approver_employee_id), v_run.subject_employee_id) end;
          if v_new is null then
            perform private.flow_fail(v_a.run_id, 'Onay süresi doldu ve üstte onaylayıcı yok');
          else
            update public.flow_approvals set status = 'escalated', due_at = null where id = v_a.id;
            -- Someone already asked in this step (the upper is among the approvers) is not asked twice.
            if not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
              and x.step_seq = v_a.step_seq and x.approver_employee_id = v_new) then
              insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level, due_at)
              values (v_a.tenant_id, v_a.run_id, v_a.step_seq, v_a.node_id, v_new, v_a.level + 1,
                private.flow_approval_due(v_node, v_a.tenant_id, v_new, now()));
              insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
              values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':approval:' || v_new, 'email',
                'approval_requested', jsonb_build_object('employee_id', v_new), jsonb_build_object('run_id', v_a.run_id))
              on conflict (idempotency_key) do nothing;
            elsif not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
              and x.step_seq = v_a.step_seq and x.status = 'pending') then
              perform private.flow_fail(v_a.run_id, 'Onay süresi doldu ve bekleyen onaylayıcı kalmadı');
            end if;
          end if;
        end if;
      end if;
      v_done := v_done + 1;
    exception when others then
      update public.flow_approvals set attempts = attempts + 1, due_at = now() + interval '5 minutes'
      where id = v_a.id returning attempts into v_attempts;
      if v_attempts >= 5 then
        perform private.flow_fail(v_a.run_id, left(sqlstate || ' ' || sqlerrm, 500));
      end if;
    end;
  end loop;
  return v_done;
end
$$;

revoke all on function private.work_due(uuid, uuid, timestamptz, numeric),
  private.flow_approval_due(jsonb, uuid, uuid, timestamptz),
  private.flow_apply_decision(uuid, boolean, text, boolean), private.flow_fail(uuid, text),
  private.flow_approval_tick(int) from public, anon, authenticated;

select cron.schedule('flow-approval-tick', '* * * * *', 'select private.flow_approval_tick()');
