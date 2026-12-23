-- Package contents (doc §15): HQ picks the modules of a package, and the firm's panel, mobile app and scheduled
-- jobs follow the package of its subscription. A firm without a live subscription (trial, or activated by HQ) has
-- everything. Closing a module hides it and stops new work in it; nothing is deleted, running requests finish,
-- and the owner's data export still covers all of it.

------------------------------------------------------------------------------
-- The list of features and what belongs to them
------------------------------------------------------------------------------
create function private.all_features()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    -- sync:features:start
    'hr_documents', 'hr_checklists', 'hr_payroll', 'hr_fields', 'hr_discipline', 'hr_special',
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports'
    -- sync:features:end
  ]
$$;

-- Null: part of every package.
create function private.permission_feature(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key like 'employees.documents.%' then 'hr_documents'
    when p_key like 'employees.payroll.%' then 'hr_payroll'
    when p_key like 'employees.special.%' then 'hr_special'
    when p_key like 'employees.discipline.%' then 'hr_discipline'
    when p_key like 'employees.leave.%' or p_key = 'calendars.manage' then 'leave'
    when p_key = 'employees.fields.manage' then 'hr_fields'
    when p_key = 'checklists.manage' then 'hr_checklists'
    when p_key like 'flows.%' or p_key like 'policies.%' then 'flows'
    when p_key = 'announcements.manage' then 'announcements'
    when p_key = 'documents.manage' then 'documents'
    when p_key = 'assets.manage' then 'assets'
  end
$$;

create function private.template_feature(p_policy_template_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_policy_template_key in ('advance', 'expense') then p_policy_template_key
    when p_policy_template_key like '%\_leave' then 'leave'
    else 'flows'
  end
$$;

-- A request type belongs to the module of the policy it stands on; a flow of the firm's own to "flows".
create function private.flow_feature(p_flow_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.template_feature((select p.template_key from public.flows f
    join public.policies p on p.id = f.policy_id where f.id = p_flow_id))
$$;

------------------------------------------------------------------------------
-- Packages: contents and how the price card presents them
------------------------------------------------------------------------------
alter table public.plans
  -- Packages sold until now contain everything.
  add column features text[] not null default private.all_features()
    constraint plans_features_known check (features <@ private.all_features())
    constraint plans_features_needs check (
      not features && array['leave', 'advance', 'expense'] or 'flows' = any (features)),
  add column tagline text check (length(tagline) <= 80),
  add column badge text check (length(badge) <= 24),
  add column is_featured boolean not null default false,
  add column sort_order integer not null default 0 check (sort_order between 0 and 999),
  add column highlights text[] not null default '{}' check (cardinality(highlights) <= 8);

------------------------------------------------------------------------------
-- What a firm has
------------------------------------------------------------------------------
create function private.tenant_has_feature(p_tenant_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_feature is null or not exists (
    select 1
    from public.tenant_subscriptions s
    join public.plans p on p.id = s.plan_id
    where s.tenant_id = p_tenant_id
      and s.status in ('active', 'trialing', 'past_due')
      and not p_feature = any (p.features))
$$;

create function private.permission_open(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.tenant_has_feature(p_tenant_id, private.permission_feature(p_key))
$$;

-- The features open to a firm, for its panel and mobile app.
create function private.my_features(p_tenant_id uuid)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select f from unnest(private.all_features()) f
  where (p_tenant_id in (select private.user_tenant_ids())
      or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid()))
      or exists (select 1 from public.employees e
        where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'))
    and private.tenant_has_feature(p_tenant_id, f)
$$;

create function public.my_features(p_tenant_id uuid)
returns setof text
language sql
stable
security invoker
set search_path = ''
as $$
  select private.my_features(p_tenant_id)
$$;

-- Open panels reload when HQ changes the contents of their package.
create function private.notify_plan_features()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('table', 'plans'), 'changed', 'tenant:' || s.tenant_id || ':access', true)
  from public.tenant_subscriptions s where s.plan_id = new.id;
  return null;
end
$$;
create trigger notify_plan_features after update on public.plans
  for each row when (old.features is distinct from new.features) execute function private.notify_plan_features();

------------------------------------------------------------------------------
-- Permissions follow the package. holds_permission is the old has_permission: what the role says. Granting a role
-- asks that one, or a firm could not hand out its own roles while one of their keys is closed.
------------------------------------------------------------------------------
create function private.holds_permission(p_tenant_id uuid, p_key text)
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

create or replace function private.has_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.permission_open(p_tenant_id, p_key) and private.holds_permission(p_tenant_id, p_key)
$$;

alter policy "add held permissions with roles.edit" on public.role_permissions
  with check (private.has_permission(tenant_id, 'roles.edit') and private.holds_permission(tenant_id, permission_key));
alter policy "remove held permissions with roles.edit" on public.role_permissions
  using (private.has_permission(tenant_id, 'roles.edit') and private.holds_permission(tenant_id, permission_key));
alter policy saved_reports_own on public.saved_reports
  using (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access')
    and private.tenant_has_feature(tenant_id, 'reports'))
  with check (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access')
    and private.tenant_has_feature(tenant_id, 'reports'));

------------------------------------------------------------------------------
-- Same bodies as before, each with the package check added
------------------------------------------------------------------------------
create or replace function private.can_grant_role(p_tenant_id uuid, p_role_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.role_permissions rp
    where rp.role_id = p_role_id
      and rp.tenant_id = p_tenant_id
      and not private.holds_permission(p_tenant_id, rp.permission_key)
  )
$$;

create or replace function private.has_permission_somewhere(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_tenant_id, p_key) or (private.permission_open(p_tenant_id, p_key) and exists (
    select 1
    from public.role_assignments ra
    join public.tenants t on t.id = ra.tenant_id and t.status in ('trial', 'active')
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    join public.permissions pk on pk.key = p_key and pk.scopable
    where ra.tenant_id = p_tenant_id and ra.user_id = (select auth.uid()) and ra.scope_type <> 'tenant'
  ))
$$;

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
    where e.id = p_employee_id and private.permission_open(e.tenant_id, p_key)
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

create or replace function private.user_has_permission(p_tenant_id uuid, p_user_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.permission_open(p_tenant_id, p_key) and (exists (select 1 from public.tenants t
      where t.id = p_tenant_id and t.owner_user_id = p_user_id and t.status in ('trial', 'active'))
    or exists (select 1 from public.tenants t
      join public.role_assignments ra on ra.tenant_id = t.id and ra.user_id = p_user_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
      join public.permissions p on p.key = rp.permission_key
      where t.id = p_tenant_id and t.status in ('trial', 'active') and (ra.scope_type = 'tenant' or p.scopable)))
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
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'announcements') and e.user_id = (select auth.uid()) and e.status <> 'left'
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
  select r.employee_id into v_emp
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.announcement_id = p_id and private.tenant_has_feature(r.tenant_id, 'announcements') and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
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
begin
  update public.announcement_recipients r set acked_at = coalesce(r.acked_at, now()), read_at = coalesce(r.read_at, now())
  from public.announcements a, public.employees e
  where r.announcement_id = p_id and private.tenant_has_feature(r.tenant_id, 'announcements') and a.id = r.announcement_id and a.status = 'published' and a.require_ack
    and e.id = r.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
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
  select r.employee_id into v_emp
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where r.announcement_id = p_id and private.tenant_has_feature(r.tenant_id, 'announcements');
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

create or replace function private.my_celebrations(p_tenant_id uuid)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
      and t.status in ('trial', 'active')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select * from private.celebrations_for(p_tenant_id, (now() at time zone 'Europe/Istanbul')::date)
  where private.tenant_has_feature(p_tenant_id, 'announcements')
  order by kind, first_name, last_name;
end
$$;

create or replace function private.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_active_member_of(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.id, d.title, d.category, d.description, d.requires_ack, d.valid_until, d.current_version, v.file_path,
    v.file_name, v.size_bytes, v.created_at, k.acked_at
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  left join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid())
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'documents') and d.status = 'active' and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by (d.requires_ack and k.acked_at is null) desc, d.title
  limit 500;
end
$$;

create or replace function private.ack_document(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  v_emp uuid;
begin
  select * into d from public.company_documents where id = p_document_id and status = 'active';
  select e.id into v_emp from public.employees e
  where d.id is not null and private.tenant_has_feature(d.tenant_id, 'documents') and e.tenant_id = d.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id));
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not d.requires_ack then
    raise exception 'Bu evrak için onay istenmiyor' using errcode = '22023';
  end if;
  insert into public.document_acks (document_id, tenant_id, version, employee_id)
  values (d.id, d.tenant_id, d.current_version, v_emp)
  on conflict do nothing;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind in ('document_ack', 'document_reminder') and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create or replace function private.my_assets(p_tenant_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, note text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, a.id, a.tag, a.name, a.category, a.serial_no, s.assigned_at, s.confirmed_at, s.note
  from public.asset_assignments s
  join public.assets a on a.id = s.asset_id
  join public.employees e on e.id = s.employee_id
  where s.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'assets') and s.returned_at is null and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by s.assigned_at desc
$$;

create or replace function private.confirm_asset(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.asset_assignments;
begin
  select a.* into s from public.asset_assignments a
  join public.employees e on e.id = a.employee_id
  where a.id = p_assignment_id and private.tenant_has_feature(a.tenant_id, 'assets') and e.user_id = (select auth.uid()) and e.status <> 'left' for update of a;
  if s.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.returned_at is not null then
    raise exception 'Bu zimmet iade edilmiş' using errcode = '22023';
  end if;
  update public.asset_assignments set confirmed_at = coalesce(confirmed_at, now()) where id = s.id;
  update public.notifications set read_at = now()
  where employee_id = s.employee_id and kind = 'asset_assigned' and read_at is null
    and data ->> 'assignment_id' = s.id::text;
end
$$;

create or replace function private.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean,
  comments integer, run_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid;
  v_hr boolean := private.has_permission(p_tenant_id, 'checklists.manage');
begin
  select e.id into v_me from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me is null and not v_hr then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select t.id, t.title, t.due_on, r.kind, e.first_name || ' ' || e.last_name, t.due_on < current_date,
    t.assignee_id is null, (select count(*)::int from public.checklist_task_comments c where c.task_id = t.id), t.run_id
  from public.checklist_tasks t
  join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
  join public.employees e on e.id = r.employee_id
  where t.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'hr_checklists') and t.system_check is null and t.done_at is null
    and ((v_me is not null and t.assignee_id = v_me) or (v_hr and t.assignee_id is null))
  order by t.due_on, t.sort
  limit 300;
end
$$;

create or replace function private.begin_checklist(e public.employees, p_kind text, p_anchor date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tpl uuid;
  v_upper uuid := private.flow_upper(e.id);
  r public.checklist_runs;
begin
  if not private.tenant_has_feature(e.tenant_id, 'hr_checklists') then
    return null;
  end if;
  select id into v_tpl from public.checklist_templates where tenant_id = e.tenant_id and kind = p_kind;
  if not exists (select 1 from public.checklist_template_items where template_id = v_tpl) then
    return null;
  end if;
  insert into public.checklist_runs (tenant_id, employee_id, kind, anchor_on)
  values (e.tenant_id, e.id, p_kind, p_anchor)
  on conflict (employee_id, kind) where status = 'open' do nothing
  returning * into r;
  if r.id is null then
    return null;
  end if;
  insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, assignee_id, due_on, system_check)
  select r.id, r.tenant_id, i.sort, i.title, case when o.id is null then 'hr' else i.who end, o.id,
    p_anchor + i.due_days, i.system_check
  from public.checklist_template_items i
  cross join lateral (select case i.who when 'manager' then v_upper
    when 'person' then case when e.status <> 'left' then e.id end end as id) o
  where i.template_id = v_tpl order by i.sort;
  perform private.notify_checklist(r);
  return r.id;
end
$$;

create or replace function private.chat_users(p_tenant_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.owner_user_id from public.tenants t
  where t.id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'chat') and t.status in ('trial', 'active') and t.owner_user_id is not null
  union
  select ra.user_id from public.role_assignments ra
  join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'panel.access'
  join public.tenants t on t.id = ra.tenant_id and t.status in ('trial', 'active')
  where ra.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'chat') and ra.scope_type = 'tenant'
$$;

create or replace function private.request_flows(p_tenant_id uuid)
returns table (flow_id uuid, name text, form jsonb, defaults jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select to_jsonb(e) || coalesce(to_jsonb(p) - 'custom', '{}')
      || jsonb_build_object('department_id', pos.department_id, 'team_id', pos.team_id) as card
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    left join public.employee_personal p on p.employee_id = e.id
    left join public.positions pos on pos.id = e.position_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status in ('active', 'on_leave', 'leaving')
  )
  select f.id, f.name, v.definition -> 'form',
    coalesce((select jsonb_object_agg(x ->> 'key', me.card -> (x ->> 'prefill'))
      from jsonb_array_elements(v.definition -> 'form' -> 'fields') x
      where x ? 'prefill' and jsonb_typeof(me.card -> (x ->> 'prefill')) not in ('null')), '{}')
  from me
  join public.flows f on f.tenant_id = p_tenant_id
  join public.flow_versions v on v.flow_id = f.id and v.status = 'published' and v.definition ? 'form'
  where private.tenant_has_feature(p_tenant_id, private.flow_feature(f.id))
  order by f.name
$$;

create or replace function private.start_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp public.employees;
  v_ver public.flow_versions;
  v_form jsonb;
  v_dup int;
  v_ck jsonb;
  v_in jsonb;
  v_run uuid;
begin
  select e.* into v_emp from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status in ('active', 'on_leave', 'leaving');
  if v_emp.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select v.* into v_ver from public.flow_versions v
  where v.flow_id = p_flow_id and v.tenant_id = p_tenant_id and v.status = 'published';
  v_form := v_ver.definition -> 'form';
  if v_ver.id is null or v_form is null
    or not private.tenant_has_feature(p_tenant_id, private.flow_feature(p_flow_id)) then
    raise exception 'Bu talep şu an açılamıyor' using errcode = '22023';
  end if;
  if (select count(*) from public.flow_runs r
    where r.tenant_id = p_tenant_id and r.started_by = (select auth.uid()) and r.started_at > now() - interval '1 hour')
    >= coalesce((v_form ->> 'limit_per_hour')::int, 10) then
    raise exception 'Çok sık talep açtınız, biraz sonra tekrar deneyin' using errcode = '53400';
  end if;
  v_dup := coalesce((v_form ->> 'duplicate_minutes')::int, 10);
  if v_dup > 0 and exists (select 1 from public.flow_runs r
    join public.flow_versions fv on fv.id = r.flow_version_id
    where fv.flow_id = p_flow_id and r.subject_employee_id = v_emp.id and r.status not in ('failed', 'cancelled')
      and r.started_at > now() - make_interval(mins => v_dup)) then
    raise exception 'Aynı talebi kısa süre önce gönderdiniz' using errcode = '23505';
  end if;
  v_ck := v_form -> 'reject_cooldown';
  if v_ck is not null and (select count(*) from public.flow_runs r
    join public.flow_versions fv on fv.id = r.flow_version_id
    where fv.flow_id = p_flow_id and r.subject_employee_id = v_emp.id and r.outcome = 'rejected'
      and r.started_at > now() - make_interval(hours => (v_ck ->> 'hours')::int)) >= (v_ck ->> 'count')::int then
    raise exception 'Art arda reddedilen talepler nedeniyle bu talebi şimdilik açamazsınız' using errcode = '53400';
  end if;
  v_in := private.flow_form_validate(p_tenant_id, v_form, p_input, private.flow_params(p_flow_id, v_emp.id));
  v_run := private.flow_start(p_flow_id, v_emp.id, (select auth.uid()), v_in);
  insert into public.flow_run_files (run_id, tenant_id, field_key, file_path)
  select v_run, p_tenant_id, x ->> 'key', v_in ->> (x ->> 'key')
  from jsonb_array_elements(v_form -> 'fields') x
  where x ->> 'type' = 'file' and v_in ? (x ->> 'key')
  union all
  select v_run, p_tenant_id, (x ->> 'key') || '.' || i.n, i.v ->> 'file'
  from jsonb_array_elements(v_form -> 'fields') x
  cross join lateral jsonb_array_elements(case when x ->> 'type' = 'expense_lines'
    then coalesce(v_in #> array[x ->> 'key', 'items'], '[]') else '[]' end) with ordinality i(v, n)
  where i.v ? 'file';
  return v_run;
end
$$;

create or replace function private.create_flow_from_template(p_tenant_id uuid, p_template text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tpl public.flow_templates;
  v_policy uuid;
  v_flow uuid;
begin
  if not private.has_permission(p_tenant_id, 'flows.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_tpl from public.flow_templates where key = p_template;
  if v_tpl.key is null then
    raise exception 'Şablon bulunamadı' using errcode = '22023';
  end if;
  if not private.tenant_has_feature(p_tenant_id, private.template_feature(v_tpl.policy_template_key)) then
    raise exception 'Bu şablon paketinizde yok' using errcode = '22023';
  end if;
  if v_tpl.policy_template_key is not null then
    select p.id into v_policy from public.policies p
    where p.tenant_id = p_tenant_id and p.template_key = v_tpl.policy_template_key
      and exists (select 1 from public.policy_versions pv where pv.policy_id = p.id and pv.status = 'published')
    order by p.created_at limit 1;
    if v_policy is null then
      raise exception 'Önce Yönetmelikler ekranından bu şablonun yönetmeliğini oluşturup yayınlayın' using errcode = '22023';
    end if;
  end if;
  insert into public.flows (tenant_id, name, policy_id)
  values (p_tenant_id, coalesce(nullif(btrim(p_name), ''), v_tpl.name), v_policy)
  returning id into v_flow;
  insert into public.flow_versions (tenant_id, flow_id, definition)
  values (p_tenant_id, v_flow, v_tpl.definition);
  return v_flow;
exception when unique_violation then
  raise exception 'Bu adla bir akış zaten var' using errcode = '23505';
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
    where r.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'leave') and n.node is not null
      and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
      and (private.can_on_employee(r.subject_employee_id, 'employees.leave.view') or private.is_my_employee(r.subject_employee_id))
  ) x
  where x.f is not null and x.t is not null and x.f <= p_to and x.t >= p_from
  order by x.nm, x.f;
end
$$;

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
        where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'documents')
          and d.status = 'active' and d.requires_ack
          and (d.audience = 'all' or private.document_targets_employee(d.id, v_me))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = v_me)),
      'assets', (select count(*) from public.asset_assignments s
        where s.employee_id = v_me and private.tenant_has_feature(p_tenant_id, 'assets') and s.returned_at is null and s.confirmed_at is null));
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

