-- Checklists ("Süreçler"): comments on a task (doc §10).
-- * Read and written by the task's current owner and by people holding checklists.manage, the same people who can tick
--   it. Handing a task over moves its comments to the new owner's view; the old owner no longer sees them.
-- * New comments only while the list is open. A comment is removed by its author or by a checklists.manage holder, also
--   later (a wrong or personal remark must be removable).
-- * Who is told (kind checklist_comment, no person name and no text of the comment): the owner; when the owner writes,
--   everybody holding checklists.manage; otherwise the holders who already wrote on that task. One unread notification
--   per task and person. Reading the comments marks it read.
-- * my_checklist_tasks and checklist_tasks_of return the number of comments; my_checklist_tasks also the run.

create table public.checklist_task_comments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  task_id uuid not null references public.checklist_tasks (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp()
);
create index checklist_task_comments_task on public.checklist_task_comments (task_id, created_at);
create index checklist_task_comments_tenant on public.checklist_task_comments (tenant_id);
create index checklist_task_comments_author on public.checklist_task_comments (author_id);

alter table public.checklist_task_comments enable row level security;
revoke all on public.checklist_task_comments from anon, authenticated;
grant all on public.checklist_task_comments to service_role;
grant select on public.checklist_task_comments to authenticated;
create policy checklist_task_comments_manager_read on public.checklist_task_comments for select to authenticated
  using (private.has_permission(tenant_id, 'checklists.manage'));
create trigger audit_checklist_task_comments after insert or update or delete on public.checklist_task_comments
  for each row execute function private.write_audit_log_redacted();

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack',
  'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue', 'checklist_comment'));

