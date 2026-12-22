-- Support access (decision 2026-12-22, doc §18 and §22.3): the Motivera team works in a firm's panel.
-- * The firm opens the door for 1, 7 or 30 days (tenants.support_access_until) and closes it whenever it wants.
-- * An HQ person with hq.tenants.access then starts a session with a reason. It lasts at most one hour and never
--   longer than the firm's permission or the sign-in it was started with; going on needs a new reason.
-- * The session belongs to one sign-in (JWT session_id, 2FA): the person's other sign-ins get nothing from it.
-- * has_permission is the one place that lets the person in, so every screen and policy follows. Closed there:
--   payroll, special data, discipline, personal details (the SGK number is the TCKN for many people), staff
--   documents and request files (identity cards, health reports), and everything about accounts and codes.
-- * Chat, billing, the data copy and the panel address stay closed: they ask for a member or the owner.
-- * Everything written during a session carries its id in audit_log; the firm reads name, reason and actions.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.tenants.access', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.tenants.access' from public.hq_roles r where r.name = 'Yönetici';

-- Not updatable by clients: only set_support_access writes it. The change lands in audit_log like the other settings.
alter table public.tenants add column support_access_until timestamptz;
grant select (support_access_until) on public.tenants to authenticated;

create table private.support_sessions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  -- As it was then: the firm can still read who it was after the person leaves the team.
  user_name text not null,
  auth_session_id uuid not null,
  reason text not null check (length(reason) between 10 and 500),
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  ended_at timestamptz
);
alter table private.support_sessions enable row level security;
revoke all on private.support_sessions from public, anon, authenticated;
create index support_sessions_tenant on private.support_sessions (tenant_id, started_at desc);
create unique index support_sessions_one_open on private.support_sessions (user_id) where ended_at is null;

/** The caller's open support session (in this firm, or in any), else null. Checked on every call, so nothing has to expire it. */
create function private.support_session_id(p_tenant_id uuid default null)
returns uuid
-- plpgsql: called per row, and its plans are kept between calls.
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- Most HQ requests have no open session: they stop here.
  if auth.jwt() ->> 'aal' is distinct from 'aal2' or not exists (
    select 1 from private.support_sessions s
    where s.user_id = auth.uid() and s.ended_at is null and s.ends_at > now()
      and (p_tenant_id is null or s.tenant_id = p_tenant_id)) then
    return null;
  end if;
  select s.id into v_id
  from private.support_sessions s
  join public.tenants t on t.id = s.tenant_id
  where s.user_id = auth.uid()
    and s.auth_session_id::text = auth.jwt() ->> 'session_id'
    and s.ended_at is null and s.ends_at > now()
    and (p_tenant_id is null or s.tenant_id = p_tenant_id)
    and t.status in ('trial', 'active') and t.support_access_until > now()
    -- Signing out of HQ ends it too.
    and exists (select 1 from auth.sessions a where a.id = s.auth_session_id);
  if v_id is null or not private.hq_has_permission('hq.tenants.access') then
    return null;
  end if;
  return v_id;
end
$$;

create or replace function private.has_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    -- Panel sign-ins are aal1, so only HQ sign-ins pay for the lookup. The session decides alone, also for an HQ
    -- person who is a member of the firm.
    when (select auth.jwt() ->> 'aal') = 'aal2' and private.support_session_id(p_tenant_id) is not null then
      p_key !~ '^employees\.(payroll|special|discipline|personal|documents)\.'
        and p_key not in ('employees.create', 'members.invite')
    else exists (
      select 1
      from public.tenants t
      where t.id = p_tenant_id
        and (
          (t.owner_user_id = (select auth.uid())
            and (t.status in ('trial', 'active')
              or (t.status in ('locked', 'anonymization_ready') and p_key = 'panel.access')))
          or (t.status in ('trial', 'active') and exists (
            select 1
            from public.role_assignments ra
            join public.role_permissions rp on rp.role_id = ra.role_id
            where ra.tenant_id = p_tenant_id
              and ra.user_id = (select auth.uid())
              and ra.scope_type = 'tenant'
              and rp.permission_key = p_key))
        )
    )
  end
$$;