create or replace function private.employee_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, position_name text, manager_name text, status text,
  hire_date date, leave_date date, contract_type text, work_mode text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, p.name, m.first_name || ' ' || m.last_name,
    e.status, e.hire_date, e.leave_date, e.contract_type, e.work_mode
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.employees m on m.id = e.manager_employee_id
  where e.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'reports') and private.can_on_employee(e.id, 'employees.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create or replace function private.leave_report(p_tenant_id uuid)
returns table (employee_no text, full_name text, department text, hire_date date, accrued numeric, adjusted numeric,
  used numeric, balance numeric, next_accrual_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, e.hire_date, l.accrued, l.adjusted, l.used,
    l.balance, l.next_accrual_on
  from public.employees e
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  cross join lateral private.employee_leave(e.id) l
  where e.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'reports') and e.status <> 'left' and private.can_on_employee(e.id, 'employees.leave.view')
  order by e.first_name, e.last_name
  limit 2000
$$;

create or replace function private.leave_usage_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, from_date date, to_date date,
  days numeric, approved_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name, x.f, x.t,
    -- The variable the flow stored the counted working days in.
    (select (r.context -> 'vars' ->> k.key)::numeric from jsonb_each_text(n.node -> 'fields') k
      where k.value = 'days' and jsonb_typeof(r.context -> 'vars' -> k.key) = 'number' limit 1),
    r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  cross join lateral (select jsonb_path_query_first(v.definition, '$.nodes.* ? (@.type == "read" && @.source == "leave")') as node) n
  cross join lateral (select private.flow_eval(n.node -> 'range', r.context) as v) g
  cross join lateral (select private.try_date(g.v ->> 'from') as f, private.try_date(g.v ->> 'to') as t) x
  where r.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'reports') and r.status = 'completed' and r.outcome = 'approved' and n.node is not null
    and x.f <= p_to and x.t >= p_from
    and private.can_on_employee(e.id, 'employees.leave.view')
  order by x.f desc, e.first_name, e.last_name
  limit 2000
