-- What the inbox and "my requests" screens can now do: a conversation on a request, a reminder from the
-- requester, handing new work to the deputy, checking the rules before sending, drafts and the budget figures.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

-- The caller's card if they may see this request: its subject (form requests) or someone asked to decide it.
create function private.request_party(p_run_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  select e.id into v_me from public.flow_runs r
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  join public.employees e on e.tenant_id = r.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where r.id = p_run_id and ((r.trigger = 'form' and r.subject_employee_id = e.id) or exists (
    select 1 from public.flow_approvals a where a.run_id = r.id and a.approver_employee_id = e.id));
  if v_me is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_me;
end
$$;

create function private.run_rules(p_run_id uuid, p_def jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object('label', c.value ->> 'label', 'ok', not exists (
      select 1 from jsonb_array_elements(coalesce(st.output -> 'violations', '[]')) x
      where x ->> 'id' = c.value ->> 'id')))
    from public.flow_run_steps st
    cross join lateral jsonb_array_elements(coalesce(p_def -> 'nodes' -> st.node_id -> 'checks', '[]')) c
    where st.run_id = p_run_id and st.node_type = 'rules'), '[]')
$$;

create function private.reminded_today(p_run_id uuid, p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.notifications n where n.run_id = p_run_id and n.employee_id = p_employee
    and n.kind = 'approval_reminder' and n.data ? 'manual' and n.created_at > now() - interval '24 hours')
$$;