/** Unchanged but for the session line: a scoped role of the HQ person's own opens nothing more. */
create or replace function private.scoped_access(p_employee_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    join public.positions p on p.id = e.position_id
    left join public.teams tm on tm.id = p.team_id
    join public.permissions pk on pk.key = p_key and pk.scopable
    join public.role_assignments ra on ra.tenant_id = e.tenant_id and ra.user_id = (select auth.uid())
      and ra.scope_type <> 'tenant'
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    where e.id = p_employee_id
      and ((select auth.jwt() ->> 'aal') is distinct from 'aal2' or private.support_session_id(e.tenant_id) is null)
      and case ra.scope_type
        when 'organization' then e.organization_id = ra.scope_id
        when 'location' then coalesce(e.location_id, p.location_id) = ra.scope_id
        when 'department' then ra.scope_id in (p.department_id, tm.department_id)
        when 'team' then p.team_id = ra.scope_id
        when 'own_team' then e.id in (select private.subordinates(e.tenant_id))
        else false
      end
  )
$$;

create or replace function private.user_tenant_ids()
returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select tm.tenant_id
  from public.tenant_members tm
  where tm.user_id = (select auth.uid())
  union
  select s.tenant_id from private.support_sessions s where s.id = private.support_session_id()
$$;

-- These two asked for a membership row themselves.
create or replace function private.overview(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_out jsonb := '{}'::jsonb;
  v_me_json jsonb;
  v_firm jsonb := '{}'::jsonb;
begin
  select e.id into v_me from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me is null and not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id) and not exists (
      select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_me is not null then
    v_me_json := jsonb_build_object(
      'approvals', (select count(*) from private.my_approvals(p_tenant_id)),
      'tasks', (select count(*) from private.my_checklist_tasks(p_tenant_id)),
      'tasks_overdue', (select count(*) from private.my_checklist_tasks(p_tenant_id) t where t.overdue),
      'documents', (select count(*) from public.company_documents d
        where d.tenant_id = p_tenant_id and d.status = 'active' and d.requires_ack
          and (d.audience = 'all' or private.document_targets_employee(d.id, v_me))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = v_me)),
      'assets', (select count(*) from public.asset_assignments s
        where s.employee_id = v_me and s.returned_at is null and s.confirmed_at is null));
    v_out := v_out || jsonb_build_object('me', v_me_json);
  end if;

  if v_me is not null then
    v_firm := v_firm || jsonb_build_object(
      'on_leave', coalesce((select jsonb_agg(x.full_name) from (
        select distinct c.full_name from private.leave_calendar(p_tenant_id, v_today, v_today) c
        where not c.pending order by c.full_name limit 8) x), '[]'::jsonb),
      'celebrations', coalesce((select jsonb_agg(jsonb_build_object('name', c.first_name || ' ' || c.last_name,
          'kind', c.kind)) from private.my_celebrations(p_tenant_id) c where c.on_date = v_today), '[]'::jsonb));
  end if;

  if private.has_permission(p_tenant_id, 'employees.view') then
    v_firm := v_firm || jsonb_build_object(
      'headcount', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'),
      'joined', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'
        and e.hire_date between v_today - 30 and v_today),
      'probation_ending', (select count(*) from public.employees e where e.tenant_id = p_tenant_id
        and e.status <> 'left' and e.probation_end_date between v_today and v_today + 30));
  end if;
  if private.has_permission(p_tenant_id, 'flows.view') then
    v_firm := v_firm || jsonb_build_object('requests_waiting',
      (select count(*) from public.flow_runs r where r.tenant_id = p_tenant_id and r.status = 'waiting'));
  end if;
  if private.has_permission(p_tenant_id, 'documents.manage') then
    v_firm := v_firm || jsonb_build_object(
      'documents_expiring', (select count(*) from public.company_documents d
        where d.tenant_id = p_tenant_id and d.status = 'active' and d.valid_until <= v_today + 30),
      'documents_unconfirmed', (select count(*) from public.employees e
        join public.company_documents d on d.tenant_id = e.tenant_id and d.status = 'active' and d.requires_ack
        where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
          and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id)));
  end if;
  if private.has_permission(p_tenant_id, 'checklists.manage') then
    v_firm := v_firm || jsonb_build_object(
      'checklists_open', (select count(*) from public.checklist_runs r
        where r.tenant_id = p_tenant_id and r.status = 'open'),
      'checklists_overdue', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
        where t.tenant_id = p_tenant_id and t.due_on < v_today and not private.checklist_task_done(t, r.employee_id)));
  end if;
  if private.has_permission(p_tenant_id, 'assets.manage') then
    v_firm := v_firm || jsonb_build_object(
      'assets_out', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null),
      'assets_unconfirmed', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null and s.confirmed_at is null),
      'assets_with_leavers', (select count(*) from public.asset_assignments s
        join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id and s.returned_at is null and e.status = 'left'));
  end if;
  return v_out || jsonb_build_object('firm', v_firm);