$$;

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
  where r.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'reports')
    and (private.support_session_id(p_tenant_id) is null or not private.support_hides_run(r.id))
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  order by r.started_at desc
  limit 2000;
end
$$;

create or replace function private.document_ack_report(p_tenant_id uuid)
returns table (title text, version integer, employee_no text, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.title, d.current_version, e.employee_no, e.first_name || ' ' || e.last_name, k.acked_at
  from public.company_documents d
  join public.employees e on e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'reports') and d.status = 'active' and d.requires_ack
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
  order by d.title, k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create or replace function private.run_scheduled_announcements()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_done int := 0;
begin
  for r in select a.id from public.announcements a join public.tenants t on t.id = a.tenant_id
    where a.status = 'scheduled' and a.publish_at <= now() and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'announcements')
    order by a.publish_at limit 50 for update of a skip locked loop
    begin
      perform private.do_publish_announcement(r.id);
      v_done := v_done + 1;
    exception when others then
      -- no recipient left (or similar): back to a draft so the manager sees it and nothing retries every minute
      update public.announcements set status = 'draft', publish_at = null where id = r.id;
    end;
  end loop;
  return v_done;
end
$$;

create or replace function private.run_announcement_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  v_count int := 0;
begin
  for v in select a.* from public.announcements a
    join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'announcements')
    where a.status = 'published' and a.auto_remind and a.reminder_count < 3
      and a.published_at between now() - interval '60 days' and now() - interval '3 days'
      and (a.last_reminded_at is null or a.last_reminded_at <= now() - interval '7 days')
    for update of a skip locked loop
    if private.send_announcement_reminder(v) > 0 then
      update public.announcements set reminder_count = reminder_count + 1 where id = v.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end
