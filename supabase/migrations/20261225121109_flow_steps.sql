-- Flow steps, part 1 (doc §8.1, decisions 2026-12-25): a task and an information request for a person, changing
-- ordinary card fields, and calling another flow.
-- * One table for both human steps. Whoever of the chosen people answers first closes the step for all.
-- * The time limit is required and behaves like an approval: a reminder half way, then the person above.
-- * A card change may touch ordinary fields only; publishing it needs the publisher's own right to edit cards.
-- * A child flow runs for the same person; its parent waits and is resumed by the job queue, never re-entrantly.

alter table public.flow_runs
  add column parent_run_id uuid references public.flow_runs (id) on delete cascade,
  add column parent_node text,
  add column parent_seq int;
create index flow_runs_parent on public.flow_runs (parent_run_id) where parent_run_id is not null;
alter table public.flow_runs drop constraint flow_runs_trigger_check;
alter table public.flow_runs add constraint flow_runs_trigger_check
  check (trigger in ('form', 'manual', 'hired', 'status', 'date', 'sub'));

create table public.flow_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  step_seq int not null,
  node_id text not null,
  kind text not null check (kind in ('task', 'ask')),
  assignee_employee_id uuid not null,
  title text not null,
  note text,
  fields jsonb not null default '[]',
  answer jsonb,
  status text not null default 'pending' check (status in ('pending', 'done', 'escalated', 'cancelled')),
  level int not null default 1,
  remind_at timestamptz,
  due_at timestamptz,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  done_at timestamptz,
  unique (run_id, step_seq, assignee_employee_id),
  foreign key (assignee_employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index flow_tasks_assignee on public.flow_tasks (assignee_employee_id, tenant_id) where status = 'pending';
create index flow_tasks_due on public.flow_tasks (least(remind_at, due_at)) where status = 'pending';
create index flow_tasks_tenant on public.flow_tasks (tenant_id);
alter table public.flow_tasks enable row level security;
revoke all on public.flow_tasks from anon, authenticated;
grant select on public.flow_tasks to authenticated;
grant all on public.flow_tasks to service_role;
-- The assignee reads through my_tasks(), which shows no more than their own step needs.
create policy "flows.view reads tasks" on public.flow_tasks for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view')
    and (private.support_session_id(tenant_id) is null or not private.support_hides_run(run_id)));


alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder'));


