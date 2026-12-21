-- Rule checks and exception requests (Faz 2, PR F2.6; doc §8.3).
-- Decisions 2026-12-21:
-- * Node {"type":"rules","checks":[{"id","label","ok":<expr true when satisfied>,"detail":<expr shown to the
--   requester>,"exception":bool}],"pass":"<node>","reject":"<node>","exception":"<node>"(optional),
--   "wait_hours":48}.
-- * All checks satisfied: go to pass. Otherwise, if the node has an exception branch and every failed check
--   allows exceptions, the request waits and the requester chooses: ask for an exception with a reason
--   (5-500 characters) or give up. No answer within wait_hours rejects it. Any other violation goes to reject
--   at once and the requester is told which rule failed with which value.
-- * The exception chain is made of ordinary approval nodes after the exception branch (the flow editor
--   draws it later); the approvers see the reason (vars.exception_reason).
-- * The firm turns exceptions on or off per flow by having an exception branch or not.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected'));

create table public.flow_exceptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  step_seq int not null,
  node_id text not null,
  employee_id uuid not null,
  violations jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'requested', 'declined', 'expired')),
  reason text check (length(reason) between 5 and 500),
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  unique (run_id, step_seq)
);
create index flow_exceptions_employee on public.flow_exceptions (employee_id, tenant_id);
create index flow_exceptions_tenant on public.flow_exceptions (tenant_id);
create index flow_exceptions_due on public.flow_exceptions (due_at) where status = 'pending';

alter table public.flow_exceptions enable row level security;
revoke all on public.flow_exceptions from anon, authenticated;
grant select on public.flow_exceptions to authenticated;
create policy flow_exceptions_select on public.flow_exceptions for select to authenticated
  using (private.is_my_employee(employee_id));

-- Failed checks as [{id, label, detail}].
create function private.flow_violations(p_ctx jsonb, p_node jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c ->> 'id', 'label', c ->> 'label',
    'detail', case when c ? 'detail' then private.flow_eval(c -> 'detail', p_ctx) end)) order by o), '[]')
  from jsonb_array_elements(p_node -> 'checks') with ordinality t(c, o)
  where private.flow_eval(c -> 'ok', p_ctx) is distinct from 'true'::jsonb
$$;

create function private.flow_exception_allowed(p_node jsonb, p_viol jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (select 1 from jsonb_array_elements(p_viol) v
    where not coalesce((select (c ->> 'exception')::boolean from jsonb_array_elements(p_node -> 'checks') c
      where c ->> 'id' = v ->> 'id'), false))
$$;

create function private.flow_open_exception(p_run public.flow_runs, p_node_id text, p_node jsonb, p_viol jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.flow_exceptions (tenant_id, run_id, step_seq, node_id, employee_id, violations, due_at)
  values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, p_run.subject_employee_id, p_viol,
    now() + make_interval(hours => coalesce((p_node ->> 'wait_hours')::numeric, 48)::int));
  perform private.notify_employee(p_run.tenant_id, p_run.subject_employee_id, 'exception_offered', p_run.id,
    jsonb_build_object('violations', p_viol));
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

create or replace function private.my_approvals(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, requested_at timestamptz, input jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.run_id, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), ''), a.created_at,
    r.context -> 'input' || coalesce(jsonb_build_object('exception_reason', r.context -> 'vars' -> 'exception_reason'), '{}')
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