$$;

create or replace function private.run_celebrations(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone 'Europe/Istanbul';
  v_day date := v_local::date;
  s public.celebration_settings;
  k text;
  v_push boolean;
  v_last date;
  v_n int;
  v_total int := 0;
begin
  if v_local::time < time '09:00' then
    return 0;
  end if;
  for s in select cs.* from public.celebration_settings cs join public.tenants t on t.id = cs.tenant_id
    where t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'announcements') for update of cs skip locked loop
    foreach k in array array['birthday', 'hire', 'anniversary'] loop
      v_push := case k when 'birthday' then s.birthday_push when 'hire' then s.hire_push else s.anniversary_push end;
      v_last := case k when 'birthday' then s.birthday_last_on when 'hire' then s.hire_last_on else s.anniversary_last_on end;
      continue when not v_push or v_last = v_day;
      select count(*) into v_n from private.celebrations_for(s.tenant_id, v_day) c where c.kind = k;
      if v_n > 0 then
        insert into public.notifications (tenant_id, employee_id, kind, data)
        select s.tenant_id, e.id, 'celebration', jsonb_build_object('title', k, 'celebration', k, 'count', v_n)
        from public.employees e
        where e.tenant_id = s.tenant_id and e.status <> 'left'
          and e.id not in (select c.employee_id from private.celebrations_for(s.tenant_id, v_day) c where c.kind = k);
        get diagnostics v_n = row_count;
        v_total := v_total + v_n;
      end if;
      update public.celebration_settings set
        birthday_last_on = case when k = 'birthday' then v_day else birthday_last_on end,
        hire_last_on = case when k = 'hire' then v_day else hire_last_on end,
        anniversary_last_on = case when k = 'anniversary' then v_day else anniversary_last_on end
      where tenant_id = s.tenant_id;
    end loop;
  end loop;
  return v_total;