------------------------------------------------------------------------------
-- Validation. The old validator does not know the new step types: it sees them as waits with the same "next".
------------------------------------------------------------------------------
create or replace function private.flow_validate(p_def jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
declare
  v_id text;
  v_node jsonb;
  v_x jsonb;
  v_key text;
  v_plain jsonb := p_def;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if jsonb_typeof(p_def -> 'nodes') = 'object' then
    for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes')
      where value ->> 'type' in ('task', 'ask', 'update', 'subflow') loop
      if not (p_def -> 'nodes' ? coalesce(v_node ->> 'next', '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
      if v_node ->> 'type' in ('task', 'ask') then
        if jsonb_typeof(v_node -> 'assignee') is distinct from 'array'
          or jsonb_array_length(v_node -> 'assignee') not between 1 and 10 then
          raise exception '"%" düğümünde kimin yapacağını seçin', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'assignee') loop
          if coalesce(v_x ->> 'kind', '') not in ('subject', 'manager', 'department_head', 'role', 'position', 'person')
            or (v_x ->> 'kind' in ('role', 'position', 'person') and coalesce(v_x ->> 'id', '') !~* v_uuid) then
            raise exception '"%" düğümünde kimin yapacağını seçin', v_id using errcode = '22023';
          end if;
        end loop;
        -- Plain text the firm writes: no values are filled in.
        if jsonb_typeof(v_node -> 'title') is distinct from 'string'
          or length(btrim(v_node ->> 'title')) not between 1 and 80
          or length(coalesce(v_node ->> 'note', '')) > 300 then
          raise exception '"%" düğümünde başlık 1–80, açıklama en çok 300 karakter olmalı', v_id using errcode = '22023';
        end if;
        if jsonb_typeof(v_node -> 'sla' -> 'hours') is distinct from 'number'
          or (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160
          or coalesce(v_node -> 'sla' ->> 'mode', 'business') not in ('business', 'calendar') then
          raise exception '"%" düğümüne süre girin (1–2160 saat)', v_id using errcode = '22023';
        end if;
        if v_node ->> 'type' = 'ask' then
          if jsonb_typeof(v_node -> 'fields') is distinct from 'array'
            or jsonb_array_length(v_node -> 'fields') not between 1 and 10 then
            raise exception '"%" düğümünde 1 ile 10 arası soru olmalı', v_id using errcode = '22023';
          end if;
          for v_x in select value from jsonb_array_elements(v_node -> 'fields') loop
            v_key := coalesce(v_x ->> 'key', '');
            if v_key !~ '^[a-z][a-z0-9_]{0,39}$' or v_key in ('violations', 'exception_reason', 'sub_outcome')
              or coalesce(v_x ->> 'type', '') not in ('text', 'number', 'date', 'bool')
              or length(btrim(coalesce(v_x ->> 'label', ''))) not between 1 and 80 then
              raise exception '"%" düğümünde eksik ya da geçersiz bir soru var', v_id using errcode = '22023';
            end if;
          end loop;
          if (select count(distinct f ->> 'key') from jsonb_array_elements(v_node -> 'fields') f)
            <> jsonb_array_length(v_node -> 'fields') then
            raise exception '"%" düğümünde aynı soru iki kez var', v_id using errcode = '22023';
          end if;
        end if;
      elsif v_node ->> 'type' = 'update' then
        if jsonb_typeof(v_node -> 'set') is distinct from 'object' or v_node -> 'set' = '{}'::jsonb then
          raise exception '"%" düğümünde değiştirilecek alanı seçin', v_id using errcode = '22023';
        end if;
        for v_key, v_x in select key, value from jsonb_each(v_node -> 'set') loop
          if v_key in ('position_id', 'manager_employee_id') then
            if jsonb_typeof(v_x) <> 'string' or v_x #>> '{}' !~* v_uuid then
              raise exception '"%" düğümünde pozisyon ya da yönetici seçilmemiş', v_id using errcode = '22023';
            end if;
          elsif v_key = 'status' then
            if coalesce(v_x #>> '{}', '') not in ('active', 'on_leave', 'leaving') then
              raise exception '"%" düğümünde durum geçersiz', v_id using errcode = '22023';
            end if;
          elsif v_key = 'work_mode' then
            if coalesce(v_x #>> '{}', '') not in ('office', 'hybrid', 'remote', 'field') then
              raise exception '"%" düğümünde çalışma şekli geçersiz', v_id using errcode = '22023';
            end if;
          elsif v_key = 'title' then
            if jsonb_typeof(v_x) <> 'string' or length(btrim(v_x #>> '{}')) not between 1 and 100 then
              raise exception '"%" düğümünde unvan 1–100 karakter olmalı', v_id using errcode = '22023';
            end if;
          elsif v_key in ('probation_end_date', 'contract_end_date') then
            perform private.flow_check_expr(v_x);
            if v_x ->> 'var' like 'secret.%' then
              raise exception '"%" düğümünde maaş değeri kullanılamaz', v_id using errcode = '22023';
            end if;
          else
            raise exception '"%" düğümünde akışın değiştiremeyeceği bir alan var', v_id using errcode = '22023';
          end if;
        end loop;
      elsif coalesce(v_node ->> 'flow_id', '') !~* v_uuid then
        raise exception '"%" düğümünde çağrılacak akışı seçin', v_id using errcode = '22023';
      end if;
      v_plain := jsonb_set(v_plain, array['nodes', v_id],
        jsonb_build_object('type', 'wait', 'seconds', 1, 'next', v_node ->> 'next'));
    end loop;
  end if;
  perform private.flow_validate_nodes(v_plain);
  perform private.flow_trigger_check(p_def);
end
$$;

------------------------------------------------------------------------------
-- Human steps.
------------------------------------------------------------------------------
create function private.flow_add_task(p_run public.flow_runs, p_node_id text, p_node jsonb, p_employee uuid,
  p_level int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_due timestamptz := private.flow_approval_due(p_node, p_run.tenant_id, p_employee, now());
  v_task uuid;
begin
  insert into public.flow_tasks (tenant_id, run_id, step_seq, node_id, kind, assignee_employee_id, title, note,
    fields, level, remind_at, due_at)
  values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, p_node ->> 'type', p_employee, btrim(p_node ->> 'title'),
    nullif(btrim(coalesce(p_node ->> 'note', '')), ''), coalesce(p_node -> 'fields', '[]'), p_level,
    now() + (v_due - now()) / 2, v_due)
  on conflict (run_id, step_seq, assignee_employee_id) do nothing
  returning id into v_task;
  if v_task is not null then
    perform private.notify_employee(p_run.tenant_id, p_employee, 'task_assigned', p_run.id,
      jsonb_build_object('task_id', v_task, 'title', btrim(p_node ->> 'title')));
  end if;
end
$$;

create function private.flow_open_task(p_run public.flow_runs, p_node_id text, p_node jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_sel jsonb;
  v_id uuid;
  v_who uuid;
  v_all uuid[] := '{}';
begin
  for v_sel in select value from jsonb_array_elements(p_node -> 'assignee') loop
    foreach v_id in array coalesce(private.flow_people(p_run, v_sel), '{}') loop
      -- The subject may be asked about themselves; anyone else who cannot act is replaced like an approver.
      v_who := case when v_id = p_run.subject_employee_id and exists (select 1 from public.employees e
          where e.id = v_id and e.user_id is not null and e.status <> 'left') then v_id
        else private.flow_substitute(v_id, p_run.subject_employee_id) end;
      if v_who is not null and not v_who = any (v_all) then
        v_all := v_all || v_who;
      end if;
    end loop;
  end loop;
  if cardinality(v_all) = 0 then
    raise exception '"%" adımını yapacak kimse bulunamadı', p_node_id using errcode = '22023';
  end if;
  foreach v_who in array v_all loop
    perform private.flow_add_task(p_run, p_node_id, p_node, v_who, 1);
  end loop;
  return jsonb_build_object('assignees', to_jsonb(v_all));
end
$$;

-- The caller's answer: every question typed as asked, nothing else kept.
create function private.complete_task(p_task_id uuid, p_answer jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_task public.flow_tasks;
  v_run public.flow_runs;
  v_f jsonb;
  v_v jsonb;
  v_clean jsonb := '{}';
  v_next text;
begin
  select t.* into v_task from public.flow_tasks t
  join public.tenants n on n.id = t.tenant_id and n.status in ('trial', 'active')
  join public.employees e on e.id = t.assignee_employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where t.id = p_task_id;
  if v_task.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Run first, then the task: the same order as withdraw and failure.
  select * into v_run from public.flow_runs where id = v_task.run_id for update;
  select * into v_task from public.flow_tasks where id = p_task_id for update;
  if v_task.status <> 'pending' or v_run.status <> 'waiting' or v_run.current_node <> v_task.node_id
    or v_run.seq <> v_task.step_seq then
    raise exception 'Bu görev artık açık değil' using errcode = '22023';
  end if;
  for v_f in select value from jsonb_array_elements(v_task.fields) loop
    v_v := p_answer -> (v_f ->> 'key');
    if v_v is null or v_v = 'null'::jsonb or v_v = '""'::jsonb then
      if coalesce((v_f ->> 'required')::boolean, false) then
        raise exception '"%" alanını doldurun', v_f ->> 'label' using errcode = '22023';
      end if;
      v_v := 'null'::jsonb;
    elsif not (case v_f ->> 'type'
        when 'text' then jsonb_typeof(v_v) = 'string' and length(v_v #>> '{}') <= 1000
        when 'number' then jsonb_typeof(v_v) = 'number'
        when 'bool' then jsonb_typeof(v_v) = 'boolean'
        else coalesce(private.try_date(v_v #>> '{}')::text = v_v #>> '{}', false) end) then
      raise exception '"%" alanı geçersiz', v_f ->> 'label' using errcode = '22023';
    end if;
    v_clean := v_clean || jsonb_build_object(v_f ->> 'key', v_v);
  end loop;
  update public.flow_tasks set status = 'done', answer = v_clean, done_at = now(), remind_at = null, due_at = null
  where id = v_task.id;
  update public.flow_tasks set status = 'cancelled', remind_at = null, due_at = null
  where run_id = v_run.id and step_seq = v_task.step_seq and status = 'pending';
  insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
  values (v_run.id, v_run.tenant_id, v_run.seq + 1, v_task.node_id, v_task.kind || '_done',
    jsonb_build_object('task_id', v_task.id));
  select v.definition -> 'nodes' -> v_task.node_id ->> 'next' into v_next
  from public.flow_versions v where v.id = v_run.flow_version_id;
  update public.flow_runs set status = 'running', seq = seq + 1,
    context = jsonb_set(context, '{vars}', coalesce(context -> 'vars', '{}') || v_clean)
  where id = v_run.id;
  perform private.flow_advance(v_run.id, v_next);
end
$$;
create function public.complete_task(p_task_id uuid, p_answer jsonb default '{}')
returns void language sql security invoker set search_path = ''
as $$ select private.complete_task(p_task_id, p_answer) $$;

create function private.my_tasks(p_tenant_id uuid)
returns table (id uuid, run_id uuid, kind text, title text, note text, fields jsonb, flow_name text,
  subject_name text, created_at timestamptz, due_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select t.id, case when r.trigger <> 'form' and s.id = me.id then null else t.run_id end, t.kind, t.title, t.note,
    t.fields, case when r.trigger <> 'form' and s.id = me.id then null else f.name end,
    case when s.id is distinct from me.id then nullif(btrim(s.first_name || ' ' || s.last_name), '') end,
    t.created_at, t.due_at
  from public.flow_tasks t
  join public.employees me on me.id = t.assignee_employee_id and me.user_id = (select auth.uid()) and me.status <> 'left'
  join public.tenants n on n.id = t.tenant_id and n.status in ('trial', 'active')
  join public.flow_runs r on r.id = t.run_id and r.status = 'waiting'
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where t.tenant_id = p_tenant_id and t.status = 'pending'
  order by t.due_at
$$;
create function public.my_tasks(p_tenant_id uuid)
returns table (id uuid, run_id uuid, kind text, title text, note text, fields jsonb, flow_name text,
  subject_name text, created_at timestamptz, due_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_tasks(p_tenant_id) $$;

-- Hands a task to the person above (time limit) or to a stand-in (account closed).
create function private.flow_move_task(p_task public.flow_tasks, p_to uuid, p_level int, p_why text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_node jsonb;
begin
  select * into v_run from public.flow_runs where id = p_task.run_id;
  update public.flow_tasks set status = 'escalated', remind_at = null, due_at = null where id = p_task.id;
  if p_to is not null then
    select v.definition -> 'nodes' -> p_task.node_id into v_node
    from public.flow_versions v where v.id = v_run.flow_version_id;
    perform private.flow_add_task(v_run, p_task.node_id, v_node, p_to, p_level);
  end if;
  if not exists (select 1 from public.flow_tasks x where x.run_id = p_task.run_id and x.step_seq = p_task.step_seq
    and x.status = 'pending') then
    perform private.flow_fail(p_task.run_id, p_why);
  end if;
end
$$;

create function private.flow_task_tick(p_limit int default 100)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_c record;
  v_t public.flow_tasks;
  v_run public.flow_runs;
  v_done int := 0;
  v_attempts int;
begin
  for v_c in
    select t.id, t.run_id from public.flow_tasks t
    join public.tenants n on n.id = t.tenant_id and n.status in ('trial', 'active')
    where t.status = 'pending' and least(t.remind_at, t.due_at) <= now()
    order by least(t.remind_at, t.due_at)
    limit p_limit
  loop
    begin
      -- Run first, then the task, like every other path; then look again.
      select * into v_run from public.flow_runs where id = v_c.run_id for update skip locked;
      continue when v_run.id is null;
      select * into v_t from public.flow_tasks where id = v_c.id for update;
      continue when v_t.status <> 'pending' or not coalesce(least(v_t.remind_at, v_t.due_at) <= now(), false);
      if v_run.status <> 'waiting' or v_run.current_node <> v_t.node_id or v_run.seq <> v_t.step_seq then
        update public.flow_tasks set status = 'cancelled', remind_at = null, due_at = null where id = v_t.id;
      elsif v_t.due_at <= now() then
        perform private.flow_move_task(v_t,
          case when v_t.level >= 5 then null
            else private.flow_substitute(private.flow_upper(v_t.assignee_employee_id), v_run.subject_employee_id) end,
          v_t.level + 1, 'Görev süresi doldu ve üstte yapacak kimse yok');
      else
        update public.flow_tasks set remind_at = null where id = v_t.id;
        perform private.notify_employee(v_t.tenant_id, v_t.assignee_employee_id, 'task_reminder', v_t.run_id,
          jsonb_build_object('task_id', v_t.id, 'title', v_t.title));
      end if;
      v_done := v_done + 1;
    exception when others then
      update public.flow_tasks set attempts = attempts + 1,
        remind_at = case when due_at > now() then now() + interval '5 minutes' end,
        due_at = case when due_at > now() then due_at else now() + interval '5 minutes' end
      where id = v_c.id returning attempts into v_attempts;
      if v_attempts >= 5 then
        -- A reminder that cannot be sent is dropped; only a deadline that cannot be applied stops the run.
        update public.flow_tasks set remind_at = null, attempts = 0 where id = v_c.id and due_at > now();
        if not found then
          perform private.flow_fail(v_c.run_id, left(sqlstate || ' ' || sqlerrm, 500));
        end if;
      end if;
    end;
  end loop;
  return v_done;
end
$$;
select cron.schedule('flow-task-tick', '* * * * *', 'select private.flow_task_tick()');

------------------------------------------------------------------------------
-- Changing the card.
------------------------------------------------------------------------------
create function private.flow_update_card(p_run public.flow_runs, p_node jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_set jsonb := p_node -> 'set';
  v_key text;
  v_x jsonb;
  v_new jsonb := '{}';
  v_emp public.employees;
begin
  select * into v_emp from public.employees where id = p_run.subject_employee_id for update;
  if v_emp.id is null or v_emp.status = 'left' then
    raise exception 'Ayrılmış ya da silinmiş çalışanın kartı değiştirilemez' using errcode = '22023';
  end if;
  for v_key, v_x in select key, value from jsonb_each(v_set) loop
    v_new := v_new || jsonb_build_object(v_key, case when v_key in ('probation_end_date', 'contract_end_date')
      then private.flow_eval(v_x, p_run.context) else v_x end);
    if coalesce(v_new -> v_key, 'null'::jsonb) in ('null'::jsonb, '""'::jsonb) then
      raise exception 'Karta yazılacak değer boş; kart değiştirilmedi' using errcode = '22023';
    end if;
  end loop;
  if v_new ? 'position_id' and not exists (select 1 from public.positions p
      where p.id = (v_new ->> 'position_id')::uuid and p.tenant_id = p_run.tenant_id)
    or v_new ? 'manager_employee_id' and not exists (select 1 from public.employees m
      where m.id = (v_new ->> 'manager_employee_id')::uuid and m.tenant_id = p_run.tenant_id
        and m.id <> v_emp.id and m.status <> 'left') then
    raise exception 'Seçilen pozisyon ya da yönetici artık yok' using errcode = '22023';
  end if;
  v_emp := jsonb_populate_record(v_emp, v_new);
  update public.employees set title = v_emp.title, position_id = v_emp.position_id,
    manager_employee_id = v_emp.manager_employee_id, work_mode = v_emp.work_mode, status = v_emp.status,
    probation_end_date = v_emp.probation_end_date, contract_end_date = v_emp.contract_end_date
  where id = v_emp.id;
  return jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(v_new) k));
end
$$;

------------------------------------------------------------------------------
-- Calling another flow.
------------------------------------------------------------------------------
create function private.flow_call(p_run public.flow_runs, p_node_id text, p_node jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_flow uuid := (p_node ->> 'flow_id')::uuid;
  v_up uuid := p_run.parent_run_id;
  v_depth int := 1;
  v_child uuid;
begin
  while v_up is not null loop
    v_depth := v_depth + 1;
    select parent_run_id into v_up from public.flow_runs where id = v_up;
  end loop;
  if v_depth > 3 then
    raise exception 'Alt akışlar en çok üç kat iç içe çağrılabilir' using errcode = '54000';
  end if;
  if not exists (select 1 from public.flows f join public.flow_versions v on v.flow_id = f.id and v.status = 'published'
    where f.id = v_flow and f.tenant_id = p_run.tenant_id and f.enabled
      and v.definition #>> '{trigger,kind}' = 'manual'
      and private.tenant_has_feature(f.tenant_id, private.flow_feature(f.id))) then
    raise exception 'Çağrılan akış yayında, açık ve elle başlatılan bir akış olmalı' using errcode = '22023';
  end if;
  -- The child must know its parent while it is being created: its trigger reads these.
  perform set_config('motivera.parent', jsonb_build_object('run', p_run.id, 'node', p_node_id, 'seq', p_run.seq)::text, true);
  v_child := private.flow_start(v_flow, p_run.subject_employee_id, null, '{}');
  return jsonb_build_object('run_id', v_child);
end
$$;

create or replace function private.set_run_trigger()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_parent text := nullif(current_setting('motivera.parent', true), '');
begin
  if v_parent is not null then
    new.parent_run_id := (v_parent::jsonb ->> 'run')::uuid;
    new.parent_node := v_parent::jsonb ->> 'node';
    new.parent_seq := (v_parent::jsonb ->> 'seq')::int;
    new.trigger := 'sub';
    perform set_config('motivera.parent', '', true);
    return new;
  end if;
  select coalesce(v.definition #>> '{trigger,kind}', 'form') into new.trigger
  from public.flow_versions v where v.id = new.flow_version_id;
  return new;
end
$$;

-- A run that ends takes its open tasks and children with it, and wakes the parent that waits for it.
create function private.flow_run_ended()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.flow_tasks set status = 'cancelled', remind_at = null, due_at = null
  where run_id = new.id and status = 'pending';
  if new.status in ('failed', 'cancelled') then
    update public.flow_runs set status = 'cancelled', ended_at = now()
    where parent_run_id = new.id and status in ('running', 'waiting');
  end if;
  if new.parent_run_id is not null and new.status = 'cancelled' then
    update public.flow_approvals set status = 'cancelled', due_at = null where run_id = new.id and status = 'pending';
    update public.flow_exceptions set status = 'cancelled', decided_at = now() where run_id = new.id and status = 'pending';
    update private.flow_jobs set done_at = now() where run_id = new.id and done_at is null;
    delete from private.outbox where run_id = new.id and status = 'pending';
  end if;
  if new.parent_run_id is not null then
    insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
    select p.tenant_id, p.id, new.parent_node, new.parent_seq, now()
    from public.flow_runs p where p.id = new.parent_run_id and p.status in ('running', 'waiting')
    on conflict (run_id, step_seq) do nothing;
  end if;
  return null;
end
$$;
create trigger flow_run_ended after update of status on public.flow_runs
  for each row when (old.status in ('running', 'waiting') and new.status in ('completed', 'failed', 'cancelled'))
  execute function private.flow_run_ended();

create or replace function private.push_topic(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('approval_decided', 'exception_offered', 'rules_rejected', 'flow_message', 'request_completed',
      'request_withdrawn')
      then 'requests'
    when p_kind in ('announcement', 'announcement_reminder') then 'announcements'
    when p_kind in ('celebration', 'congratulation') then 'celebrations'
    when p_kind in ('document_ack', 'document_expiring', 'document_reminder', 'asset_assigned', 'policy_published')
      then 'documents'
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment', 'task_assigned', 'task_reminder') then 'tasks'
  end
$$;

create or replace function private.notify_employee(p_tenant uuid, p_employee uuid, p_kind text, p_run uuid,
  p_data jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, run_id, data)
  select p_tenant, p_employee, p_kind, case when h.hidden then null else p_run end,
    case when h.hidden then coalesce(p_data, '{}') - 'own' else coalesce(p_data, '{}') end || case when h.hidden then '{}'::jsonb else jsonb_build_object('flow_name', f.name,
      'subject_name', nullif(btrim(coalesce(s.first_name || ' ' || s.last_name, '')), '')) end
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  cross join lateral (select r.trigger <> 'form' and p_employee is not distinct from r.subject_employee_id as hidden) h
  where r.id = p_run and p_employee is not null and (not h.hidden or p_kind in ('flow_message', 'task_assigned', 'task_reminder'))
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
      when 'task', 'ask' then
        v_out := private.flow_open_task(v_run, v_cur, v_node);
      when 'subflow' then
        v_out := private.flow_call(v_run, v_cur, v_node);
      when 'update' then
        insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
        values (v_run.tenant_id, v_run.id, v_cur, v_run.seq, now())
        on conflict (run_id, step_seq) do nothing;
        v_out := '{}';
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

    if v_node ->> 'type' in ('wait', 'approval', 'task', 'ask', 'subflow', 'update', 'end') or v_paused then
      v_run.context := v_run.context - 'secret';
    end if;
    if v_node ->> 'type' in ('wait', 'approval', 'task', 'ask', 'subflow', 'update') or v_paused then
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

create or replace function private.flow_tick(p_limit int default 100)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job private.flow_jobs;
  v_run public.flow_runs;
  v_next text;
  v_done int := 0;
  v_attempts int;
  v_error text;
  v_node jsonb;
  v_child text;
begin
  -- shortcut: up to p_limit jobs a minute in one transaction; split into batches when volume grows.
  for v_job in
    select j.* from private.flow_jobs j
    join public.tenants t on t.id = j.tenant_id and t.status in ('trial', 'active')
    where j.done_at is null and j.due_at <= now()
    order by j.due_at
    limit p_limit
    for update of j skip locked
  loop
    begin
      select * into v_run from public.flow_runs where id = v_job.run_id for update;
      -- A job whose run has moved on (cancelled, or resumed by another path) is only closed.
      if v_run.status = 'waiting' and v_run.current_node = v_job.node_id and v_run.seq = v_job.step_seq then
        select v.definition -> 'nodes' -> v_job.node_id into v_node
        from public.flow_versions v where v.id = v_run.flow_version_id;
        v_next := v_node ->> 'next';
        v_child := null;
        if v_node ->> 'type' = 'update' then
          perform private.flow_update_card(v_run, v_node);
          insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
          values (v_run.id, v_run.tenant_id, v_run.seq + 1, v_job.node_id, 'card_updated',
            jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(v_node -> 'set') k)));
          update public.flow_runs set seq = seq + 1 where id = v_run.id;
        end if;
        if v_node ->> 'type' = 'subflow' then
          select case when c.status = 'completed' then c.outcome else c.status end into v_child
          from public.flow_runs c where c.parent_run_id = v_run.id and c.parent_seq = v_job.step_seq;
        end if;
        if v_child in ('failed', 'cancelled') then
          perform private.flow_fail(v_run.id, 'Çağrılan akış tamamlanamadı');
        else
          update public.flow_runs set status = 'running',
            context = case when v_child is null then context else jsonb_set(context, '{vars}',
              coalesce(context -> 'vars', '{}') || jsonb_build_object('sub_outcome', v_child)) end
          where id = v_run.id;
          perform private.flow_advance(v_run.id, v_next);
        end if;
      end if;
      update private.flow_jobs set done_at = now() where id = v_job.id;
      v_done := v_done + 1;
    exception when others then
      -- Messages are the engine's own (node names, no form values), so they are safe to keep.
      v_error := left(sqlstate || ' ' || sqlerrm, 500);
      update private.flow_jobs
      set attempts = attempts + 1, last_error = v_error,
        due_at = now() + make_interval(mins => power(2, attempts + 1)::int)
      where id = v_job.id
      returning attempts into v_attempts;
      if v_attempts >= 5 then
        update private.flow_jobs set done_at = now() where id = v_job.id;
        update public.flow_runs set status = 'failed', error = v_error, ended_at = now()
        where id = v_job.run_id;
        insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient)
        values (v_job.tenant_id, v_job.run_id, v_job.run_id || ':failed', 'email', 'flow_failed',
          '{"tenant_owner": true}')
        on conflict (idempotency_key) do nothing;
      end if;
    end;
  end loop;
  return v_done;
end
$$;

create or replace function private.flow_hand_over(p_employee uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_new uuid;
begin
  for v_a in
    select a.* from public.flow_approvals a
    where a.approver_employee_id = p_employee and a.status = 'pending'
    for update
  loop
    select * into v_run from public.flow_runs where id = v_a.run_id for update;
    if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
      update public.flow_approvals set status = 'cancelled', due_at = null where id = v_a.id;
      continue;
    end if;
    update public.flow_approvals set status = 'escalated', due_at = null where id = v_a.id;
    v_new := private.flow_substitute(p_employee, v_run.subject_employee_id);
    -- Someone already asked in this step is not asked twice.
    if v_new is not null and not exists (select 1 from public.flow_approvals x
      where x.run_id = v_a.run_id and x.step_seq = v_a.step_seq and x.approver_employee_id = v_new) then
      select v.definition -> 'nodes' -> v_a.node_id into v_node
      from public.flow_versions v where v.id = v_run.flow_version_id;
      insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level, due_at)
      values (v_a.tenant_id, v_a.run_id, v_a.step_seq, v_a.node_id, v_new, v_a.level,
        private.flow_approval_due(v_node, v_a.tenant_id, v_new, now()));
      insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
      values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':approval:' || v_new, 'email',
        'approval_requested', jsonb_build_object('employee_id', v_new), jsonb_build_object('run_id', v_a.run_id))
      on conflict (idempotency_key) do nothing;
      perform private.notify_employee(v_a.tenant_id, v_new, 'approval_requested', v_a.run_id);
    elsif not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
      and x.step_seq = v_a.step_seq and x.status = 'pending') then
      perform private.flow_fail(v_a.run_id, 'Onaylayıcının hesabı kapandı ve yerine geçecek kimse yok');
    end if;
  end loop;
  for v_run in
    select r.* from public.flow_runs r where r.status = 'waiting' and r.id in (select t.run_id from public.flow_tasks t
      where t.assignee_employee_id = p_employee and t.status = 'pending')
    order by r.id for update
  loop
    perform private.flow_move_task(t, private.flow_substitute(p_employee, v_run.subject_employee_id), t.level,
      'Görevi yapacak kişinin hesabı kapandı ve yerine geçecek kimse yok')
    from public.flow_tasks t where t.run_id = v_run.id and t.assignee_employee_id = p_employee and t.status = 'pending';
  end loop;
end
$$;

create or replace function private.flow_simulate(p_flow_id uuid, p_def jsonb, p_employee uuid, p_input jsonb,
  p_decisions jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_policy uuid;
  v_tmp uuid := gen_random_uuid();
  v_run uuid;
  v_r public.flow_runs;
  v_node jsonb;
  v_a public.flow_approvals;
  v_x public.flow_exceptions;
  v_job private.flow_jobs;
  v_dec boolean;
  v_i int;
  v_input jsonb;
  v_result jsonb;
begin
  select f.tenant_id, f.policy_id into v_tenant, v_policy from public.flows f where f.id = p_flow_id;
  if v_tenant is null or not private.has_permission(v_tenant, 'flows.manage')
    or not private.has_permission(v_tenant, 'employees.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.employees e where e.id = p_employee and e.tenant_id = v_tenant) then
    return jsonb_build_object('error', 'Çalışan bulunamadı');
  end if;
  begin
    perform private.flow_validate(p_def);
    insert into public.flows (id, tenant_id, name, policy_id) values (v_tmp, v_tenant, 'test-' || v_tmp, v_policy);
    insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
    values (v_tenant, v_tmp, p_def, 'published', 1, now());
    v_input := case when p_def ? 'form'
      then private.flow_form_validate(v_tenant, jsonb_set(p_def -> 'form', '{fields}',
        (select jsonb_agg(case f ->> 'type' when 'file' then f - 'required'
          when 'expense_lines' then f || '{"receipt_required": false}' else f end)
          from jsonb_array_elements(p_def -> 'form' -> 'fields') f)), p_input, private.flow_params(v_tmp, p_employee))
      else coalesce(p_input, '{}') end;
    v_run := private.flow_start(v_tmp, p_employee, null, v_input);
    for v_i in 1..60 loop
      select * into v_r from public.flow_runs where id = v_run;
      exit when v_r.status <> 'waiting';
      v_node := p_def -> 'nodes' -> v_r.current_node;
      v_dec := coalesce((p_decisions ->> v_r.current_node)::boolean, v_node ->> 'type' <> 'rules');
      if v_node ->> 'type' = 'approval' then
        select * into v_a from public.flow_approvals
        where run_id = v_run and step_seq = v_r.seq and status = 'pending' order by created_at limit 1;
        exit when v_a.id is null;
        perform private.flow_apply_decision(v_a.id, v_dec, null, false);
      elsif v_node ->> 'type' = 'rules' then
        select * into v_x from public.flow_exceptions where run_id = v_run and step_seq = v_r.seq and status = 'pending';
        exit when v_x.id is null;
        update public.flow_exceptions set status = case when v_dec then 'requested' else 'declined' end,
          reason = case when v_dec then 'Deneme' end, decided_at = now() where id = v_x.id;
        update public.flow_runs set status = 'running',
          context = case when v_dec then jsonb_set(context, '{vars}',
            coalesce(context -> 'vars', '{}') || '{"exception_reason": "Deneme"}') else context end
        where id = v_run;
        perform private.flow_advance(v_run, case when v_dec then v_node ->> 'exception' else v_node ->> 'reject' end);
      elsif v_node ->> 'type' = 'wait' then
        select * into v_job from private.flow_jobs where run_id = v_run and step_seq = v_r.seq and done_at is null;
        exit when v_job.id is null;
        update private.flow_jobs set done_at = now() where id = v_job.id;
        update public.flow_runs set status = 'running' where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' in ('task', 'ask') then
        -- Answered with a sample of each type, so later conditions have something to look at.
        update public.flow_tasks set status = 'done', done_at = now() where run_id = v_run and status = 'pending';
        update public.flow_runs set status = 'running', context = jsonb_set(context, '{vars}',
          coalesce(context -> 'vars', '{}') || coalesce((select jsonb_object_agg(f ->> 'key', case f ->> 'type'
              when 'number' then to_jsonb(0) when 'bool' then to_jsonb(v_dec)
              when 'date' then to_jsonb(current_date::text) else to_jsonb('Deneme'::text) end)
            from jsonb_array_elements(v_node -> 'fields') f), '{}'))
        where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' = 'update' then
        perform private.flow_update_card(v_r, v_node);
        update private.flow_jobs set done_at = now() where run_id = v_run and step_seq = v_r.seq;
        update public.flow_runs set status = 'running' where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' = 'subflow' then
        -- The child is not followed further in a trial run.
        update public.flow_runs set status = 'running', context = jsonb_set(context, '{vars}',
          coalesce(context -> 'vars', '{}') || jsonb_build_object('sub_outcome', case when v_dec then 'approved' else 'rejected' end))
        where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      else
        exit;
      end if;
    end loop;
    select * into v_r from public.flow_runs where id = v_run;
    v_result := jsonb_build_object(
      'status', v_r.status, 'outcome', v_r.outcome, 'error', v_r.error,
      'vars', coalesce(v_r.context -> 'vars', '{}'), 'params', coalesce(v_r.context -> 'params', '{}'),
      'input', v_r.context -> 'input',
      'steps', coalesce((select jsonb_agg(jsonb_build_object('node', s.node_id, 'type', s.node_type, 'output', s.output)
        order by s.seq) from public.flow_run_steps s where s.run_id = v_run), '[]'),
      'messages', coalesce((select jsonb_agg(jsonb_build_object('channel', o.channel, 'template', o.template)
        order by o.created_at) from private.outbox o where o.run_id = v_run), '[]'),
      'notifications', coalesce((select jsonb_agg(n.kind order by n.created_at)
        from public.notifications n where n.run_id = v_run), '[]'));
    raise exception 'rollback' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then null;
    when others then
      v_result := jsonb_build_object('error', sqlerrm);
  end;
  return v_result;
end
$$;

create or replace function public.publish_flow_version(p_version_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.flow_versions;
  v_number int;
begin
  select * into v_draft from public.flow_versions where id = p_version_id and status = 'draft' for update;
  if v_draft.id is null or not private.has_permission(v_draft.tenant_id, 'flows.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.flow_validate(v_draft.definition);
  -- A flow must not become a way around card permissions.
  if jsonb_path_exists(v_draft.definition, '$.nodes.* ? (@.type == "update")')
    and not private.has_permission(v_draft.tenant_id, 'employees.edit') then
    raise exception 'Kart değiştiren akışı yayınlamak için personel kartı düzenleme yetkisi gerekir' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_draft.flow_id::text));
  update public.flow_versions set status = 'archived'
  where flow_id = v_draft.flow_id and status = 'published';
  select coalesce(max(version), 0) + 1 into v_number from public.flow_versions where flow_id = v_draft.flow_id;
  update public.flow_versions
  set status = 'published', version = v_number, published_at = now(), published_by = (select auth.uid())
  where id = v_draft.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (v_draft.tenant_id, (select auth.uid()), 'update', 'flow_versions', v_draft.id::text,
    jsonb_build_object('status', 'published', 'version', v_number));
  return v_number;
end
$$;

create or replace function private.request_timeline(p_run_id uuid)
returns table (at timestamptz, kind text, actor_name text, detail jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
begin
  select r.* into v_run from public.flow_runs r
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  where r.id = p_run_id;
  -- coalesce: a null in the or-chain must mean "no", never skip the check
  if v_run.id is null or not coalesce(
    (private.has_permission(v_run.tenant_id, 'flows.view')
      and (private.support_session_id(v_run.tenant_id) is null or not private.support_hides_run(v_run.id)))
    or (v_run.trigger = 'form' and private.is_my_employee(v_run.subject_employee_id))
    or v_run.started_by = (select auth.uid())
    or exists (select 1 from public.flow_tasks k
      where k.run_id = v_run.id and private.is_my_employee(k.assignee_employee_id)
        and (v_run.trigger = 'form' or k.assignee_employee_id is distinct from v_run.subject_employee_id))
    or exists (select 1 from public.flow_approvals a
      where a.run_id = v_run.id and private.is_my_employee(a.approver_employee_id)), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select ev.at, ev.kind, ev.actor_name, ev.detail
  from (
    select v_run.started_at as at, 'started'::text as kind,
      (select nullif(btrim(e.first_name || ' ' || e.last_name), '') from public.employees e
        where e.tenant_id = v_run.tenant_id and case v_run.trigger when 'form' then e.id = v_run.subject_employee_id
          else e.user_id = v_run.started_by end) as actor_name,
      jsonb_build_object('trigger', v_run.trigger) as detail
    union all
    select s.at, case when jsonb_array_length(coalesce(s.output -> 'violations', '[]')) = 0 then 'rules_passed' else 'rules_failed' end,
      null, jsonb_build_object('violations', private.violations_with_rule(v_run, s.node_id, s.output -> 'violations'))
    from public.flow_run_steps s where s.run_id = v_run.id and s.node_type = 'rules'
    union all
    select x.created_at, 'exception_offered', null, jsonb_build_object('due_at', x.due_at)
    from public.flow_exceptions x where x.run_id = v_run.id
    union all
    select x.decided_at, 'exception_' || x.status, null, '{}'::jsonb
    from public.flow_exceptions x where x.run_id = v_run.id and x.status in ('requested', 'declined', 'expired') and x.decided_at is not null
    union all
    select a.created_at, 'approval_requested',
      nullif(btrim(e.first_name || ' ' || e.last_name), ''), jsonb_build_object('level', a.level)
    from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id where a.run_id = v_run.id
    union all
    select a.decided_at, 'approval_' || a.status, nullif(btrim(e.first_name || ' ' || e.last_name), ''),
      jsonb_build_object('auto', a.auto)
    from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
    where a.run_id = v_run.id and a.status in ('approved', 'rejected', 'escalated') and a.decided_at is not null
    union all
    select k.created_at, 'task_assigned', nullif(btrim(e.first_name || ' ' || e.last_name), ''),
      jsonb_build_object('title', k.title)
    from public.flow_tasks k join public.employees e on e.id = k.assignee_employee_id where k.run_id = v_run.id
    union all
    select k.done_at, 'task_done', nullif(btrim(e.first_name || ' ' || e.last_name), ''),
      jsonb_build_object('title', k.title)
    from public.flow_tasks k join public.employees e on e.id = k.assignee_employee_id
    where k.run_id = v_run.id and k.status = 'done'
    union all
    select v_run.ended_at, 'finished', null, jsonb_build_object('status', v_run.status, 'outcome', v_run.outcome)
    where v_run.ended_at is not null
  ) ev
  -- A request often runs its first steps in one transaction (same time): the rank keeps the story in order.
  order by ev.at, case
    when ev.kind = 'started' then 0
    when ev.kind in ('rules_passed', 'rules_failed') then 1
    when ev.kind = 'exception_offered' then 2
    when ev.kind = 'approval_requested' then 3
    when ev.kind = 'finished' then 9
    else 5 end;
end
$$;

create or replace function private.withdraw_problem(p_run public.flow_runs)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_run.status = 'cancelled' then 'Bu talep zaten geri çekildi'
    when p_run.status not in ('running', 'waiting') then 'Bu talep sonuçlandığı için geri çekilemez'
    when exists (select 1 from public.flow_approvals a where a.run_id = p_run.id and a.status in ('approved', 'rejected'))
      then 'İlk onay kararı verildiği için bu talep geri çekilemez'
    when exists (select 1 from public.flow_tasks k where k.run_id = p_run.id and k.status = 'done')
      or exists (select 1 from public.flow_run_steps s where s.run_id = p_run.id and s.node_type = 'card_updated')
      or exists (select 1 from public.flow_runs c join public.flow_approvals a on a.run_id = c.id
        where c.parent_run_id = p_run.id and a.status in ('approved', 'rejected'))
      then 'İşlem yapıldığı için bu talep geri çekilemez'
  end
$$;

create or replace function private.export_tenant_data(p_tenant_id uuid, p_sensitive boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  result jsonb;
  files jsonb;
begin
  select * into t from public.tenants where id = p_tenant_id
    and owner_user_id = (select auth.uid()) and status <> 'anonymized';
  if not found or p_sensitive is null then
    raise exception 'owner required' using errcode = '42501';
  end if;
  -- amr keeps the time of the real password entry; refreshing the session does not renew it.
  if not exists (select 1 from jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]')) a
    where a ->> 'method' = 'password'
      and to_timestamp((a ->> 'timestamp')::double precision) > now() - interval '15 minutes') then
    raise exception 'recent password required' using errcode = '28000';
  end if;

  with person as (
    select e.id, e.employee_no as no, e.first_name || ' ' || e.last_name as name
    from public.employees e where e.tenant_id = p_tenant_id
  )
  select jsonb_build_object(
    -- The SGK number is the TCKN for many people, so it follows the sensitive choice.
    'employees', (select jsonb_agg(to_jsonb(x) - 'sgk_no'
        || case when p_sensitive then jsonb_build_object('sgk_no', x.sgk_no) else '{}' end order by x.employee_no) from (
      select e.employee_no, e.first_name, e.last_name, e.status, o.name as organization, d.name as department,
        tm.name as team, p.name as position, l.name as location, e.title, m.name as manager, dp.name as deputy,
        e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
        e.work_mode, e.leave_date, e.leave_reason, e.work_email, e.extension,
        array_to_string(e.driving_licences, ', ') as driving_licences, e.licence_expiry_date, e.osh_training_date,
        e.education_level, sb.name as salary_band, cc.name as cost_center, ep.mobile_phone, ep.personal_email,
        ep.birth_date, ep.gender, ep.nationality, ep.marital_status, ep.children_count, ep.address, ep.city,
        ep.district, ep.neighborhood, ep.retired, ep.military_status, ep.school, ep.school_department, ep.emergency_name,
        ep.emergency_relation, ep.emergency_phone, ep.sgk_no
      from public.employees e
      left join public.employee_personal ep on ep.employee_id = e.id
      left join public.positions p on p.id = e.position_id
      left join public.departments d on d.id = p.department_id
      left join public.teams tm on tm.id = p.team_id
      left join public.organizations o on o.id = coalesce(e.organization_id, p.organization_id)
      left join public.locations l on l.id = coalesce(e.location_id, p.location_id)
      left join public.employee_managers em on em.employee_id = e.id
      left join person m on m.id = em.manager_employee_id
      left join person dp on dp.id = e.deputy_employee_id
      left join public.salary_bands sb on sb.id = e.salary_band_id
      left join public.cost_centers cc on cc.id = e.cost_center_id
      where e.tenant_id = p_tenant_id) x),
    'custom_values', (select jsonb_agg(to_jsonb(x) order by x.employee_no, x.field) from (
      select pn.no as employee_no, pn.name, f.label as field,
        case when jsonb_typeof(v.value) = 'array'
          then (select string_agg(i, ', ') from jsonb_array_elements_text(v.value) i)
          else v.value #>> '{}' end as value
      from public.employees e
      join person pn on pn.id = e.id
      left join public.employee_personal ep on ep.employee_id = e.id
      cross join lateral jsonb_each(coalesce(e.custom, '{}') || coalesce(ep.custom, '{}')) v
      join public.custom_fields f on f.id::text = v.key
      where e.tenant_id = p_tenant_id) x),
    'languages', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'language', a.language, 'level', a.level) order by pn.no)
      from public.employee_languages a join person pn on pn.id = a.employee_id),
    'certificates', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'certificate', a.name, 'issuer', a.issuer, 'expires_on', a.expires_on) order by pn.no)
      from public.employee_certificates a join person pn on pn.id = a.employee_id),
    'departments', (select jsonb_agg(jsonb_build_object('organization', o.name, 'department', d.name,
        'parent', pd.name, 'manager', m.name) order by o.name, d.name)
      from public.departments d join public.organizations o on o.id = d.organization_id
      left join public.departments pd on pd.id = d.parent_department_id
      left join person m on m.id = d.manager_employee_id where d.tenant_id = p_tenant_id),
    'positions', (select jsonb_agg(jsonb_build_object('organization', o.name, 'department', d.name,
        'team', tm.name, 'position', p.name, 'reports_to', pp.name, 'location', l.name, 'headcount', p.headcount)
        order by o.name, d.name, p.name)
      from public.positions p join public.departments d on d.id = p.department_id
      join public.organizations o on o.id = p.organization_id
      left join public.teams tm on tm.id = p.team_id
      left join public.positions pp on pp.id = p.parent_position_id
      left join public.locations l on l.id = p.location_id where p.tenant_id = p_tenant_id),
    'locations', (select jsonb_agg(jsonb_build_object('organization', o.name, 'location', l.name) order by o.name, l.name)
      from public.locations l join public.organizations o on o.id = l.organization_id
      where l.tenant_id = p_tenant_id),
    'leave_balances', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'accrued', b.accrued, 'adjusted', b.adjusted, 'used', b.used, 'balance', b.balance) order by pn.no)
      from public.employees e join person pn on pn.id = e.id
      cross join lateral private.employee_leave(e.id) b where e.status <> 'left'),
    'leave_entries', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'days', a.days, 'on_date', a.on_date, 'note', a.note) order by pn.no, a.on_date)
      from public.leave_entries a join person pn on pn.id = a.employee_id),
    'requests', (select jsonb_agg(jsonb_build_object('request', r.id, 'flow', f.name, 'employee_no', pn.no,
        'name', pn.name, 'status', r.status, 'outcome', r.outcome, 'started_at', r.started_at,
        'ended_at', r.ended_at) order by r.started_at)
      from public.flow_runs r join public.flow_versions fv on fv.id = r.flow_version_id
      join public.flows f on f.id = fv.flow_id
      left join person pn on pn.id = r.subject_employee_id where r.tenant_id = p_tenant_id),
    'request_fields', (select jsonb_agg(jsonb_build_object('request', r.id, 'field', x.f ->> 'label',
        'value', r.context -> 'input' ->> (x.f ->> 'key')) order by r.started_at, r.id, x.n)
      from public.flow_runs r join public.flow_versions fv on fv.id = r.flow_version_id
      cross join lateral jsonb_array_elements(fv.definition -> 'form' -> 'fields') with ordinality x(f, n)
      where r.tenant_id = p_tenant_id and x.f ->> 'type' <> 'file'
        and r.context -> 'input' ->> (x.f ->> 'key') is not null),
    'approvals', (select jsonb_agg(jsonb_build_object('request', a.run_id, 'employee_no', pn.no, 'name', pn.name,
        'status', a.status, 'comment', a.comment, 'created_at', a.created_at, 'decided_at', a.decided_at)
        order by a.created_at)
      from public.flow_approvals a join person pn on pn.id = a.approver_employee_id),
    'tasks', (select jsonb_agg(jsonb_build_object('request', k.run_id, 'employee_no', pn.no, 'name', pn.name,
        'kind', k.kind, 'title', k.title, 'note', k.note, 'answer', k.answer, 'status', k.status,
        'created_at', k.created_at, 'done_at', k.done_at) order by k.created_at)
      from public.flow_tasks k join person pn on pn.id = k.assignee_employee_id where k.tenant_id = p_tenant_id),
    'announcements', (select jsonb_agg(jsonb_build_object('title', a.title, 'kind', a.kind, 'status', a.status,
        'audience', a.audience, 'published_at', a.published_at, 'body', a.body) order by a.created_at)
      from public.announcements a where a.tenant_id = p_tenant_id),
    'announcement_reads', (select jsonb_agg(jsonb_build_object('title', a.title, 'published_at', a.published_at,
        'employee_no', pn.no, 'name', pn.name, 'read_at', r.read_at, 'acked_at', r.acked_at)
        order by a.created_at, pn.no)
      from public.announcement_recipients r join public.announcements a on a.id = r.announcement_id
      join person pn on pn.id = r.employee_id),
    'company_documents', (select jsonb_agg(jsonb_build_object('title', c.title, 'category', c.category,
        'description', c.description, 'status', c.status, 'valid_until', c.valid_until, 'version', v.version,
        'note', v.note, 'created_at', v.created_at) order by c.title, v.version)
      from public.company_documents c join public.document_versions v on v.document_id = c.id
      where c.tenant_id = p_tenant_id),
    'document_acks', (select jsonb_agg(jsonb_build_object('title', c.title, 'version', a.version,
        'employee_no', pn.no, 'name', pn.name, 'acked_at', a.acked_at) order by c.title, a.version, pn.no)
      from public.document_acks a join public.company_documents c on c.id = a.document_id
      join person pn on pn.id = a.employee_id),
    'assets', (select jsonb_agg(jsonb_build_object('tag', a.tag, 'asset', a.name, 'category', a.category,
        'serial_no', a.serial_no, 'status', a.status, 'note', a.note) order by a.tag)
      from public.assets a where a.tenant_id = p_tenant_id),
    'asset_assignments', (select jsonb_agg(jsonb_build_object('tag', a.tag, 'asset', a.name,
        'employee_no', pn.no, 'name', pn.name, 'assigned_at', s.assigned_at, 'confirmed_at', s.confirmed_at,
        'returned_at', s.returned_at, 'note', s.note, 'return_note', s.return_note) order by a.tag, s.assigned_at)
      from public.asset_assignments s join public.assets a on a.id = s.asset_id
      join person pn on pn.id = s.employee_id),
    'checklist_tasks', (select jsonb_agg(jsonb_build_object('kind', r.kind, 'employee_no', pn.no, 'name', pn.name,
        'anchor_on', r.anchor_on, 'task', k.title, 'who', k.who, 'assignee', pa.name, 'due_on', k.due_on,
        'done_at', k.done_at) order by r.anchor_on, pn.no, k.sort)
      from public.checklist_runs r join public.checklist_tasks k on k.run_id = r.id
      join person pn on pn.id = r.employee_id left join person pa on pa.id = k.assignee_id),
    'discipline', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'issued_on', a.issued_on, 'ends_on', a.ends_on)
        || case when p_sensitive then jsonb_build_object('note', private.unseal(p_tenant_id, a.note)) else '{}' end
        order by pn.no, a.issued_on)
      from public.employee_discipline a join person pn on pn.id = a.employee_id),
    'employee_documents', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'kind', a.kind, 'title', a.title, 'valid_until', a.valid_until, 'created_at', a.created_at)
        order by pn.no, a.created_at)
      from public.employee_documents a join person pn on pn.id = a.employee_id),
    'consents', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'version', a.version, 'source', a.source, 'given_at', a.given_at, 'withdrawn_at', a.withdrawn_at)
        order by pn.no, a.given_at)
      from public.employee_consents a join person pn on pn.id = a.employee_id),
    'policies', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', v.version, 'status', v.status,
        'published_at', v.published_at, 'body', v.body) order by p.name, v.version)
      from public.policy_versions v join public.policies p on p.id = v.policy_id where p.tenant_id = p_tenant_id),
    'policy_parameters', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', v.version,
        'code', x.code, 'label', x.label, 'value', x.value #>> '{}', 'unit', x.unit) order by p.name, v.version, x.sort)
      from public.policy_parameters x join public.policy_versions v on v.id = x.policy_version_id
      join public.policies p on p.id = v.policy_id where x.tenant_id = p_tenant_id),
    'policy_acks', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', a.version,
        'employee_no', pn.no, 'name', pn.name, 'acked_at', a.acked_at) order by p.name, a.version, pn.no)
      from public.policy_acks a join public.policies p on p.id = a.policy_id
      join person pn on pn.id = a.employee_id),
    'legal_texts', (select jsonb_agg(jsonb_build_object('kind', a.kind, 'version', a.version,
        'published_at', a.published_at, 'body', a.body) order by a.kind, a.version)
      from public.tenant_legal_texts a where a.tenant_id = p_tenant_id)
  ) into result;

  -- The firm's own switches decide here as on the card: a section that is off is not shown anywhere.
  if p_sensitive and t.payroll_data_enabled then
    result := result || jsonb_build_object(
      'secure', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'national_id', private.unseal(p_tenant_id, s.national_id),
          'iban', private.unseal(p_tenant_id, s.iban)) order by e.employee_no)
        from private.employee_secure s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id),
      'salaries', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'valid_from', s.valid_from, 'pay_type', s.pay_type,
          'currency', s.currency, 'net', private.unseal(p_tenant_id, s.net),
          'gross', private.unseal(p_tenant_id, s.gross)) order by e.employee_no, s.valid_from)
        from private.employee_salaries s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id));
  end if;
  if p_sensitive and t.special_data_enabled then
    result := result || jsonb_build_object(
      'special', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'disability', private.unseal(p_tenant_id, s.disability),
          'disability_rate', private.unseal(p_tenant_id, s.disability_rate),
          'blood_group', private.unseal(p_tenant_id, s.blood_group),
          'health_check_date', private.unseal(p_tenant_id, s.health_check_date)) order by e.employee_no)
        from private.employee_special s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id and exists (select 1 from public.employee_consents c
          where c.employee_id = s.employee_id and c.kind = 'special_data' and c.withdrawn_at is null)));
  end if;

  -- Staff documents and request files can be identity cards or health reports: they follow the sensitive choice.
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into files from (
    select 'avatars' as bucket, e.avatar_path as path, 'fotograflar' as folder,
      e.employee_no || ' ' || e.first_name || ' ' || e.last_name as name
    from public.employees e where e.tenant_id = p_tenant_id and e.avatar_path is not null
    union all
    select 'library', v.file_path, 'evrak', c.title || ' s' || v.version
    from public.document_versions v join public.company_documents c on c.id = v.document_id
    where v.tenant_id = p_tenant_id
    union all
    select 'request-files', r.file_path, 'talepler', r.run_id || ' ' || r.field_key
    from public.flow_run_files r where r.tenant_id = p_tenant_id and p_sensitive
    union all
    select 'documents', d.file_path, 'personel', e.employee_no || ' ' || e.first_name || ' ' || e.last_name || ' ' || d.kind
    from public.employee_documents d join public.employees e on e.id = d.employee_id
    where d.tenant_id = p_tenant_id and p_sensitive
  ) x;

  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'export', 'tenants', p_tenant_id::text, jsonb_build_object(
    'sensitive', p_sensitive, 'payroll', result ? 'secure', 'special', result ? 'special', 'files', jsonb_array_length(files),
    'employees', coalesce(jsonb_array_length(nullif(result -> 'employees', 'null')), 0)));

  return result || jsonb_build_object('files', files);
