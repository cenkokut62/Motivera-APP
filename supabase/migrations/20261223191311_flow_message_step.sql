-- Flow step "Bildirim gönder" (doc §8.4, §12): the firm picks who hears about it and writes the words. In-app
-- notification plus push; the lock screen shows only the name of the request type, because the text is free text.
-- Also: whoever made a request hears its outcome even when no approval step decided it.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed'));

/** The people one choice in a step stands for, as they are: approvals look for a stand-in themselves. */
create function private.flow_people(p_run public.flow_runs, p_sel jsonb)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_subject uuid := p_run.subject_employee_id;
begin
  return case p_sel ->> 'kind'
    when 'subject' then array[v_subject]
    when 'manager' then array[private.flow_upper(v_subject)]
    when 'department_head' then array(
      select d.manager_employee_id from public.employees e
      join public.positions p on p.id = e.position_id
      join public.departments d on d.id = p.department_id
      where e.id = v_subject)
    when 'position' then array(
      select e.id from public.employees e
      where e.tenant_id = p_run.tenant_id and e.position_id = (p_sel ->> 'id')::uuid)
    when 'person' then array(
      select e.id from public.employees e
      where e.tenant_id = p_run.tenant_id and e.id = (p_sel ->> 'id')::uuid)
    else array(
      select distinct e.id from public.role_assignments ra
      join public.employees e on e.user_id = ra.user_id and e.tenant_id = ra.tenant_id
      where ra.tenant_id = p_run.tenant_id and ra.role_id = (p_sel ->> 'id')::uuid
        and (ra.scope_type = 'tenant' or exists (
          select 1 from public.employees s
          join public.positions p on p.id = s.position_id
          left join public.teams tm on tm.id = p.team_id
          where s.id = v_subject and case ra.scope_type
            when 'organization' then s.organization_id = ra.scope_id
            when 'location' then coalesce(s.location_id, p.location_id) = ra.scope_id
            when 'department' then ra.scope_id in (p.department_id, tm.department_id)
            when 'team' then p.team_id = ra.scope_id
            when 'own_team' then e.id in (select private.flow_ancestors(s.id))
            else false end)))
  end;
end
$$;

create or replace function private.flow_approvers(p_run public.flow_runs, p_node jsonb)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sel jsonb;
  v_raw uuid[];
  v_all uuid[] := '{}';
  v_id uuid;
  v_who uuid;
  v_subject uuid := p_run.subject_employee_id;
begin
  for v_sel in select value from jsonb_array_elements(p_node -> 'approvers') loop
    v_raw := private.flow_people(p_run, v_sel);
    foreach v_id in array coalesce(v_raw, '{}') loop
      v_who := private.flow_substitute(v_id, v_subject);
      if v_who is not null and not v_who = any (v_all) then
        v_all := v_all || v_who;
      end if;
    end loop;
  end loop;
  return v_all;
end
$$;

/** Writes the step's message to everyone it names, once per person. Nobody found is not an error: it only informs. */
create function private.flow_send_message(p_run public.flow_runs, p_node jsonb)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_n int := 0;
begin
  for v_id in
    select distinct e.id from jsonb_array_elements(p_node -> 'recipients') s
    cross join lateral unnest(private.flow_people(p_run, s.value)) p(id)
    join public.employees e on e.id = p.id and e.tenant_id = p_run.tenant_id and e.status <> 'left'
  loop
    perform private.notify_employee(p_run.tenant_id, v_id, 'flow_message', p_run.id, jsonb_strip_nulls(
      jsonb_build_object('heading', btrim(p_node ->> 'title'), 'text', nullif(btrim(p_node ->> 'text'), ''),
        'own', case when v_id = p_run.subject_employee_id then true end)));
    v_n := v_n + 1;
  end loop;
  return v_n;
end
$$;

/** Tells the requester how it ended, unless an approval, a failed rule or their own "vazgeç" already did. */
create function private.flow_tell_outcome(p_run public.flow_runs, p_outcome text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.notifications n
      where n.run_id = p_run.id and n.employee_id = p_run.subject_employee_id
        and (n.kind = 'approval_decided' and (p_outcome = 'completed' or n.data ->> 'decision' = p_outcome)
          or n.kind = 'rules_rejected' and p_outcome <> 'approved'))
    or (p_outcome = 'rejected' and exists (select 1 from public.flow_exceptions x
      where x.run_id = p_run.id and x.status = 'declined')) then
    return;
  end if;
  perform private.notify_employee(p_run.tenant_id, p_run.subject_employee_id,
    case when p_outcome = 'completed' then 'request_completed' else 'approval_decided' end, p_run.id,
    case when p_outcome = 'completed' then '{}'::jsonb else jsonb_build_object('decision', p_outcome) end);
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
        if v_node ->> 'channel' = 'app' then
          v_out := jsonb_build_object('channel', 'app', 'count', private.flow_send_message(v_run, v_node));
        else
          insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
          values (v_run.tenant_id, v_run.id, v_run.id || ':' || v_run.seq, v_node ->> 'channel',
            v_node ->> 'template', private.flow_eval(v_node -> 'to', v_run.context),
            coalesce((select jsonb_object_agg(d.key, private.flow_eval(d.value, v_run.context))
              from jsonb_each(coalesce(v_node -> 'data', '{}')) d), '{}'))
          on conflict (idempotency_key) do nothing;
          v_out := jsonb_build_object('channel', v_node ->> 'channel', 'template', v_node ->> 'template');
        end if;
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
        perform private.flow_tell_outcome(v_run, v_node ->> 'outcome');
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

revoke all on function private.flow_people(public.flow_runs, jsonb), private.flow_send_message(public.flow_runs, jsonb),
  private.flow_tell_outcome(public.flow_runs, text) from public, anon, authenticated;