end
$$;

create or replace function private.run_document_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  v_stage smallint;
  v_count int := 0;
begin
  -- a) expiry
  for d in select c.* from public.company_documents c join public.tenants t on t.id = c.tenant_id
    where c.status = 'active' and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'documents') for update of c skip locked loop
    v_stage := case when d.valid_until is null or d.valid_until > current_date + 30 then 0
      when d.valid_until < current_date then 2 else 1 end;
    if v_stage > d.expiry_stage then
      insert into public.notifications (tenant_id, employee_id, kind, data)
      select distinct e.tenant_id, e.id, 'document_expiring',
        jsonb_build_object('title', d.title, 'document_id', d.id, 'expired', v_stage = 2)
      from public.employees e
      join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'documents.manage'
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null;
      v_count := v_count + 1;
    end if;
    if v_stage <> d.expiry_stage then
      update public.company_documents set expiry_stage = v_stage where id = d.id;
    end if;
  end loop;

  -- b) unconfirmed people
  for d in select c.*, v.created_at as published_at
    from public.company_documents c
    join public.tenants t on t.id = c.tenant_id
    join public.document_versions v on v.document_id = c.id and v.version = c.current_version
    where c.status = 'active' and c.requires_ack and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'documents') and c.reminder_count < 3
      and v.created_at <= now() - interval '3 days'
      and (c.last_reminded_at is null or c.last_reminded_at <= now() - interval '7 days')
    for update of c skip locked loop
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select e.tenant_id, e.id, 'document_reminder',
      jsonb_build_object('title', d.title, 'document_id', d.id, 'version', d.current_version)
    from public.employees e
    where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
      and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
      and not exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id);
    update public.company_documents set reminder_count = reminder_count + 1, last_reminded_at = now() where id = d.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