end
$$;

create or replace function private.waiting_for(p_tenant_id uuid, p_employee_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
  'approvals', (select count(*) from private.my_approvals(p_tenant_id)),
  'flow_tasks', (select count(*) from private.my_tasks(p_tenant_id)),
  'tasks', (select count(*) from private.my_checklist_tasks(p_tenant_id)),
  'tasks_overdue', (select count(*) from private.my_checklist_tasks(p_tenant_id) t where t.overdue),
  'documents', (select count(*) from public.company_documents d
    where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'documents')
      and d.status = 'active' and d.requires_ack
      and (d.audience = 'all' or private.document_targets_employee(d.id, p_employee_id))
      and not exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.version = d.current_version and k.employee_id = p_employee_id)),
  'assets', (select count(*) from public.asset_assignments s
    where s.employee_id = p_employee_id and private.tenant_has_feature(p_tenant_id, 'assets') and s.returned_at is null and s.confirmed_at is null))
$$;


revoke all on function private.flow_add_task(public.flow_runs, text, jsonb, uuid, int),
  private.flow_open_task(public.flow_runs, text, jsonb), private.complete_task(uuid, jsonb),
  public.complete_task(uuid, jsonb), private.my_tasks(uuid), public.my_tasks(uuid),
  private.flow_move_task(public.flow_tasks, uuid, int, text), private.flow_task_tick(int),
  private.flow_update_card(public.flow_runs, jsonb), private.flow_call(public.flow_runs, text, jsonb),
  private.flow_run_ended() from public, anon, authenticated;
grant execute on function private.complete_task(uuid, jsonb), public.complete_task(uuid, jsonb),
  private.my_tasks(uuid), public.my_tasks(uuid) to authenticated;
