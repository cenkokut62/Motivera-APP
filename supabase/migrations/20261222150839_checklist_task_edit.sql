-- Checklists ("Süreçler"): change a started list for one person (doc §10). Only for people holding checklists.manage
-- and only while the list is open. The firm's template is never touched.
-- * add_checklist_task: an extra task with its owner and due date.
-- * reassign_checklist_task: hand an unfinished task to a colleague, or to HR (null), e.g. when a manager leaves.
-- * remove_checklist_task: drop an unfinished task that does not apply to this person.
-- * The owner must be an active person of the same firm with an account: nobody else could tick the task. The new owner
--   is told once (kind checklist_task), unless they made the change themselves.
-- * System items complete themselves, so they cannot be handed over; they can be removed.
-- * who = 'manager' also stands for a colleague who is not the person: the screens show the owner's name.

-- The run of an edit, locked: the caller may edit it and it is still open.
create function private.editable_checklist_run(p_run_id uuid)
returns public.checklist_runs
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
  if r.status <> 'open' then
    raise exception 'Liste kapalı' using errcode = '22023';
  end if;
  return r;
end
$$;

-- Checks the owner (null = HR), tells them, and returns the task's who.
create function private.checklist_owner(p_run public.checklist_runs, p_assignee_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.employees;
begin
  if p_assignee_id is null then
    return 'hr';
  end if;
  select * into e from public.employees
  where id = p_assignee_id and tenant_id = p_run.tenant_id and status <> 'left' and user_id is not null;
  if e.id is null then
    raise exception 'Sorumlu, hesabı olan etkin bir çalışan olmalı' using errcode = '22023';
  end if;
  if e.user_id is distinct from (select auth.uid()) then
    insert into public.notifications (tenant_id, employee_id, kind, data)
    values (p_run.tenant_id, e.id, 'checklist_task', jsonb_build_object('run_id', p_run.id, 'title', '1 görev'));
  end if;
  return case when e.id = p_run.employee_id then 'person' else 'manager' end;
end
$$;

create function private.add_checklist_task(p_run_id uuid, p_title text, p_assignee_id uuid, p_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs := private.editable_checklist_run(p_run_id);
  v_count int;
  v_id uuid;
begin
  if length(btrim(coalesce(p_title, ''))) not between 1 and 150 or p_due_on is null then
    raise exception 'Görev adı (en çok 150 karakter) ve son gün gerekli' using errcode = '22023';
  end if;
  select count(*) into v_count from public.checklist_tasks where run_id = r.id;
  if v_count >= 60 then
    raise exception 'Bir listede en çok 60 görev olabilir' using errcode = '22023';
  end if;
  insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, assignee_id, due_on)
  values (r.id, r.tenant_id,
    (select coalesce(max(sort), 0) + 1 from public.checklist_tasks where run_id = r.id),
    btrim(p_title), private.checklist_owner(r, p_assignee_id), p_assignee_id, p_due_on)
  returning id into v_id;
  return v_id;
end
$$;

create function private.reassign_checklist_task(p_task_id uuid, p_assignee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.checklist_runs := private.editable_checklist_run(
    (select run_id from public.checklist_tasks where id = p_task_id));
  t public.checklist_tasks;
begin
  select * into t from public.checklist_tasks where id = p_task_id for update;
  if t.id is null or t.done_at is not null or t.system_check is not null then
    raise exception 'Yalnızca bitmemiş ve elle işaretlenen görev devredilir' using errcode = '22023';
  end if;
  if t.assignee_id is not distinct from p_assignee_id then
    return;
  end if;
  update public.checklist_tasks set who = private.checklist_owner(r, p_assignee_id), assignee_id = p_assignee_id
  where id = t.id;
end
$$;

create function private.remove_checklist_task(p_task_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.editable_checklist_run((select run_id from public.checklist_tasks where id = p_task_id));
  delete from public.checklist_tasks where id = p_task_id and done_at is null;
  if not found then
    raise exception 'Tamamlanan görev silinmez' using errcode = '22023';
  end if;
end
$$;

create function public.add_checklist_task(p_run_id uuid, p_title text, p_assignee_id uuid, p_due_on date)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_checklist_task(p_run_id, p_title, p_assignee_id, p_due_on) $$;
create function public.reassign_checklist_task(p_task_id uuid, p_assignee_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.reassign_checklist_task(p_task_id, p_assignee_id) $$;
create function public.remove_checklist_task(p_task_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.remove_checklist_task(p_task_id) $$;

revoke all on function
  private.editable_checklist_run(uuid), private.checklist_owner(public.checklist_runs, uuid),
  private.add_checklist_task(uuid, text, uuid, date), private.reassign_checklist_task(uuid, uuid),
  private.remove_checklist_task(uuid),
  public.add_checklist_task(uuid, text, uuid, date), public.reassign_checklist_task(uuid, uuid),
  public.remove_checklist_task(uuid)
  from public, anon, authenticated;
grant execute on function
  private.add_checklist_task(uuid, text, uuid, date), private.reassign_checklist_task(uuid, uuid),
  private.remove_checklist_task(uuid),
  public.add_checklist_task(uuid, text, uuid, date), public.reassign_checklist_task(uuid, uuid),
  public.remove_checklist_task(uuid)
  to authenticated;