create or replace function private.run_checklist_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with overdue as (
    select k.tenant_id, k.due_on, a.id as person_id
    from public.checklist_tasks k
    join public.checklist_runs r on r.id = k.run_id and r.status = 'open'
    join public.tenants t on t.id = k.tenant_id and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'hr_checklists')
    left join public.employees a on a.id = k.assignee_id and a.status <> 'left' and a.user_id is not null
    where k.done_at is null and k.system_check is null and k.due_on < current_date
  ), hr as (
    select distinct e.tenant_id, e.id
    from public.employees e
    join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'checklists.manage'
    where e.status <> 'left'
  ), recipients as (
    select o.tenant_id, o.person_id as employee_id, o.due_on from overdue o where o.person_id is not null
    union all
    select o.tenant_id, hr.id, o.due_on from overdue o join hr on hr.tenant_id = o.tenant_id where o.person_id is null
  )
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select x.tenant_id, x.employee_id, 'checklist_overdue', jsonb_build_object('title', count(*) || ' görev')
  from recipients x
  group by x.tenant_id, x.employee_id
  having bool_or(current_date - x.due_on in (1, 8, 15));
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

create or replace function private.run_scheduled_reports(p_day date default (now() at time zone 'Europe/Istanbul')::date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with due as (
    update public.saved_reports s set last_sent_on = p_day
    from public.employees e
    where e.tenant_id = s.tenant_id and e.user_id = s.owner_id and e.status <> 'left'
      and ((s.schedule = 'weekly' and extract(isodow from p_day) = 1)
        or (s.schedule = 'monthly' and extract(day from p_day) = 1))
      and (s.last_sent_on is null or s.last_sent_on < p_day)
      and private.tenant_has_feature(s.tenant_id, 'reports')
      and private.user_has_permission(s.tenant_id, s.owner_id, 'panel.access')
      and private.user_has_permission(s.tenant_id, s.owner_id, case s.report
        when 'personel' then 'employees.view'
        when 'izin' then 'employees.leave.view'
        when 'izin-kullanim' then 'employees.leave.view'
        when 'tutar' then 'flows.view'
        when 'zimmet' then 'assets.manage'
        when 'evrak' then 'documents.manage' end)
    returning s.id, s.tenant_id, s.name, e.id as employee_id
  ), told as (
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select d.tenant_id, d.employee_id, 'report_ready', jsonb_build_object('title', d.name, 'report_id', d.id) from due d
  )
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  select d.tenant_id, 'report:' || d.id || ':' || p_day, 'email', 'report_ready',
    jsonb_build_object('employee_id', d.employee_id), jsonb_build_object('title', d.name, 'report_id', d.id)
  from due d
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

create or replace function private.setup_state(p_tenant_id uuid)
returns table (step text, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (values
    ('profile', exists (select 1 from public.tenant_profiles p
      where p.tenant_id = p_tenant_id and p.legal_name is not null)),
    ('organization', exists (select 1 from public.organizations o where o.tenant_id = p_tenant_id)),
    -- Signup creates "Firma Sahibi"; a second role means the firm made its own.
    ('roles', (select count(*) from public.roles r where r.tenant_id = p_tenant_id) > 1),
    ('employees', exists (
      select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id is distinct from t.owner_user_id)),
    ('legal_texts', exists (
      select 1 from public.tenant_legal_texts l
      where l.tenant_id = p_tenant_id and l.kind = 'privacy_notice')),
    ('policies', exists (
      select 1 from public.policy_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published'))
  ) s (step, done)
  where s.step <> 'policies' or private.tenant_has_feature(p_tenant_id, 'flows')
$$;

revoke all on function private.all_features(), private.permission_feature(text), private.template_feature(text),
  private.flow_feature(uuid), private.tenant_has_feature(uuid, text), private.permission_open(uuid, text),
  private.my_features(uuid), private.notify_plan_features(), private.holds_permission(uuid, text),
  public.my_features(uuid)
  from public, anon, authenticated;
-- Used in policies and by the public wrapper.
grant execute on function private.tenant_has_feature(uuid, text), private.holds_permission(uuid, text),
  private.my_features(uuid), public.my_features(uuid) to authenticated;
-- The BFF writes packages: the default and the check of plans.features call it.
grant execute on function private.all_features() to service_role;