end
$$;

create or replace function private.leave_calendar(p_tenant_id uuid, p_from date, p_to date)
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
  if not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id) and not exists (select 1 from public.employees e
      where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid())) then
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

create or replace function private.request_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.flow_run_files f
    join public.flow_runs r on r.id = f.run_id
    where f.file_path = p_name
      and ((private.has_permission(f.tenant_id, 'flows.view') and private.support_session_id(f.tenant_id) is null)
        or private.is_my_employee(r.subject_employee_id)
        or exists (select 1 from public.flow_approvals a
          where a.run_id = r.id and private.is_my_employee(a.approver_employee_id))))
$$;

-- ---------------------------------------------------------------- flows that read closed data
/** Reads salary, discipline or personal details: results of such a flow can give the closed value away. */
create function private.flow_reads_closed(p_definition jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(jsonb_path_exists(p_definition,
    '$.nodes.* ? (@.type == "read" && (@.source == "salary" || @.source == "discipline" ||
      @.fields.* like_regex "^(sgk_no|mobile_phone|personal_email|birth_date|gender|nationality|marital_status|children_count|address|city|district|retired|military_status|school|emergency_.*)$"))'), false)
$$;

create function private.support_hides_run(p_run_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
    where r.id = p_run_id and private.flow_reads_closed(v.definition))
$$;

/** Unchanged but for the session line: the outcome of a hidden run could give the closed value away. */
create or replace function private.money_request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, detail text, field_label text,
  amount numeric, state text, started_at timestamptz, ended_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name,
    x.detail, m.v ->> 'label', x.amount,
    case when r.status = 'completed' then r.outcome when r.status = 'running' then 'waiting' else r.status end,
    r.started_at, r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  cross join lateral jsonb_array_elements(v.definition -> 'form' -> 'fields') m(v)
  cross join lateral (
    -- Choices made in the form, such as the expense type.
    select (select string_agg(r.context -> 'input' ->> (l.v ->> 'key'), ', ')
        from jsonb_array_elements(v.definition -> 'form' -> 'fields') l(v) where l.v ->> 'type' = 'list') as detail,
      (r.context -> 'input' ->> (m.v ->> 'key'))::numeric as amount
    where m.v ->> 'type' = 'money' and jsonb_typeof(r.context -> 'input' -> (m.v ->> 'key')) = 'number'
    union all
    -- One row per expense line, in TL; a foreign amount is named next to the type.
    select (i ->> 'category') || case when i ->> 'currency' = 'TRY' then ''
        else ' (' || (i ->> 'amount') || ' ' || (i ->> 'currency') || ')' end, (i ->> 'total')::numeric
    from jsonb_array_elements(case when m.v ->> 'type' = 'expense_lines'
      then coalesce(r.context #> array['input', m.v ->> 'key', 'items'], '[]') else '[]' end) i
  ) x
  left join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where r.tenant_id = p_tenant_id
    and (private.support_session_id(p_tenant_id) is null or not private.support_hides_run(r.id))
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  order by r.started_at desc
  limit 2000;
end
$$;

create policy "support sees no run that read closed data" on public.flow_runs as restrictive for select to authenticated
  using ((select private.support_session_id()) is null or not private.support_hides_run(id));
create policy "support sees no step that read closed data" on public.flow_run_steps as restrictive for select to authenticated
  using ((select private.support_session_id()) is null or not private.support_hides_run(run_id));

-- The story of a request quotes the rules it broke, limits included.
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
    or private.is_my_employee(v_run.subject_employee_id)
    or v_run.started_by = (select auth.uid())
    or exists (select 1 from public.flow_approvals a
      where a.run_id = v_run.id and private.is_my_employee(a.approver_employee_id)), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select ev.at, ev.kind, ev.actor_name, ev.detail
  from (
    select v_run.started_at as at, 'started'::text as kind,
      (select nullif(btrim(e.first_name || ' ' || e.last_name), '') from public.employees e where e.id = v_run.subject_employee_id) as actor_name,
      '{}'::jsonb as detail
    union all
    select s.at, case when jsonb_array_length(coalesce(s.output -> 'violations', '[]')) = 0 then 'rules_passed' else 'rules_failed' end,
      null, jsonb_build_object('violations', coalesce(s.output -> 'violations', '[]'))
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

-- Publishing, and the test mode, which publishes a copy and rolls it back.
create function private.guard_support_flow()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.status = 'published' and private.flow_reads_closed(new.definition)
    and private.support_session_id(new.tenant_id) is not null then
    raise exception 'Maaş, disiplin veya kişisel bilgi okuyan akış destek oturumunda denenemez ve yayınlanamaz'
      using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger guard_support_flow before insert or update of status, definition on public.flow_versions
  for each row execute function private.guard_support_flow();

-- A support ticket is the firm's own voice.
create function private.guard_support_ticket()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if private.support_session_id(new.tenant_id) is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger guard_support_ticket before insert on private.support_tickets
  for each row execute function private.guard_support_ticket();

-- ---------------------------------------------------------------- audit
-- 'view': a page opened in a support session, as the panel reports it.
alter table public.audit_log drop constraint audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check
  check (action in ('insert', 'update', 'delete', 'reveal', 'export', 'view'));
-- No reference: the log outlives the session row when a firm is anonymized.
alter table public.audit_log add column support_session_id uuid;
create index audit_log_support_session on public.audit_log (support_session_id, id desc)
  where support_session_id is not null;

create function private.tag_support_audit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.tenant_id is not null then
    new.support_session_id := private.support_session_id(new.tenant_id);
  end if;
  return new;
end
$$;
create trigger tag_support_audit before insert on public.audit_log
  for each row execute function private.tag_support_audit();

-- Tables without an audit trigger of their own: recorded while the change is made in a support session.
create function private.write_support_audit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  if private.support_session_id((v_row ->> 'tenant_id')::uuid) is not null then
    insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
    values ((v_row ->> 'tenant_id')::uuid, (select auth.uid()), lower(tg_op), tg_table_name,
      coalesce(v_row ->> 'id', v_row ->> 'announcement_id', v_row ->> 'document_id', v_row ->> 'tenant_id'),
      case when tg_op = 'UPDATE' then jsonb_build_object('changed', (select jsonb_agg(n.key order by n.key)
        from jsonb_each(to_jsonb(new)) n where n.value is distinct from to_jsonb(old) -> n.key)) end);
  end if;
  return null;
end
$$;
do $$
declare
  t text;
begin
  foreach t in array array['announcements', 'announcement_polls', 'announcement_targets', 'celebration_settings',
    'cost_centers', 'salary_bands', 'document_targets', 'flow_versions', 'policy_versions'] loop
    execute format('create trigger support_audit after insert or update or delete on public.%I
      for each row execute function private.write_support_audit()', t);
  end loop;
end
$$;

-- The firm reads the name of somebody who worked in its panel.
create or replace function private.audit_people(p_tenant_id uuid)
returns table (user_id uuid, name text, hq boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hq boolean := private.hq_has_permission(
    case when p_tenant_id is null then 'hq.staff.view' else 'hq.tenants.view' end);
begin
  if not v_hq and not private.has_permission(p_tenant_id, 'audit.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  -- One index step per person instead of reading the whole log.
  with recursive a(u) as (
    (select l.actor_user_id from public.audit_log l
     where l.tenant_id = p_tenant_id and l.actor_user_id is not null order by l.actor_user_id limit 1)
    union all
    select (select l.actor_user_id from public.audit_log l
            where l.tenant_id = p_tenant_id and l.actor_user_id > a.u order by l.actor_user_id limit 1)
    from a where a.u is not null
  ), people as (
    select a.u from a where a.u is not null
    union
    -- HQ's own records are few.
    select l.actor_user_id from public.audit_log l
    where p_tenant_id is null and l.tenant_id is null and l.actor_user_id is not null
  )
  select a.u,
    coalesce(e.full_name, case when v_hq then coalesce(nullif(p.full_name, ''), p.email) end,
      (select s.user_name || ' (Motivera)' from private.support_sessions s
        where s.tenant_id = p_tenant_id and s.user_id = a.u order by s.started_at desc limit 1)),
    e.full_name is null and exists (select 1 from public.hq_staff s where s.user_id = a.u)
  from people a
  left join lateral (select c.first_name || ' ' || c.last_name as full_name from public.employees c
    where c.tenant_id = p_tenant_id and c.user_id = a.u limit 1) e on true
  left join public.user_profiles p on p.user_id = a.u
  order by 2;
end
$$;

-- ---------------------------------------------------------------- the firm's side
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session'));

/** Opens the firm's panel to the Motivera team for 1, 7 or 30 days, or closes it now (null). Never from inside a session. */
create function private.set_support_access(p_tenant_id uuid, p_days integer)
returns timestamptz
language plpgsql security definer
set search_path = ''
as $$
declare
  v_until timestamptz := now() + make_interval(days => p_days);
begin
  if not private.has_permission(p_tenant_id, 'settings.edit') or private.support_session_id(p_tenant_id) is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_days is not null and p_days not in (1, 7, 30) then
    raise exception 'invalid duration' using errcode = '22023';
  end if;
  update public.tenants set support_access_until = v_until where id = p_tenant_id;
  -- Closing ends open sessions; a shorter permission shortens them.
  update private.support_sessions s
  set ends_at = least(s.ends_at, coalesce(v_until, now())), ended_at = case when v_until is null then now() end
  where s.tenant_id = p_tenant_id and s.ended_at is null and s.ends_at > now();
  perform realtime.send(jsonb_build_object('table', 'tenants'), 'changed', 'tenant:' || p_tenant_id || ':access', true);
  return v_until;
end
$$;

/** Until when the panel is open and the last 100 sessions, for the firm and for HQ. */
create function private.support_access(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not (private.has_permission(p_tenant_id, 'settings.edit') or private.has_permission(p_tenant_id, 'audit.view')
      or private.hq_has_permission('hq.tenants.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'until', (select t.support_access_until from public.tenants t
      where t.id = p_tenant_id and t.support_access_until > now()),
    -- shortcut: the newest 100, page when a firm gets near that.
    'sessions', coalesce((select jsonb_agg(to_jsonb(x) order by x.started_at desc) from (
      select s.id, s.user_name as name, s.reason, s.started_at, least(s.ended_at, s.ends_at) as ends_at,
        s.ended_at is null and s.ends_at > now() as open,
        count(l.id) filter (where l.action <> 'view') as actions, count(l.id) filter (where l.action = 'view') as views
      from private.support_sessions s
      left join public.audit_log l on l.support_session_id = s.id
      where s.tenant_id = p_tenant_id
      group by s.id order by s.started_at desc limit 100) x), '[]'));
end
$$;

/** What was done in one session, newest first: names of tables and fields, never values. */
create function private.support_session_entries(p_session_id uuid)
returns table (id bigint, created_at timestamptz, actor_user_id uuid, action text, table_name text, record_id text, detail jsonb)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_tenant uuid := (select s.tenant_id from private.support_sessions s where s.id = p_session_id);
begin
  if v_tenant is null or not (private.has_permission(v_tenant, 'settings.edit')
      or private.has_permission(v_tenant, 'audit.view') or private.hq_has_permission('hq.tenants.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select l.id, l.created_at, l.actor_user_id, l.action, l.table_name, l.record_id, l.detail
  from public.audit_log l where l.support_session_id = p_session_id order by l.id desc limit 1000;
end
$$;

-- ---------------------------------------------------------------- the Motivera side
create function private.hq_start_support_session(p_tenant_id uuid, p_reason text)
returns table (id uuid, slug text, ends_at timestamptz)
language plpgsql security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := (select auth.uid());
  v_login uuid := nullif((select auth.jwt() ->> 'session_id'), '')::uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_name text := (select nullif(btrim(p.full_name), '') from public.user_profiles p where p.user_id = v_me);
  t public.tenants;
  s private.support_sessions;
begin
  if not private.hq_has_permission('hq.tenants.access') or v_login is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(v_reason) not between 10 and 500 then
    raise exception 'Gerekçe 10 ile 500 karakter arasında olmalı' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Firma adınızı görür, önce adınızı yazın' using errcode = '22023';
  end if;
  -- share: the firm cannot close its permission between this check and the new session.
  select * into t from public.tenants x where x.id = p_tenant_id for share;
  if t.id is null or t.status not in ('trial', 'active') or t.support_access_until is null
    or t.support_access_until <= now() then
    raise exception 'Firma destek erişimini açmamış' using errcode = '55000';
  end if;
  update private.support_sessions x set ended_at = least(now(), x.ends_at) where x.user_id = v_me and x.ended_at is null;
  insert into private.support_sessions (tenant_id, user_id, user_name, auth_session_id, reason, ends_at)
  values (p_tenant_id, v_me, v_name, v_login, v_reason, least(now() + interval '1 hour', t.support_access_until,
    to_timestamp(((select auth.jwt()) ->> 'exp')::double precision)))
  returning * into s;
  insert into public.notifications (tenant_id, employee_id, kind)
  select p_tenant_id, e.id, 'support_session' from public.employees e
  where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
    and private.user_has_permission(p_tenant_id, e.user_id, 'settings.edit');
  return query select s.id, t.slug, s.ends_at;
end
$$;

create function private.end_support_session(p_session_id uuid)
returns void
language sql security definer
set search_path = ''
as $$
  update private.support_sessions s set ended_at = least(now(), s.ends_at)
  where s.id = p_session_id and s.user_id = (select auth.uid()) and s.ended_at is null
$$;

/** A page opened in the panel during a session; ids only. Outside a session it does nothing. */
create function private.support_page_view(p_tenant_id uuid, p_page text, p_record_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if private.support_session_id(p_tenant_id) is null then
    return;
  end if;
  if p_page is null or p_page !~ '^[a-z-]{1,40}$' then
    raise exception 'invalid page' using errcode = '22023';
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'view', 'panel_page', p_record_id::text, jsonb_build_object('field', p_page));
end
$$;

create function public.set_support_access(p_tenant_id uuid, p_days integer) returns timestamptz
language sql set search_path = '' as $$ select private.set_support_access(p_tenant_id, p_days) $$;
create function public.support_access(p_tenant_id uuid) returns jsonb
language sql stable set search_path = '' as $$ select private.support_access(p_tenant_id) $$;
create function public.support_session_entries(p_session_id uuid)
returns table (id bigint, created_at timestamptz, actor_user_id uuid, action text, table_name text, record_id text, detail jsonb)
language sql stable set search_path = '' as $$ select * from private.support_session_entries(p_session_id) $$;
create function public.hq_start_support_session(p_tenant_id uuid, p_reason text)
returns table (id uuid, slug text, ends_at timestamptz)
language sql set search_path = '' as $$ select * from private.hq_start_support_session(p_tenant_id, p_reason) $$;
create function public.end_support_session(p_session_id uuid) returns void
language sql set search_path = '' as $$ select private.end_support_session(p_session_id) $$;
create function public.support_page_view(p_tenant_id uuid, p_page text, p_record_id uuid default null) returns void
language sql set search_path = '' as $$ select private.support_page_view(p_tenant_id, p_page, p_record_id) $$;

do $$
declare
  f text;
begin
  foreach f in array array['set_support_access(uuid, integer)', 'support_access(uuid)', 'support_session_entries(uuid)',
    'hq_start_support_session(uuid, text)', 'end_support_session(uuid)', 'support_page_view(uuid, text, uuid)'] loop
    execute format('revoke execute on function private.%s, public.%1$s from public, anon', f);
    execute format('grant execute on function private.%s, public.%1$s to authenticated', f);
  end loop;
  foreach f in array array['support_session_id(uuid)', 'support_hides_run(uuid)', 'flow_reads_closed(jsonb)',
    'guard_support_flow()', 'guard_support_ticket()', 'tag_support_audit()', 'write_support_audit()'] loop
    execute format('revoke execute on function private.%s from public, anon', f);
  end loop;
end
$$;
-- Called from policies.
grant execute on function private.support_session_id(uuid), private.support_hides_run(uuid) to authenticated;
