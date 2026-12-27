-- Who does a process task comes from the organisation, not from a word ("İK") that only meant a permission.
-- * Owners: hr (holders of checklists.manage, shown as "Süreç yetkilileri"), manager, person, and new:
--   head (a unit's manager), unit (anyone in the unit), position (anyone holding it), employee (one person).
-- * head and employee are fixed on the person when the list starts. unit and position tasks stay shared: membership
--   is read live, any member completes them. Nobody to take it: the permission holders get it.
-- * Only members with an active account can own a task.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table public.checklist_template_items
  drop constraint checklist_template_items_who_check,
  add constraint checklist_template_items_who_check
    check (who in ('hr', 'manager', 'person', 'head', 'unit', 'position', 'employee')),
  add column owner_id uuid,
  add constraint checklist_template_items_owner check ((who in ('head', 'unit', 'position', 'employee')) = (owner_id is not null));
alter table public.checklist_tasks
  drop constraint checklist_tasks_who_check,
  add constraint checklist_tasks_who_check
    check (who in ('hr', 'manager', 'person', 'head', 'unit', 'position', 'employee')),
  add column owner_id uuid;

-- A hand-ticked task gave NULL instead of false, so "not done" filters skipped it and overdue counts were short.
create or replace function private.checklist_task_done(p_task public.checklist_tasks, p_employee uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_task.done_at is not null
    or (p_task.system_check = 'assets_returned' and not exists (
      select 1 from public.asset_assignments s where s.employee_id = p_employee and s.returned_at is null))
    or (p_task.system_check = 'documents_confirmed' and not exists (
      select 1 from public.company_documents d
      where d.tenant_id = p_task.tenant_id and d.status = 'active' and d.requires_ack
        and (d.audience = 'all' or private.document_targets_employee(d.id, p_employee))
        and not exists (select 1 from public.document_acks k
          where k.document_id = d.id and k.version = d.current_version and k.employee_id = p_employee))), false)
$$;

create function private.checklist_owner_name(p_who text, p_owner uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when p_who in ('unit', 'head') then (select d.name from public.departments d where d.id = p_owner)
    when p_who = 'position' then (select p.name from public.positions p where p.id = p_owner)
  end
$$;

create function private.checklist_members(p_tenant uuid, p_who text, p_owner uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select e.id from public.employees e
  where e.tenant_id = p_tenant and e.status <> 'left' and e.user_id is not null and case p_who
    -- A unit means its sub-units too.
    when 'unit' then e.position_id in (
      with recursive d(id) as (select p_owner
        union select c.id from public.departments c join d on c.parent_department_id = d.id)
      select p.id from public.positions p join d on p.department_id = d.id)
    when 'position' then e.position_id = p_owner
    when 'head' then e.id = (select d.manager_employee_id from public.departments d where d.id = p_owner)
    when 'employee' then e.id = p_owner
    else false end
$$;

create function private.checklist_holders(p_tenant uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select distinct e.id from public.employees e
  join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
  join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'checklists.manage'
  where e.tenant_id = p_tenant and e.status <> 'left' and e.user_id is not null
$$;

-- Is this person the task's owner (not merely a permission holder)?
create function private.checklist_owns(p_task public.checklist_tasks, p_employee uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_employee is not null and (p_task.assignee_id is not distinct from p_employee
    or (p_task.assignee_id is null and p_task.who in ('unit', 'position')
      and p_employee in (select private.checklist_members(p_task.tenant_id, p_task.who, p_task.owner_id))))
$$;

-- Who hears about a task.
create function private.checklist_responsible(p_task public.checklist_tasks)
returns setof uuid language plpgsql stable security definer set search_path = '' as $$
begin
  return query select e.id from public.employees e
    where e.id = p_task.assignee_id and e.status <> 'left' and e.user_id is not null;
  if found then
    return;
  end if;
  if p_task.assignee_id is null and p_task.who in ('unit', 'position') then
    return query select private.checklist_members(p_task.tenant_id, p_task.who, p_task.owner_id);
    if found then
      return;
    end if;
  end if;
  return query select private.checklist_holders(p_task.tenant_id);
end
$$;

-- Nobody holds it and it is not somebody else's: the holders see it in their list.
create function private.checklist_unowned(p_task public.checklist_tasks)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    -- An assignee without an active account cannot see it yet; it returns to them once they have one.
    when p_task.assignee_id is not null then not exists (select 1 from public.employees e
      where e.id = p_task.assignee_id and e.status <> 'left' and e.user_id is not null)
    else p_task.who not in ('unit', 'position')
      or not exists (select 1 from private.checklist_members(p_task.tenant_id, p_task.who, p_task.owner_id))
  end
$$;

create or replace function private.notify_checklist(p_run public.checklist_runs)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select p_run.tenant_id, x.who_id, 'checklist_task', jsonb_build_object('run_id', p_run.id, 'title', count(*) || ' görev')
  from public.checklist_tasks t
  cross join lateral private.checklist_responsible(t) x(who_id)
  where t.run_id = p_run.id and t.system_check is null
  group by x.who_id;
end
$$;

create or replace function private.begin_checklist(e public.employees, p_kind text, p_anchor date)
returns uuid language plpgsql security definer set search_path = '' as $$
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
  insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, owner_id, assignee_id, due_on, system_check)
  select r.id, r.tenant_id, i.sort, i.title, k.who,
    case when k.who in ('head', 'unit', 'position', 'employee') then i.owner_id end, o.id,
    p_anchor + i.due_days, i.system_check
  from public.checklist_template_items i
  cross join lateral (select case i.who
      when 'manager' then v_upper
      when 'person' then case when e.status <> 'left' then e.id end
      when 'head' then (select private.checklist_members(e.tenant_id, i.who, i.owner_id))
      when 'employee' then (select private.checklist_members(e.tenant_id, i.who, i.owner_id))
    end as id) o
  cross join lateral (select case
      when i.who in ('manager', 'person', 'head', 'employee') and o.id is null then 'hr'
      when i.who in ('unit', 'position')
        and not exists (select 1 from private.checklist_members(e.tenant_id, i.who, i.owner_id)) then 'hr'
      else i.who end as who) k
  where i.template_id = v_tpl order by i.sort;
  perform private.notify_checklist(r);
  return r.id;
end
$$;

create or replace function private.save_checklist_template(p_tenant_id uuid, p_kind text, p_items jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tpl uuid;
  i integer := 0;
  x jsonb;
  v_who text;
  v_owner uuid;
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 40 then
    raise exception 'En çok 40 madde olabilir' using errcode = '22023';
  end if;
  perform private.ensure_checklists(p_tenant_id);
  select id into v_tpl from public.checklist_templates where tenant_id = p_tenant_id and kind = p_kind;
  if v_tpl is null then
    raise exception 'Liste bulunamadı' using errcode = '22023';
  end if;
  delete from public.checklist_template_items where template_id = v_tpl;
  for x in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    v_who := x ->> 'who';
    v_owner := case when v_who in ('head', 'unit', 'position', 'employee') then (x ->> 'owner_id')::uuid end;
    if v_who in ('head', 'unit', 'position', 'employee') and not coalesce(case
        when v_who in ('head', 'unit') then exists (select 1 from public.departments d where d.id = v_owner and d.tenant_id = p_tenant_id)
        when v_who = 'position' then exists (select 1 from public.positions p where p.id = v_owner and p.tenant_id = p_tenant_id)
        else exists (select 1 from public.employees e where e.id = v_owner and e.tenant_id = p_tenant_id) end, false) then
      raise exception 'Görev sahibi bulunamadı' using errcode = '22023';
    end if;
    insert into public.checklist_template_items (template_id, tenant_id, sort, title, who, owner_id, due_days, system_check)
    values (v_tpl, p_tenant_id, i, btrim(x ->> 'title'), v_who, v_owner, coalesce((x ->> 'due_days')::int, 0),
      nullif(x ->> 'system_check', ''));
  end loop;
end
$$;

select pg_temp.patch('private.list_checklist_templates(uuid)', $q$'who', i.who,$q$, $q$'who', i.who, 'owner_id', i.owner_id,$q$);

-- The choices for "who does it", each with the people it means today.
create function private.checklist_owner_options(p_tenant_id uuid)
returns table (who text, owner_id uuid, name text, people jsonb, unit text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  with o(who, owner_id, name, rank, unit) as (
    select 'hr', null::uuid, null::text, 0, null::text
    union all select w.who, d.id, d.name, 1, null from public.departments d, (values ('head'), ('unit')) w(who)
      where d.tenant_id = p_tenant_id
    union all select 'position', p.id, p.name, 2, d.name from public.positions p
      left join public.departments d on d.id = p.department_id
      where p.tenant_id = p_tenant_id and p.seat is distinct from 'unassigned'
    union all select 'employee', e.id, e.first_name || ' ' || e.last_name, 3, null from public.employees e
      where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
  )
  select o.who, o.owner_id, o.name, case
    -- One person is their own list: no lookup, or a large firm pays for it once per employee.
    when o.who = 'employee' then jsonb_build_array(jsonb_build_object('id', o.owner_id, 'name', o.name))
    else coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.first_name || ' ' || e.last_name) order by e.first_name, e.last_name)
      from public.employees e
      where e.tenant_id = p_tenant_id and e.id in (
        select private.checklist_holders(p_tenant_id) where o.who = 'hr'
        union all select private.checklist_members(p_tenant_id, o.who, o.owner_id) where o.who <> 'hr')), '[]'::jsonb)
    end, o.unit
  from o order by o.rank, o.name, o.who;
end
$$;

create or replace function private.complete_checklist_task(p_task_id uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.checklist_tasks;
  v_me uuid;
begin
  select * into t from public.checklist_tasks where id = p_task_id for update;
  if t.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select e.id into v_me from public.employees e
  where e.tenant_id = t.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if not (private.has_permission(t.tenant_id, 'checklists.manage') or private.checklist_owns(t, v_me)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.system_check is not null then
    raise exception 'Bu madde kendiliğinden tamamlanır' using errcode = '22023';
  end if;
  if not exists (select 1 from public.checklist_runs r where r.id = t.run_id and r.status = 'open') then
    raise exception 'Liste kapalı' using errcode = '22023';
  end if;
  update public.checklist_tasks set done_at = case when p_done then now() end,
    done_by = case when p_done then (select auth.uid()) end where id = t.id;
end
$$;

create or replace function private.commentable_checklist_task(p_task_id uuid)
returns public.checklist_tasks language plpgsql stable security definer set search_path = '' as $$
declare
  t public.checklist_tasks;
begin
  select * into t from public.checklist_tasks where id = p_task_id;
  if t.id is null or not (private.has_permission(t.tenant_id, 'checklists.manage') or private.checklist_owns(t,
      (select e.id from public.employees e
       where e.tenant_id = t.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return t;
end
$$;

select pg_temp.patch('private.add_checklist_comment(uuid, text)',
  $q$(e.id = t.assignee_id or ($q$, $q$(private.checklist_owns(t, e.id) or ($q$);
select pg_temp.patch('private.add_checklist_comment(uuid, text)',
  $q$(exists (select 1 from public.employees o where o.id = t.assignee_id and o.user_id = v_me)$q$,
  $q$(exists (select 1 from public.employees o where o.user_id = v_me and o.tenant_id = t.tenant_id and private.checklist_owns(t, o.id))$q$);

-- Handing over gives one person or the holders; a shared unit task can be taken back by the holders too.
select pg_temp.patch('private.reassign_checklist_task(uuid, uuid)',
  $q$if t.assignee_id is not distinct from p_assignee_id then$q$,
  $q$if t.assignee_id is not distinct from p_assignee_id and (p_assignee_id is not null or t.who = 'hr') then$q$);
select pg_temp.patch('private.reassign_checklist_task(uuid, uuid)',
  $q$assignee_id = p_assignee_id$q$, $q$assignee_id = p_assignee_id, owner_id = null$q$);
select pg_temp.patch('private.checklists_on_employee()',
  $q$set assignee_id = null, who = 'hr'$q$, $q$set assignee_id = null, who = 'hr', owner_id = null$q$);

-- The author's card is appended for the avatar.
drop function public.checklist_comments_of(uuid), private.checklist_comments_of(uuid);
create function private.checklist_comments_of(p_task_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz, mine boolean, removable boolean, author_employee_id uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  t public.checklist_tasks := private.commentable_checklist_task(p_task_id);
  v_me uuid := (select auth.uid());
  v_hr boolean := private.has_permission(t.tenant_id, 'checklists.manage');
begin
  update public.notifications n set read_at = now()
  from public.employees e
  where e.tenant_id = t.tenant_id and e.user_id = v_me and n.employee_id = e.id
    and n.kind = 'checklist_comment' and n.read_at is null and n.data ->> 'task_id' = t.id::text;
  return query
  select c.id, a.name, c.body, c.created_at, c.author_id is not distinct from v_me,
    v_hr or c.author_id is not distinct from v_me, a.id
  from public.checklist_task_comments c
  left join lateral (select e.id, e.first_name || ' ' || e.last_name as name from public.employees e
    where e.tenant_id = c.tenant_id and e.user_id = c.author_id limit 1) a on true
  where c.task_id = t.id order by c.created_at, c.id;
end
$$;
create function public.checklist_comments_of(p_task_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz, mine boolean, removable boolean, author_employee_id uuid)
language sql security invoker set search_path = ''
as $$ select * from private.checklist_comments_of(p_task_id) $$;

create or replace function private.run_checklist_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select k.tenant_id, x.who_id, 'checklist_overdue', jsonb_build_object('title', count(*) || ' görev')
  from public.checklist_tasks k
  join public.checklist_runs r on r.id = k.run_id and r.status = 'open'
  join public.tenants t on t.id = k.tenant_id and t.status in ('trial', 'active') and private.tenant_has_feature(t.id, 'hr_checklists')
  cross join lateral private.checklist_responsible(k) x(who_id)
  where k.done_at is null and k.system_check is null and k.due_on < current_date
  group by k.tenant_id, x.who_id
  having bool_or(current_date - k.due_on in (1, 8, 15));
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- New columns are appended, so older clients keep reading the same ones.
drop function public.my_checklist_tasks(uuid), private.my_checklist_tasks(uuid),
  public.checklist_tasks_of(uuid), private.checklist_tasks_of(uuid),
  public.list_checklist_runs(uuid), private.list_checklist_runs(uuid);

create function private.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean,
  comments integer, run_id uuid, owner_name text, employee_id uuid)
language plpgsql stable security definer set search_path = '' as $$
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
    t.assignee_id is null, (select count(*)::int from public.checklist_task_comments c where c.task_id = t.id), t.run_id,
    private.checklist_owner_name(t.who, t.owner_id), r.employee_id
  from public.checklist_tasks t
  join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
  join public.employees e on e.id = r.employee_id
  where t.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'hr_checklists') and t.system_check is null and t.done_at is null
    and (private.checklist_owns(t, v_me) or (v_hr and private.checklist_unowned(t)))
  order by t.due_on, t.sort
  limit 300;
end
$$;

create function private.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz, comments integer, assignee_id uuid, owner_name text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  r public.checklist_runs;
begin
  select * into r from public.checklist_runs where id = p_run_id;
  if r.id is null or not private.has_permission(r.tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select t.id, t.sort, t.title, t.who, a.first_name || ' ' || a.last_name, t.due_on,
    private.checklist_task_done(t, r.employee_id), t.system_check is not null, t.done_at,
    (select count(*)::int from public.checklist_task_comments c where c.task_id = t.id),
    t.assignee_id, private.checklist_owner_name(t.who, t.owner_id)
  from public.checklist_tasks t left join public.employees a on a.id = t.assignee_id
  where t.run_id = r.id order by t.sort;
end
$$;

-- The follow-up list also says what is next and who still has something to do.
create function private.list_checklist_runs(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, full_name text, kind text, anchor_on date, status text, total integer,
  done integer, overdue integer, next_title text, next_due date, next_who text, next_assignee_id uuid,
  next_assignee text, next_owner text, waiting jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select r.id, r.employee_id, e.first_name || ' ' || e.last_name, r.kind, r.anchor_on, r.status,
    s.total, s.done, s.overdue, n.title, n.due_on, n.who, n.assignee_id, n.assignee, n.owner,
    coalesce(w.people, '[]'::jsonb)
  from public.checklist_runs r
  join public.employees e on e.id = r.employee_id
  cross join lateral (select count(*)::int as total,
      count(*) filter (where private.checklist_task_done(t, r.employee_id))::int as done,
      count(*) filter (where not private.checklist_task_done(t, r.employee_id) and t.due_on < current_date)::int as overdue
    from public.checklist_tasks t where t.run_id = r.id) s
  left join lateral (select t.title, t.due_on, t.who, t.assignee_id, a.first_name || ' ' || a.last_name as assignee,
      private.checklist_owner_name(t.who, t.owner_id) as owner
    from public.checklist_tasks t left join public.employees a on a.id = t.assignee_id
    where t.run_id = r.id and not private.checklist_task_done(t, r.employee_id)
    order by t.due_on, t.sort limit 1) n on true
  left join lateral (select jsonb_agg(distinct jsonb_build_object('id', a.id, 'name', a.first_name || ' ' || a.last_name)) as people
    from public.checklist_tasks t join public.employees a on a.id = t.assignee_id
    where t.run_id = r.id and not private.checklist_task_done(t, r.employee_id)) w on true
  where r.tenant_id = p_tenant_id and (r.status = 'open' or r.closed_at > now() - interval '60 days')
  order by r.status desc, r.anchor_on desc  -- open first: the limit must not cut them
  limit 200;
end
$$;

create function public.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean,
  comments integer, run_id uuid, owner_name text, employee_id uuid)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_checklist_tasks(p_tenant_id) $$;
create function public.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz, comments integer, assignee_id uuid, owner_name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.checklist_tasks_of(p_run_id) $$;
create function public.list_checklist_runs(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, full_name text, kind text, anchor_on date, status text, total integer,
  done integer, overdue integer, next_title text, next_due date, next_who text, next_assignee_id uuid,
  next_assignee text, next_owner text, waiting jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_checklist_runs(p_tenant_id) $$;
create function public.checklist_owner_options(p_tenant_id uuid)
returns table (who text, owner_id uuid, name text, people jsonb, unit text)
language sql stable security invoker set search_path = ''
as $$ select * from private.checklist_owner_options(p_tenant_id) $$;

select pg_temp.patch('private.checklist_task_report(uuid)', $q$o.first_name || ' ' || o.last_name,$q$,
  $q$coalesce(o.first_name || ' ' || o.last_name, private.checklist_owner_name(t.who, t.owner_id)),$q$);
select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $q$'assignee', pa.name$q$,
  $q$'assignee', coalesce(pa.name, private.checklist_owner_name(k.who, k.owner_id))$q$);

revoke all on function
  private.checklist_owner_name(text, uuid), private.checklist_members(uuid, text, uuid), private.checklist_holders(uuid),
  private.checklist_owns(public.checklist_tasks, uuid), private.checklist_responsible(public.checklist_tasks),
  private.checklist_unowned(public.checklist_tasks), private.checklist_owner_options(uuid),
  private.my_checklist_tasks(uuid), private.checklist_tasks_of(uuid), private.list_checklist_runs(uuid),
  public.checklist_owner_options(uuid), public.my_checklist_tasks(uuid), public.checklist_tasks_of(uuid),
  public.list_checklist_runs(uuid), private.checklist_comments_of(uuid), public.checklist_comments_of(uuid)
  from public, anon, authenticated;
grant execute on function
  private.checklist_owner_options(uuid), private.my_checklist_tasks(uuid), private.checklist_tasks_of(uuid),
  private.list_checklist_runs(uuid), public.checklist_owner_options(uuid), public.my_checklist_tasks(uuid),
  public.checklist_tasks_of(uuid), public.list_checklist_runs(uuid), private.checklist_comments_of(uuid),
  public.checklist_comments_of(uuid)
  to authenticated;