-- The caller's requests that wait for their choice.
create function private.my_exceptions(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, violations jsonb, due_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.id, x.run_id, f.name, x.violations, x.due_at
  from public.flow_exceptions x
  join public.employees me on me.id = x.employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = x.tenant_id and t.status in ('trial', 'active')
  join public.flow_runs r on r.id = x.run_id and r.status = 'waiting' and r.current_node = x.node_id and r.seq = x.step_seq
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  where x.tenant_id = p_tenant_id and x.status = 'pending'
  order by x.created_at
$$;

-- Asks for the exception (with a reason) or gives up; the run continues in the same transaction.
create function private.answer_exception(p_id uuid, p_request boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_x public.flow_exceptions;
  v_run public.flow_runs;
  v_node jsonb;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  select x.* into v_x from public.flow_exceptions x
  join public.employees e on e.id = x.employee_id and e.user_id = (select auth.uid())
  join public.tenants t on t.id = x.tenant_id and t.status in ('trial', 'active')
  where x.id = p_id and x.status = 'pending'
  for update of x;
  if v_x.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_run from public.flow_runs where id = v_x.run_id for update;
  if v_run.status <> 'waiting' or v_run.current_node <> v_x.node_id or v_run.seq <> v_x.step_seq then
    update public.flow_exceptions set status = 'expired', decided_at = now() where id = v_x.id;
    raise exception 'Bu talep artık bekleme durumunda değil' using errcode = '22023';
  end if;
  if p_request and length(v_reason) not between 5 and 500 then
    raise exception 'Gerekçe 5 ile 500 karakter arasında olmalı' using errcode = '22023';
  end if;
  select v.definition -> 'nodes' -> v_x.node_id into v_node from public.flow_versions v where v.id = v_run.flow_version_id;
  update public.flow_exceptions set status = case when p_request then 'requested' else 'declined' end,
    reason = case when p_request then v_reason end, decided_at = now()
  where id = v_x.id;
  if p_request then
    update public.flow_runs set status = 'running',
      context = jsonb_set(context, '{vars}', coalesce(context -> 'vars', '{}') || jsonb_build_object('exception_reason', v_reason))
    where id = v_run.id;
    perform private.flow_advance(v_run.id, v_node ->> 'exception');
  else
    update public.flow_runs set status = 'running' where id = v_run.id;
    perform private.flow_advance(v_run.id, v_node ->> 'reject');
  end if;
end
$$;

-- No answer in time: the request is rejected through the node's reject branch.
create function private.flow_exception_tick(p_limit int default 50)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_x public.flow_exceptions;
  v_run public.flow_runs;
  v_node jsonb;
  v_done int := 0;
begin
  for v_x in
    select x.* from public.flow_exceptions x
    join public.tenants t on t.id = x.tenant_id and t.status in ('trial', 'active')
    where x.status = 'pending' and x.due_at <= now()
    order by x.due_at
    limit p_limit
    for update of x skip locked
  loop
    begin
      select * into v_run from public.flow_runs where id = v_x.run_id for update;
      update public.flow_exceptions set status = 'expired', decided_at = now() where id = v_x.id;
      if v_run.status = 'waiting' and v_run.current_node = v_x.node_id and v_run.seq = v_x.step_seq then
        select v.definition -> 'nodes' -> v_x.node_id into v_node from public.flow_versions v where v.id = v_run.flow_version_id;
        update public.flow_runs set status = 'running' where id = v_run.id;
        perform private.notify_employee(v_x.tenant_id, v_x.employee_id, 'rules_rejected', v_x.run_id,
          jsonb_build_object('violations', v_x.violations, 'expired', true));
        perform private.flow_advance(v_run.id, v_node ->> 'reject');
        v_done := v_done + 1;
      end if;
    exception when others then
      perform private.flow_fail(v_x.run_id, left(sqlstate || ' ' || sqlerrm, 500));
    end;
  end loop;
  return v_done;
end
$$;

create function public.my_exceptions(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, violations jsonb, due_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_exceptions(p_tenant_id) $$;

create function public.answer_exception(p_id uuid, p_request boolean, p_reason text default null)
returns void
language sql security invoker set search_path = ''
as $$ select private.answer_exception(p_id, p_request, p_reason) $$;

revoke all on function private.flow_violations(jsonb, jsonb), private.flow_exception_allowed(jsonb, jsonb),
  private.flow_open_exception(public.flow_runs, text, jsonb, jsonb), private.my_exceptions(uuid),
  private.answer_exception(uuid, boolean, text), private.flow_exception_tick(int),
  public.my_exceptions(uuid), public.answer_exception(uuid, boolean, text) from public, anon, authenticated;
grant execute on function private.my_exceptions(uuid), private.answer_exception(uuid, boolean, text),
  public.my_exceptions(uuid), public.answer_exception(uuid, boolean, text) to authenticated;

select cron.schedule('flow-exception-tick', '*/5 * * * *', 'select private.flow_exception_tick()');