-- The task when the caller may read and comment on it.
create function private.commentable_checklist_task(p_task_id uuid)
returns public.checklist_tasks
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.checklist_tasks;
begin
  select * into t from public.checklist_tasks where id = p_task_id;
  if t.id is null or not (private.has_permission(t.tenant_id, 'checklists.manage') or exists (
      select 1 from public.employees e
      where e.id = t.assignee_id and e.user_id = (select auth.uid()) and e.status <> 'left')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return t;
end
$$;

create function private.add_checklist_comment(p_task_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.checklist_tasks := private.commentable_checklist_task(p_task_id);
  v_me uuid := (select auth.uid());
  v_id uuid;
begin
  if length(btrim(coalesce(p_body, ''))) not between 1 and 1000 then
    raise exception 'Yorum 1 ile 1000 karakter arasında olmalı' using errcode = '22023';
  end if;
  perform 1 from public.checklist_runs r where r.id = t.run_id and r.status = 'open' for share;
  if not found then
    raise exception 'Liste kapalı' using errcode = '22023';
  end if;
  if (select count(*) from public.checklist_task_comments where task_id = t.id) >= 200 then
    raise exception 'Bir görevde en çok 200 yorum olabilir' using errcode = '22023';
  end if;
  insert into public.checklist_task_comments (tenant_id, task_id, author_id, body)
  values (t.tenant_id, t.id, v_me, btrim(p_body)) returning id into v_id;

  insert into public.notifications (tenant_id, employee_id, kind, data)
  select e.tenant_id, e.id, 'checklist_comment',
    jsonb_build_object('title', 'Yeni yorum', 'run_id', t.run_id, 'task_id', t.id)
  from public.employees e
  where e.tenant_id = t.tenant_id and e.status <> 'left' and e.user_id <> v_me
    and (e.id = t.assignee_id or (
      exists (select 1 from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'checklists.manage'
        where ra.user_id = e.user_id and ra.tenant_id = e.tenant_id)
      and (exists (select 1 from public.employees o where o.id = t.assignee_id and o.user_id = v_me)
        or exists (select 1 from public.checklist_task_comments c where c.task_id = t.id and c.author_id = e.user_id))))
    and not exists (select 1 from public.notifications n where n.employee_id = e.id and n.kind = 'checklist_comment'
      and n.read_at is null and n.data ->> 'task_id' = t.id::text);
  return v_id;
end
$$;

-- Oldest first; author_name is null for someone without a personnel card. Marks the caller's notification read.
create function private.checklist_comments_of(p_task_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz, mine boolean, removable boolean)
language plpgsql
security definer
set search_path = ''
as $$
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
  select c.id, (select e.first_name || ' ' || e.last_name from public.employees e
      where e.tenant_id = c.tenant_id and e.user_id = c.author_id limit 1),
    c.body, c.created_at, c.author_id is not distinct from v_me, v_hr or c.author_id is not distinct from v_me
  from public.checklist_task_comments c where c.task_id = t.id order by c.created_at, c.id;
end
$$;

create function private.remove_checklist_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.checklist_task_comments;
begin
  select * into c from public.checklist_task_comments where id = p_comment_id;
  if c.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.commentable_checklist_task(c.task_id);
  if c.author_id is distinct from (select auth.uid())
      and not private.has_permission(c.tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.checklist_task_comments where id = c.id;
end
$$;

create function public.add_checklist_comment(p_task_id uuid, p_body text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_checklist_comment(p_task_id, p_body) $$;
create function public.checklist_comments_of(p_task_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz, mine boolean, removable boolean)
language sql security invoker set search_path = ''
as $$ select * from private.checklist_comments_of(p_task_id) $$;
create function public.remove_checklist_comment(p_comment_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.remove_checklist_comment(p_comment_id) $$;

-- As in 20261222025151, plus the comment notifications.
create or replace function private.close_checklist(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs;
begin
  select * into r from public.checklist_runs where id = p_run_id for update;
  if r.id is null or not private.has_permission(r.tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.checklist_runs set status = 'closed', closed_at = now() where id = r.id and status = 'open';
  update public.notifications set read_at = now()
  where kind in ('checklist_task', 'checklist_comment') and read_at is null and data ->> 'run_id' = r.id::text;
end
$$;

-- As in 20261222025151, plus the number of comments (and the run). New columns need a new function.
drop function public.checklist_tasks_of(uuid);
drop function private.checklist_tasks_of(uuid);
drop function public.my_checklist_tasks(uuid);
drop function private.my_checklist_tasks(uuid);
create function private.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz, comments integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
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
    (select count(*)::int from public.checklist_task_comments c where c.task_id = t.id)
  from public.checklist_tasks t left join public.employees a on a.id = t.assignee_id
  where t.run_id = r.id order by t.sort;
end
$$;
create function private.my_checklist_tasks(p_tenant_id uuid)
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
  where t.tenant_id = p_tenant_id and t.system_check is null and t.done_at is null
    and ((v_me is not null and t.assignee_id = v_me) or (v_hr and t.assignee_id is null))
  order by t.due_on, t.sort
  limit 300;
end
$$;
create function public.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz, comments integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.checklist_tasks_of(p_run_id) $$;
create function public.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean,
  comments integer, run_id uuid)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_checklist_tasks(p_tenant_id) $$;

revoke all on function
  private.commentable_checklist_task(uuid), private.add_checklist_comment(uuid, text),
  private.checklist_comments_of(uuid), private.remove_checklist_comment(uuid),
  private.checklist_tasks_of(uuid), private.my_checklist_tasks(uuid),
  public.add_checklist_comment(uuid, text), public.checklist_comments_of(uuid), public.remove_checklist_comment(uuid),
  public.checklist_tasks_of(uuid), public.my_checklist_tasks(uuid)
  from public, anon, authenticated;
grant execute on function
  private.add_checklist_comment(uuid, text), private.checklist_comments_of(uuid),
  private.remove_checklist_comment(uuid), private.checklist_tasks_of(uuid), private.my_checklist_tasks(uuid),
  public.add_checklist_comment(uuid, text), public.checklist_comments_of(uuid), public.remove_checklist_comment(uuid),
  public.checklist_tasks_of(uuid), public.my_checklist_tasks(uuid)
  to authenticated;