create or replace function private.request_detail(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_def jsonb;
  v_flow uuid;
  v_me uuid;
  v_decides boolean;
  v_node text;
  v_upcoming jsonb := '[]';
  v_decider jsonb;
  v_from date;
  v_to date;
  v_budget jsonb;
begin
  v_me := private.request_party(p_run_id);
  select * into v_run from public.flow_runs where id = p_run_id;
  v_decides := exists (select 1 from public.flow_approvals a
    where a.run_id = v_run.id and a.approver_employee_id = v_me);

  select v.definition, v.flow_id into v_def, v_flow from public.flow_versions v where v.id = v_run.flow_version_id;

  -- The approval steps still ahead, as long as they follow each other directly: after a condition
  -- the path is not known yet.
  if v_run.status = 'waiting' and v_def -> 'nodes' -> v_run.current_node ->> 'type' = 'approval' then
    v_node := v_def -> 'nodes' -> v_run.current_node ->> 'approved';
    while v_def -> 'nodes' -> v_node ->> 'type' = 'approval' and jsonb_array_length(v_upcoming) < 10 loop
      v_upcoming := v_upcoming || jsonb_build_array(v_def -> 'nodes' -> v_node -> 'approvers');
      v_node := v_def -> 'nodes' -> v_node ->> 'approved';
    end loop;
  end if;

  if v_decides then
    -- The first date range in the form is what the team's leave is compared with.
    select (i.value ->> 'from')::date, (i.value ->> 'to')::date into v_from, v_to
    from jsonb_each(v_run.context -> 'input') i
    where jsonb_typeof(i.value) = 'object' and i.value ? 'from' and i.value ? 'to'
    limit 1;

    select jsonb_build_object(
      'position', p.name,
      'department', d.name,
      -- Earlier requests of the same kind only: an approver of leave learns nothing about advances.
      'previous', coalesce((select jsonb_agg(to_jsonb(x)) from (
        -- Dates and amounts only: earlier reasons, files and names are not this approver's to read.
        select o.started_at, o.status, o.outcome, coalesce((
          select jsonb_object_agg(f.value ->> 'key', o.context -> 'input' -> (f.value ->> 'key'))
          from jsonb_array_elements(coalesce(ov.definition -> 'form' -> 'fields', '[]')) f
          where f.value ->> 'type' in ('date_range', 'money') and o.context -> 'input' ? (f.value ->> 'key')), '{}') as input
        from public.flow_runs o
        join public.flow_versions ov on ov.id = o.flow_version_id and ov.flow_id = v_flow
        where o.tenant_id = v_run.tenant_id and o.subject_employee_id = s.id and o.id <> v_run.id
          and o.trigger = 'form'
        order by o.started_at desc limit 5) x), '[]'),
      -- Name and dates of approved leave in the same department, never the reason.
      'team_off', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select btrim(e.first_name || ' ' || e.last_name) as name, i.value ->> 'from' as "from", i.value ->> 'to' as "to"
        from public.flow_runs o
        join public.flow_versions ov on ov.id = o.flow_version_id
          and private.flow_feature(ov.flow_id) = 'leave'
        join public.employees e on e.id = o.subject_employee_id and e.id <> s.id and e.status <> 'left'
        join public.positions ep on ep.id = e.position_id and ep.department_id = p.department_id
        cross join lateral jsonb_each(o.context -> 'input') i
        where private.flow_feature(v_flow) = 'leave' and o.tenant_id = v_run.tenant_id
          and o.status = 'completed' and o.outcome = 'approved'
          and jsonb_typeof(i.value) = 'object' and i.value ? 'from' and i.value ? 'to'
          and (i.value ->> 'from')::date <= v_to and (i.value ->> 'to')::date >= v_from
        order by 2 limit 20) y), '[]'))
    into v_decider
    from public.employees s
    left join public.positions p on p.id = s.position_id
    left join public.departments d on d.id = p.department_id
    where s.id = v_run.subject_employee_id;
  end if;

  -- The department's budget for the month the request was opened; approvers see it next to the claim.
  if v_decides and exists (select 1 from jsonb_array_elements(coalesce(v_def -> 'form' -> 'fields', '[]')) f
    where f.value ->> 'type' = 'expense_lines') then
    v_budget := private.flow_read(v_run, '{"source": "expense", "fields": {"budget": "budget", "spent": "spent"}}');
    if v_budget ->> 'budget' is null then
      v_budget := null;
    else
      v_budget := v_budget || jsonb_build_object('month', v_run.started_at, 'this', coalesce((
        select sum((v_run.context #>> array['input', f.value ->> 'key', 'total'])::numeric)
        from jsonb_array_elements(v_def -> 'form' -> 'fields') f where f.value ->> 'type' = 'expense_lines'), 0));
    end if;
  end if;

  return jsonb_build_object(
    'can_message', v_run.trigger = 'form',
    -- A requester writes only while somebody still has to decide.
    'can_write', v_run.trigger = 'form' and (v_run.subject_employee_id <> v_me or exists (
      select 1 from public.flow_approvals a where a.run_id = v_run.id and a.status = 'pending')),
    'can_remind', v_run.trigger = 'form' and v_run.status = 'waiting' and v_run.subject_employee_id = v_me
      and exists (select 1 from public.flow_approvals a where a.run_id = v_run.id and a.status = 'pending'
        and not private.reminded_today(a.run_id, a.approver_employee_id)),
    'budget', v_budget,
    'input', v_run.context -> 'input',
    'fields', coalesce(v_def -> 'form' -> 'fields', '[]'),
    'flow_id', v_flow,
    'rules', private.run_rules(v_run.id, v_def),
    'upcoming', v_upcoming,
    -- Cancelled ones are left out: with "one of them is enough" the others no longer decide.
    'approvals', coalesce((
      select jsonb_agg(jsonb_build_object('name', btrim(e.first_name || ' ' || e.last_name),
        'status', a.status, 'auto', a.auto) order by a.created_at, a.level, e.first_name)
      from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
      where a.run_id = v_run.id and a.status <> 'cancelled'), '[]'),
    -- Names behind the form's "person" fields.
    'people', coalesce((
      select jsonb_object_agg(e.id, btrim(e.first_name || ' ' || e.last_name))
      from jsonb_array_elements(coalesce(v_def -> 'form' -> 'fields', '[]')) f
      join public.employees e on e.tenant_id = v_run.tenant_id
        and e.id::text = v_run.context -> 'input' ->> (f.value ->> 'key')
      where f.value ->> 'type' = 'person'), '{}'),
    'decider', v_decider);
end
$$;


-- ---------------------------------------------------------------------------------------------------------------
-- Conversation. Read by the requester and everyone asked to decide; the private decision note stays apart.

create table private.request_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  author_employee_id uuid not null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  -- Employee column first: anonymising a card removes what that person wrote.
  foreign key (author_employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index on private.request_messages (run_id, created_at);
create index on private.request_messages (author_employee_id, tenant_id);
alter table private.request_messages enable row level security;
revoke all on private.request_messages from public, anon, authenticated;

create function private.request_messages(p_run_id uuid)
returns table (id uuid, author_name text, mine boolean, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.request_party(p_run_id);
begin
  return query
  select m.id, btrim(e.first_name || ' ' || e.last_name), m.author_employee_id = v_me, m.body, m.created_at
  from private.request_messages m
  join public.flow_runs r on r.id = m.run_id and r.trigger = 'form'
  join public.employees e on e.id = m.author_employee_id
  where m.run_id = p_run_id
  order by m.created_at;
end
$$;

create function private.send_request_message(p_run_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.request_party(p_run_id);
  v_run public.flow_runs;
  v_to uuid;
begin
  select * into v_run from public.flow_runs where id = p_run_id for update;
  if v_run.trigger <> 'form' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then
    raise exception 'Mesaj 1 ile 1000 karakter arasında olmalı' using errcode = '22023';
  end if;
  if v_me = v_run.subject_employee_id and not exists (
    select 1 from public.flow_approvals a where a.run_id = v_run.id and a.status = 'pending') then
    raise exception 'Bu talepte mesajı okuyacak bir onaylayıcı yok' using errcode = '22023';
  end if;
  if (select count(*) from private.request_messages m
    where m.author_employee_id = v_me and m.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Çok sık mesaj yazdınız, biraz sonra tekrar deneyin' using errcode = '53400';
  end if;
  insert into private.request_messages (tenant_id, run_id, author_employee_id, body)
  values (v_run.tenant_id, v_run.id, v_me, btrim(p_body));

  -- The requester writes to whoever still has to decide, an approver writes to the requester. One unread
  -- notice per request is enough.
  for v_to in
    select distinct a.approver_employee_id from public.flow_approvals a
    where v_me = v_run.subject_employee_id and a.run_id = v_run.id and a.status = 'pending'
    union
    select v_run.subject_employee_id where v_me <> v_run.subject_employee_id
  loop
    continue when v_to = v_me or exists (select 1 from public.notifications n
      where n.run_id = v_run.id and n.employee_id = v_to and n.kind = 'request_message' and n.read_at is null);
    perform private.notify_employee(v_run.tenant_id, v_to, 'request_message', v_run.id,
      case when v_to = v_run.subject_employee_id then '{"own": true}'::jsonb else '{}' end);
  end loop;
end
$$;

-- The requester nudges whoever has not decided, at most once a day for each.
create function private.remind_request(p_run_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.request_party(p_run_id);
  v_run public.flow_runs;
  v_to uuid;
  v_count int := 0;
begin
  select * into v_run from public.flow_runs where id = p_run_id for update;
  if v_run.trigger <> 'form' or v_run.subject_employee_id is distinct from v_me then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for v_to in
    select a.approver_employee_id from public.flow_approvals a
    where v_run.status = 'waiting' and a.run_id = v_run.id and a.status = 'pending'
      and not private.reminded_today(a.run_id, a.approver_employee_id)
  loop
    perform private.notify_employee(v_run.tenant_id, v_to, 'approval_reminder', v_run.id, '{"manual": true}');
    v_count := v_count + 1;
  end loop;
  if v_count = 0 then
    raise exception 'Şu an hatırlatılacak kimse yok' using errcode = '22023';
  end if;
  return v_count;
end
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- "I am away": new approvals and tasks go to the deputy on the card. What already waits stays. Escalation and
-- hand over are not redirected, so a step can never come back to the person who just ran out of time.

create table private.approval_delegations (
  employee_id uuid primary key,
  tenant_id uuid not null,
  since timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
alter table private.approval_delegations enable row level security;
revoke all on private.approval_delegations from public, anon, authenticated;

create function private.flow_delegate(p_who uuid, p_subject uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select e.deputy_employee_id from private.approval_delegations d
    join public.employees e on e.id = d.employee_id
    where d.employee_id = p_who and e.deputy_employee_id is distinct from p_subject
      and private.flow_eligible(e.deputy_employee_id)), p_who)
$$;

select pg_temp.patch('private.flow_approvers(public.flow_runs,jsonb)',
  'v_who := private.flow_substitute(v_id, v_subject);',
  'v_who := private.flow_delegate(private.flow_substitute(v_id, v_subject), v_subject);');
select pg_temp.patch('private.flow_open_task(public.flow_runs,text,jsonb)',
  'else private.flow_substitute(v_id, p_run.subject_employee_id) end;',
  'else private.flow_delegate(private.flow_substitute(v_id, p_run.subject_employee_id), p_run.subject_employee_id) end;');

create function private.my_delegation(p_tenant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('deputy', btrim(x.first_name || ' ' || x.last_name), 'on', d.employee_id is not null)
  from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  left join public.employees x on x.id = e.deputy_employee_id and private.flow_eligible(x.id)
  left join private.approval_delegations d on d.employee_id = e.id
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
$$;

create function private.set_delegation(p_tenant_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.employees;
begin
  select e.* into v_me from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p_on then
    delete from private.approval_delegations d where d.employee_id = v_me.id;
    return;
  end if;
  if v_me.deputy_employee_id is null or not private.flow_eligible(v_me.deputy_employee_id) then
    raise exception 'Kartınızda vekil tanımlı değil' using errcode = '22023';
  end if;
  insert into private.approval_delegations (employee_id, tenant_id) values (v_me.id, v_me.tenant_id)
  on conflict (employee_id) do nothing;
end
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Rules before sending: the request is started exactly as start_request would, read, and rolled back.

create function private.check_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp uuid;
  v_ver public.flow_versions;
  v_run uuid;
  v_result jsonb;
begin
  select e.id into v_emp from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status in ('active', 'on_leave', 'leaving');
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select v.* into v_ver from public.flow_versions v
  where v.flow_id = p_flow_id and v.tenant_id = p_tenant_id and v.status = 'published';
  if v_ver.id is null or v_ver.definition -> 'form' is null
    or not private.tenant_has_feature(p_tenant_id, private.flow_feature(p_flow_id)) then
    return null;
  end if;
  begin
    v_run := private.flow_start(p_flow_id, v_emp, (select auth.uid()), private.flow_form_validate(p_tenant_id,
      v_ver.definition -> 'form', p_input, private.flow_params(p_flow_id, v_emp)));
    select jsonb_build_object(
      'rules', private.run_rules(v_run, v_ver.definition),
      'approvers', coalesce((select jsonb_agg(btrim(e.first_name || ' ' || e.last_name) order by e.first_name)
        from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
        where a.run_id = v_run and a.status = 'pending'), '[]')) into v_result;
    raise exception 'rollback' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then null;
    -- An unfinished or refused form has no answer yet; sending it says why.
    when others then v_result := null;
  end;
  return v_result;
end
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Drafts: only their writer reads them; removed after 30 days without a change.

create table public.request_drafts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  flow_id uuid not null references public.flows (id) on delete cascade,
  input jsonb not null check (jsonb_typeof(input) = 'object' and octet_length(input::text) <= 20000),
  updated_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index on public.request_drafts (employee_id, tenant_id);
create index on public.request_drafts (flow_id);
alter table public.request_drafts enable row level security;
create policy "a person manages their own drafts" on public.request_drafts for all to authenticated
  using (exists (select 1 from public.employees e where e.id = employee_id
    and e.tenant_id = request_drafts.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'))
  with check (exists (select 1 from public.employees e where e.id = employee_id
    and e.tenant_id = request_drafts.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'));
revoke all on public.request_drafts from public, anon;
grant select, insert, update, delete on public.request_drafts to authenticated;
grant all on public.request_drafts to service_role;

select cron.schedule('request-drafts-cleanup', '40 3 * * *',
  $$delete from public.request_drafts where updated_at < now() - interval '30 days'$$);

-- ---------------------------------------------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage',
  'policy_reminder', 'policy_review', 'request_message'));
select pg_temp.patch('private.push_topic(text)', $a$'iban_decided')$a$, $b$'iban_decided', 'request_message')$b$);

select pg_temp.patch('private.export_tenant_data(uuid,boolean)', $a$'requests', (select$a$,
  $b$'request_messages', (select jsonb_agg(jsonb_build_object('request', m.run_id, 'author_employee_no', e.employee_no,
      'body', m.body, 'at', m.created_at) order by m.run_id, m.created_at)
      from private.request_messages m join public.employees e on e.id = m.author_employee_id
      where m.tenant_id = p_tenant_id),
    'requests', (select$b$);

create function public.request_messages(p_run_id uuid)
returns table (id uuid, author_name text, mine boolean, body text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.request_messages(p_run_id) $$;
create function public.send_request_message(p_run_id uuid, p_body text) returns void
language sql security invoker set search_path = '' as $$ select private.send_request_message(p_run_id, p_body) $$;
create function public.remind_request(p_run_id uuid) returns int
language sql security invoker set search_path = '' as $$ select private.remind_request(p_run_id) $$;
create function public.my_delegation(p_tenant_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.my_delegation(p_tenant_id) $$;
create function public.set_delegation(p_tenant_id uuid, p_on boolean) returns void
language sql security invoker set search_path = '' as $$ select private.set_delegation(p_tenant_id, p_on) $$;
create function public.check_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select private.check_request(p_tenant_id, p_flow_id, p_input) $$;

revoke all on function private.request_party(uuid), private.run_rules(uuid,jsonb), private.reminded_today(uuid,uuid),
  private.flow_delegate(uuid,uuid),
  private.request_messages(uuid), public.request_messages(uuid), private.send_request_message(uuid,text), public.send_request_message(uuid,text), private.remind_request(uuid), public.remind_request(uuid), private.my_delegation(uuid), public.my_delegation(uuid), private.set_delegation(uuid,boolean), public.set_delegation(uuid,boolean), private.check_request(uuid,uuid,jsonb), public.check_request(uuid,uuid,jsonb)
  from public, anon, authenticated;
grant execute on function private.request_messages(uuid), public.request_messages(uuid),
  private.send_request_message(uuid,text), public.send_request_message(uuid,text),
  private.remind_request(uuid), public.remind_request(uuid),
  private.my_delegation(uuid), public.my_delegation(uuid),
  private.set_delegation(uuid,boolean), public.set_delegation(uuid,boolean),
  private.check_request(uuid,uuid,jsonb), public.check_request(uuid,uuid,jsonb)
  to authenticated;

select pg_temp.patch('private.shred_anonymized_tenant()', $a$delete from private.tenant_keys where tenant_id = new.id;$a$,
  $b$delete from private.request_messages where tenant_id = new.id;
  delete from public.request_drafts where tenant_id = new.id;
  delete from private.approval_delegations where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;$b$);
