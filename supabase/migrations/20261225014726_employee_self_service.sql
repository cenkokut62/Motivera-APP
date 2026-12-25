-- Three things the mobile app asked for (decisions 2026-12-25).
-- 1) Employees read the published policies of their firm (doc §7). The firm can keep a policy closed to them and can
--    ask for a confirmation; a new version tells everyone. Drafts and older versions stay with policies.view.
-- 2) Somebody who joins later sees the announcements that are still published and meant for them (changes the decision of
--    2026-12-22, "recipients are fixed at publishing"). They get no notification or reminder for the old ones; a row
--    is written only when they open one, marked late, and stays out of the read rate.
-- 3) A person changes or removes their own photo.

------------------------------------------------------------------------------
-- 1) Policies for employees
------------------------------------------------------------------------------
alter table public.policies
  add column employee_visible boolean not null default true,
  add column require_ack boolean not null default false;
grant update (employee_visible, require_ack) on public.policies to authenticated;

create table public.policy_acks (
  policy_id uuid not null,
  tenant_id uuid not null,
  version int not null,
  employee_id uuid not null,
  acked_at timestamptz not null default now(),
  primary key (policy_id, version, employee_id),
  foreign key (policy_id, tenant_id) references public.policies (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index policy_acks_policy on public.policy_acks (policy_id, tenant_id);
create index policy_acks_employee on public.policy_acks (employee_id, tenant_id);
alter table public.policy_acks enable row level security;
revoke all on public.policy_acks from anon, authenticated;
grant select on public.policy_acks to authenticated;
-- Written by ack_policy only.
create policy "managers and the person read policy acks" on public.policy_acks for select to authenticated
  using (private.has_permission(tenant_id, 'policies.manage') or private.own_card(employee_id));

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published'));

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
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment') then 'tasks'
  end
$$;

-- The caller's own active card in the firm; null for everyone else and while the firm is locked.
create function private.my_card(p_tenant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
$$;

create function private.my_policies(p_tenant_id uuid)
returns table (policy_id uuid, name text, version int, published_at timestamptz, require_ack boolean, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_emp uuid := private.my_card(p_tenant_id);
begin
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select p.id, p.name, v.version, v.published_at, p.require_ack, k.acked_at
  from public.policies p
  join public.policy_versions v on v.policy_id = p.id and v.status = 'published'
  left join public.policy_acks k on k.policy_id = p.id and k.version = v.version and k.employee_id = v_emp
  where p.tenant_id = p_tenant_id and p.employee_visible and private.tenant_has_feature(p_tenant_id, 'flows')
  order by (p.require_ack and k.acked_at is null) desc, p.name;
end
$$;

-- The published version with the values of the caller's organization. Opening it reads its notification.
create function private.open_policy(p_policy_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.policies;
  v public.policy_versions;
  v_emp uuid;
begin
  select * into p from public.policies where id = p_policy_id and employee_visible;
  select * into v from public.policy_versions where policy_id = p.id and status = 'published';
  v_emp := private.my_card(p.tenant_id);
  if v.id is null or v_emp is null or not private.tenant_has_feature(p.tenant_id, 'flows') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind = 'policy_published' and read_at is null and data ->> 'policy_id' = p.id::text;
  return jsonb_build_object('policy_id', p.id, 'name', p.name, 'version', v.version, 'published_at', v.published_at,
    'require_ack', p.require_ack,
    'acked_at', (select k.acked_at from public.policy_acks k
      where k.policy_id = p.id and k.version = v.version and k.employee_id = v_emp),
    'body', v.body,
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'label', x.label, 'topic', x.topic,
        'sentence', x.sentence, 'help', x.help, 'type', x.type, 'unit', x.unit, 'option_labels', x.option_labels,
        'sort', x.sort,
        -- A role is stored by id, which says nothing to the reader.
        'value', case when x.type = 'role'
          then to_jsonb((select r.name from public.roles r where r.tenant_id = p.tenant_id and r.id::text = x.value #>> '{}'))
          else x.value end) order by x.sort, x.code), '[]')
      from (select pp.code, pp.label, pp.topic, pp.sentence, pp.help, pp.type, pp.unit, pp.option_labels, pp.sort,
          coalesce(o.value, pp.value) as value
        from public.policy_parameters pp
        left join public.policy_parameter_overrides o on o.parameter_id = pp.id
          and o.organization_id = (select e.organization_id from public.employees e where e.id = v_emp)
        where pp.policy_version_id = v.id) x));
end
$$;

create function private.ack_policy(p_policy_id uuid, p_version int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.policies;
  v_version int;
  v_emp uuid;
begin
  select * into p from public.policies where id = p_policy_id and employee_visible;
  select version into v_version from public.policy_versions where policy_id = p.id and status = 'published';
  v_emp := private.my_card(p.tenant_id);
  if v_version is null or v_emp is null or not private.tenant_has_feature(p.tenant_id, 'flows') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p.require_ack then
    raise exception 'Bu yönetmelik için onay istenmiyor' using errcode = '22023';
  end if;
  if p_version is distinct from v_version then
    raise exception 'Bu yönetmeliğin yeni sürümü yayınlandı. Yeni sürümü okuyup onaylayın.' using errcode = '55000';
  end if;
  insert into public.policy_acks (policy_id, tenant_id, version, employee_id)
  values (p.id, p.tenant_id, v_version, v_emp)
  on conflict do nothing;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind = 'policy_published' and read_at is null and data ->> 'policy_id' = p.id::text;
end
$$;

-- Who confirmed the published version.
create function private.policy_ack_report(p_policy_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.policies p
    where p.id = p_policy_id and private.has_permission(p.tenant_id, 'policies.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, k.acked_at
  from public.policies p
  join public.policy_versions v on v.policy_id = p.id and v.status = 'published'
  join public.employees e on e.tenant_id = p.tenant_id and e.status <> 'left'
  left join public.policy_acks k on k.policy_id = p.id and k.version = v.version and k.employee_id = e.id
  where p.id = p_policy_id
  order by k.acked_at nulls first, e.first_name, e.last_name;
end
$$;

create function public.my_policies(p_tenant_id uuid)
returns table (policy_id uuid, name text, version int, published_at timestamptz, require_ack boolean, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_policies(p_tenant_id) $$;
create function public.open_policy(p_policy_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.open_policy(p_policy_id) $$;
create function public.ack_policy(p_policy_id uuid, p_version int)
returns void language sql security invoker set search_path = ''
as $$ select private.ack_policy(p_policy_id, p_version) $$;
create function public.policy_ack_report(p_policy_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.policy_ack_report(p_policy_id) $$;

-- Unchanged but for the notification at the end.
create or replace function public.publish_policy_version(p_version_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.policy_versions;
  v_number int;
begin
  select * into v_draft from public.policy_versions where id = p_version_id and status = 'draft' for update;
  if v_draft.id is null or not private.has_permission(v_draft.tenant_id, 'policies.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- A role chosen as a value may have been deleted since.
  perform private.check_policy_value(p.tenant_id, p.type, p.options, coalesce(o.value, p.value))
  from public.policy_parameters p
  left join public.policy_parameter_overrides o on o.parameter_id = p.id
  where p.policy_version_id = v_draft.id;
  perform pg_advisory_xact_lock(hashtext(v_draft.policy_id::text));
  update public.policy_versions set status = 'archived'
  where policy_id = v_draft.policy_id and status = 'published';
  select coalesce(max(version), 0) + 1 into v_number from public.policy_versions where policy_id = v_draft.policy_id;
  update public.policy_versions
  set status = 'published', version = v_number, published_at = now(), published_by = (select auth.uid())
  where id = v_draft.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (v_draft.tenant_id, (select auth.uid()), 'update', 'policy_versions', v_draft.id::text,
    jsonb_build_object('status', 'published', 'version', v_number));
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select p.tenant_id, e.id, 'policy_published', jsonb_build_object('title', p.name, 'policy_id', p.id, 'version', v_number)
  from public.policies p join public.employees e on e.tenant_id = p.tenant_id and e.status <> 'left'
  where p.id = v_draft.policy_id and p.employee_visible and private.tenant_has_feature(p.tenant_id, 'flows');
  return v_number;
end
$$;

-- Adds to each broken rule where it stands: policy_id, policy_version (the one the request was checked with) and
-- rule_code. Read from the request's own flow version, so requests made before today have it too. The code is the
-- check's id when the policy has a rule with that code, otherwise the only policy value its condition reads; a
-- condition that reads several values gets no code. policy_id only when the caller can open the policy.
create function private.violations_with_rule(p_run public.flow_runs, p_node_id text, p_violations jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.item || jsonb_strip_nulls(jsonb_build_object(
    'policy_id', case when x.code is not null and (pol.employee_visible or private.can_view_policies(p_run.tenant_id)) then pol.id end,
    'policy_version', case when x.code is not null then pv.version end,
    'rule_code', x.code)) order by x.n), '[]')
  from (
    select i.item, i.n, (
      select case
        when exists (select 1 from public.policy_parameters pp
          where pp.policy_version_id = p_run.policy_version_id and pp.code = i.item ->> 'id') then i.item ->> 'id'
        else (select min(c.code) from (
          select distinct q #>> '{}' as code
          from public.flow_versions fv,
            jsonb_array_elements(fv.definition -> 'nodes' -> p_node_id -> 'checks') ck,
            jsonb_path_query(ck -> 'ok', 'strict $.**.param') q
          where fv.id = p_run.flow_version_id and ck ->> 'id' = i.item ->> 'id') c
          having count(*) = 1)
      end) as code
    from jsonb_array_elements(coalesce(p_violations, '[]')) with ordinality i(item, n)
  ) x
  left join public.policy_versions pv on pv.id = p_run.policy_version_id
  left join public.policies pol on pol.id = pv.policy_id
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

------------------------------------------------------------------------------
-- 2) Announcements for people who joined later
------------------------------------------------------------------------------
-- late: was not a recipient when it was published.
alter table public.announcement_recipients add column late boolean not null default false;

create function private.announcement_matches(a public.announcements, e public.employees)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select a.tenant_id = e.tenant_id and (a.audience = 'all' or exists (
    select 1 from public.announcement_targets t
    where t.announcement_id = a.id and (t.employee_id = e.id or t.location_id = e.location_id
      or t.department_id = (select p.department_id from public.positions p where p.id = e.position_id))))
$$;

create or replace function private.do_publish_announcement(p_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  v_n int;
begin
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or v.status not in ('draft', 'scheduled') then
    raise exception 'Duyuru zaten yayınlanmış' using errcode = '22023';
  end if;
  insert into public.announcement_recipients (announcement_id, tenant_id, employee_id)
  select v.id, v.tenant_id, e.id
  from public.employees e
  where e.tenant_id = v.tenant_id and e.status <> 'left' and private.announcement_matches(v, e);
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'Bu seçimde alıcı bulunamadı' using errcode = '22023';
  end if;
  update public.announcements set status = 'published', published_at = now(), publish_at = null where id = v.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r where r.announcement_id = v.id;
  return v_n;
end
$$;

-- The caller's card when they may read this published announcement; otherwise null.
create function private.announcement_reader(p_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.announcements a
  join public.employees e on e.tenant_id = a.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where a.id = p_id and a.status = 'published' and private.tenant_has_feature(a.tenant_id, 'announcements')
    and (exists (select 1 from public.announcement_recipients r where r.announcement_id = a.id and r.employee_id = e.id)
      or private.announcement_matches(a, e))
$$;

create function private.join_announcement(p_id uuid, p_employee_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.announcement_recipients (announcement_id, tenant_id, employee_id, late)
  select a.id, a.tenant_id, p_employee_id, true from public.announcements a where a.id = p_id
  on conflict do nothing
$$;

create or replace function private.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz,
  acked_at timestamptz, summary text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at,
    left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      a.body, '\[([^\]]*)\]\([^)]*\)', '\1', 'g'),
      '(^|\n)\s*(#{1,6}|>|-{3,}|[-*]|[0-9]+\.)\s*', '\1', 'g'),
      '(\*\*|~~|\*)', '', 'g'),
      '\s+', ' ', 'g')), 140) as summary
  from public.employees e
  join public.announcements a on a.tenant_id = e.tenant_id and a.status = 'published'
  left join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = e.id
  where e.tenant_id = p_tenant_id and (r.employee_id is not null or private.announcement_matches(a, e)) and private.tenant_has_feature(p_tenant_id, 'announcements') and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by a.published_at desc
  limit 100
$$;

create or replace function private.open_announcement(p_id uuid)
returns table (id uuid, title text, body text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz, acked_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_emp uuid;
begin
  v_emp := private.announcement_reader(p_id);
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.join_announcement(p_id, v_emp);
  update public.announcement_recipients set read_at = now() where announcement_id = p_id and employee_id = v_emp and read_at is null;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind in ('announcement', 'announcement_reminder') and read_at is null and data ->> 'announcement_id' = p_id::text;
  return query
  select a.id, a.title, a.body, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at
  from public.announcements a join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = v_emp
  where a.id = p_id;
end
$$;

create or replace function private.ack_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp uuid := private.announcement_reader(p_id);
begin
  if v_emp is null or not exists (select 1 from public.announcements a where a.id = p_id and a.require_ack) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.join_announcement(p_id, v_emp);
  update public.announcement_recipients set acked_at = coalesce(acked_at, now()), read_at = coalesce(read_at, now())
  where announcement_id = p_id and employee_id = v_emp;
end
$$;

create or replace function private.vote_announcement(p_id uuid, p_choices int[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.announcement_polls;
  v_emp uuid;
  v_choices int[] := array(select distinct c from unnest(p_choices) c where c is not null order by c);
begin
  v_emp := private.announcement_reader(p_id);
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.announcement_polls where announcement_id = p_id for update;
  if p.announcement_id is null then
    raise exception 'Bu duyuruda anket yok' using errcode = '22023';
  end if;
  if cardinality(v_choices) = 0 or (not p.multiple and cardinality(v_choices) > 1)
    or v_choices[1] < 1 or v_choices[cardinality(v_choices)] > cardinality(p.options) then
    raise exception 'Seçiminiz geçersiz' using errcode = '22023';
  end if;
  perform private.join_announcement(p_id, v_emp);
  insert into public.announcement_poll_votes (announcement_id, tenant_id, employee_id, choices)
  values (p_id, p.tenant_id, v_emp, case when not p.anonymous then v_choices end)
  on conflict do nothing;
  if not found then
    raise exception 'Oyunuz zaten kayıtlı' using errcode = '22023';
  end if;
  update public.announcement_polls set voters = voters + 1,
    counts = array(select c + (n = any (v_choices))::int from unnest(counts) with ordinality x(c, n) order by n)
  where announcement_id = p_id;
end
$$;

create or replace function private.announcement_poll(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  p public.announcement_polls;
  v_emp uuid;
  v_manager boolean;
  v_vote public.announcement_poll_votes;
begin
  select * into v from public.announcements where id = p_id;
  v_manager := v.id is not null and private.has_permission(v.tenant_id, 'announcements.manage');
  v_emp := private.announcement_reader(p_id);
  if v_emp is null and not v_manager then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.announcement_polls where announcement_id = v.id;
  if p.announcement_id is null then
    return null;
  end if;
  select * into v_vote from public.announcement_poll_votes where announcement_id = v.id and employee_id = v_emp;
  return jsonb_build_object('question', p.question, 'options', to_jsonb(p.options), 'multiple', p.multiple,
    'anonymous', p.anonymous, 'can_vote', v_emp is not null and v_vote.employee_id is null,
    'voted', v_vote.employee_id is not null, 'my_choices', to_jsonb(v_vote.choices),
    'voters', case when v_manager or v_vote.employee_id is not null then p.voters end,
    'counts', case when (v_manager or v_vote.employee_id is not null) and (not p.anonymous or p.voters >= 3)
      then to_jsonb(p.counts) end);
end
$$;

create or replace function private.send_announcement_reminder(v public.announcements)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select v.tenant_id, r.employee_id, 'announcement_reminder', jsonb_build_object('title', v.title, 'announcement_id', v.id)
  from public.announcement_recipients r
  join public.employees e on e.id = r.employee_id and e.status <> 'left'
  where r.announcement_id = v.id and not r.late and (r.read_at is null or (v.require_ack and r.acked_at is null));
  get diagnostics v_n = row_count;
  if v_n > 0 then
    update public.announcements set last_reminded_at = now() where id = v.id;
  end if;
  return v_n;
end
$$;

create or replace function private.list_announcements(p_tenant_id uuid)
returns table (id uuid, title text, status text, audience text, kind text, require_ack boolean, created_at timestamptz,
  published_at timestamptz, recipients int, read int, acked int, publish_at timestamptz, last_reminded_at timestamptz,
  auto_remind boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select a.id, a.title, a.status, a.audience, a.kind, a.require_ack, a.created_at, a.published_at,
    count(r.employee_id)::int, count(r.read_at)::int, count(r.acked_at)::int, a.publish_at, a.last_reminded_at,
    a.auto_remind
  from public.announcements a
  left join public.announcement_recipients r on r.announcement_id = a.id and not r.late
  where a.tenant_id = p_tenant_id
  group by a.id
  order by a.created_at desc
  limit 200;
end
$$;

-- With the people who joined later, also the ones who have not opened it.
drop function public.announcement_report(uuid);
drop function private.announcement_report(uuid);
create function private.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz, late boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.announcements a
    where a.id = p_id and private.has_permission(a.tenant_id, 'announcements.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, r.read_at, r.acked_at, coalesce(r.late, true)
  from public.announcements a
  join public.employees e on e.tenant_id = a.tenant_id
  left join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = e.id
  where a.id = p_id and (r.employee_id is not null
    or (a.status = 'published' and e.status <> 'left' and private.announcement_matches(a, e)))
  order by coalesce(r.late, true), r.acked_at nulls first, r.read_at nulls first, e.first_name, e.last_name;
end
$$;
create function public.announcement_report(p_id uuid)
returns table (employee_id uuid, full_name text, read_at timestamptz, acked_at timestamptz, late boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.announcement_report(p_id) $$;

------------------------------------------------------------------------------
-- 3) The person's own photo
------------------------------------------------------------------------------
-- The phone cannot shrink a photo without a new build of the app.
update storage.buckets set file_size_limit = 5242880 where id = 'avatars';

-- {tenant_id}/{employee_id}.webp|jpg|png of the caller's own card, whether or not the card points at it yet.
create function private.is_own_avatar(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    where e.user_id = (select auth.uid()) and private.own_card(e.id)
      and p_name in (e.tenant_id || '/' || e.id || '.webp', e.tenant_id || '/' || e.id || '.jpg',
        e.tenant_id || '/' || e.id || '.png'))
$$;

create policy "people read their own avatar file" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.is_own_avatar(name));
create policy "people upload their own avatar" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and private.is_own_avatar(name));
create policy "people replace their own avatar" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and private.is_own_avatar(name))
  with check (bucket_id = 'avatars' and private.is_own_avatar(name));
create policy "people remove their own avatar" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and private.is_own_avatar(name));

-- Writes avatar_path and nothing else; null removes the photo from the card.
create function private.set_my_avatar(p_employee_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.own_card(p_employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_path is not null and (not private.is_own_avatar(p_path) or split_part(p_path, '/', 2) not like p_employee_id || '.%') then
    raise exception 'Fotoğrafın dosya yolu geçersiz' using errcode = '22023';
  end if;
  update public.employees set avatar_path = p_path where id = p_employee_id;
end
$$;
create function public.set_my_avatar(p_employee_id uuid, p_path text)
returns void language sql security invoker set search_path = ''
as $$ select private.set_my_avatar(p_employee_id, p_path) $$;

------------------------------------------------------------------------------
-- Rights
------------------------------------------------------------------------------
revoke all on function private.my_card(uuid), private.violations_with_rule(public.flow_runs, text, jsonb),
  private.announcement_matches(public.announcements, public.employees), private.announcement_reader(uuid),
  private.join_announcement(uuid, uuid) from public, anon, authenticated;
revoke all on function
  private.my_policies(uuid), public.my_policies(uuid), private.open_policy(uuid), public.open_policy(uuid),
  private.ack_policy(uuid, int), public.ack_policy(uuid, int), private.policy_ack_report(uuid), public.policy_ack_report(uuid),
  private.announcement_report(uuid), public.announcement_report(uuid), private.is_own_avatar(text),
  private.set_my_avatar(uuid, text), public.set_my_avatar(uuid, text) from public, anon, authenticated;
grant execute on function
  private.my_policies(uuid), public.my_policies(uuid), private.open_policy(uuid), public.open_policy(uuid),
  private.ack_policy(uuid, int), public.ack_policy(uuid, int), private.policy_ack_report(uuid), public.policy_ack_report(uuid),
  private.announcement_report(uuid), public.announcement_report(uuid), private.is_own_avatar(text),
  private.set_my_avatar(uuid, text), public.set_my_avatar(uuid, text) to authenticated;
