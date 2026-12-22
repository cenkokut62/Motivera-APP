-- Onboarding / offboarding checklists ("Süreçler", Faz 4; doc §10).
-- * Templates: one list per kind (onboarding, offboarding) per firm; items say what, who does it (hr = people holding
--   checklists.manage, manager = the person's manager, person = the person) and when (days from the anchor date: hire
--   date or leave date; negative = before). A ready example list is created the first time a manager opens them.
-- * Runs: starting a list for a person copies the items as tasks with real due dates and assignees, and notifies the
--   assignees once (kind checklist_task; push "Size yeni görev atandı" + "N görev", no person name). One open run per
--   person and kind. A manager closes it when everything is done.
-- * System items complete themselves from data: assets_returned (no open asset assignment) and documents_confirmed
--   (every active document that asks for confirmation is confirmed). They are derived on read, not stored.
-- * Permission checklists.manage (İK template) edits the lists, starts and closes runs and sees every run. Everyone
--   sees and completes their own tasks (my_checklist_tasks); HR tasks are shared by the permission holders.
-- * Shortcut: no reminders for overdue tasks yet (shown as overdue in the screens), no per-task comments, no external
--   system steps (account closing, payroll notices), no automatic start on hire or on leaving.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('checklists.manage', 'checklists');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['checklists.manage'] where name = 'İK';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack',
  'document_expiring', 'document_reminder', 'checklist_task'));

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('onboarding', 'offboarding')),
  unique (tenant_id, kind),
  unique (id, tenant_id)
);
create table public.checklist_template_items (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null,
  tenant_id uuid not null,
  sort integer not null,
  title text not null check (length(btrim(title)) between 1 and 150),
  who text not null check (who in ('hr', 'manager', 'person')),
  due_days integer not null check (due_days between -60 and 365),
  system_check text check (system_check in ('assets_returned', 'documents_confirmed')),
  foreign key (template_id, tenant_id) references public.checklist_templates (id, tenant_id) on delete cascade
);
create index checklist_template_items_tpl on public.checklist_template_items (template_id, sort);

create table public.checklist_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('onboarding', 'offboarding')),
  anchor_on date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  started_at timestamptz not null default now(),
  started_by uuid default auth.uid(),
  closed_at timestamptz,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  unique (id, tenant_id)
);
create unique index checklist_one_open_run on public.checklist_runs (employee_id, kind) where status = 'open';
create index checklist_runs_tenant on public.checklist_runs (tenant_id, status);

create table public.checklist_tasks (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null,
  tenant_id uuid not null,
  sort integer not null,
  title text not null,
  who text not null check (who in ('hr', 'manager', 'person')),
  assignee_id uuid,
  due_on date not null,
  system_check text check (system_check in ('assets_returned', 'documents_confirmed')),
  done_at timestamptz,
  done_by uuid,
  foreign key (run_id, tenant_id) references public.checklist_runs (id, tenant_id) on delete cascade,
  foreign key (assignee_id, tenant_id) references public.employees (id, tenant_id) on delete set null
);
create index checklist_tasks_run on public.checklist_tasks (run_id, sort);
create index checklist_tasks_assignee on public.checklist_tasks (assignee_id) where done_at is null;

alter table public.checklist_templates enable row level security;
alter table public.checklist_template_items enable row level security;
alter table public.checklist_runs enable row level security;
alter table public.checklist_tasks enable row level security;
revoke all on public.checklist_templates, public.checklist_template_items, public.checklist_runs,
  public.checklist_tasks from anon, authenticated;
grant all on public.checklist_templates, public.checklist_template_items, public.checklist_runs,
  public.checklist_tasks to service_role;
grant select on public.checklist_templates, public.checklist_template_items, public.checklist_runs,
  public.checklist_tasks to authenticated;
create policy checklist_templates_manager_read on public.checklist_templates for select to authenticated
  using (private.has_permission(tenant_id, 'checklists.manage'));
create policy checklist_template_items_manager_read on public.checklist_template_items for select to authenticated
  using (private.has_permission(tenant_id, 'checklists.manage'));
create policy checklist_runs_manager_read on public.checklist_runs for select to authenticated
  using (private.has_permission(tenant_id, 'checklists.manage'));
create policy checklist_tasks_manager_read on public.checklist_tasks for select to authenticated
  using (private.has_permission(tenant_id, 'checklists.manage'));
create trigger audit_checklist_template_items after insert or update or delete on public.checklist_template_items
  for each row execute function private.write_audit_log_redacted();
create trigger audit_checklist_runs after insert or update or delete on public.checklist_runs
  for each row execute function private.write_audit_log_redacted();
create trigger audit_checklist_tasks after insert or update or delete on public.checklist_tasks
  for each row execute function private.write_audit_log_redacted();

-- Derived completion: a done stamp, or a system item whose condition already holds.
create function private.checklist_task_done(p_task public.checklist_tasks, p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_task.done_at is not null
    or (p_task.system_check = 'assets_returned' and not exists (
      select 1 from public.asset_assignments s where s.employee_id = p_employee and s.returned_at is null))
    or (p_task.system_check = 'documents_confirmed' and not exists (
      select 1 from public.company_documents d
      where d.tenant_id = p_task.tenant_id and d.status = 'active' and d.requires_ack
        and not exists (select 1 from public.document_acks k
          where k.document_id = d.id and k.version = d.current_version and k.employee_id = p_employee)))
$$;

-- The ready example lists, created on first use.
create function private.ensure_checklists(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_on uuid;
  v_off uuid;
begin
  if exists (select 1 from public.checklist_templates where tenant_id = p_tenant_id) then
    return;
  end if;
  insert into public.checklist_templates (tenant_id, kind) values (p_tenant_id, 'onboarding') returning id into v_on;
  insert into public.checklist_templates (tenant_id, kind) values (p_tenant_id, 'offboarding') returning id into v_off;
  insert into public.checklist_template_items (template_id, tenant_id, sort, title, who, due_days, system_check) values
    (v_on, p_tenant_id, 1, 'Kurum e-posta ve sistem erişimlerini aç', 'hr', -1, null),
    (v_on, p_tenant_id, 2, 'İş sözleşmesini imzalat', 'hr', 0, null),
    (v_on, p_tenant_id, 3, 'Gerekli zimmetleri teslim et (bilgisayar, telefon, kart)', 'hr', 0, null),
    (v_on, p_tenant_id, 4, 'Karşılama görüşmesini yap ve ekibe tanıt', 'manager', 1, null),
    (v_on, p_tenant_id, 5, 'Acil durum kişisini kartına gir', 'person', 3, null),
    (v_on, p_tenant_id, 6, 'Onay istenen evrakları oku ve onayla', 'person', 7, 'documents_confirmed'),
    (v_on, p_tenant_id, 7, 'İşe uyum planını hazırla ve paylaş', 'manager', 7, null);
  insert into public.checklist_template_items (template_id, tenant_id, sort, title, who, due_days, system_check) values
    (v_off, p_tenant_id, 1, 'Çıkış görüşmesini yap', 'manager', -3, null),
    (v_off, p_tenant_id, 2, 'Devir teslim notlarını ve açık işleri al', 'manager', -3, null),
    (v_off, p_tenant_id, 3, 'Yıllık izin bakiyesini kontrol et', 'hr', -3, null),
    (v_off, p_tenant_id, 4, 'Üzerindeki zimmetleri iade et', 'hr', 0, 'assets_returned'),
    (v_off, p_tenant_id, 5, 'Çıkış evraklarını hazırla ve imzalat', 'hr', 0, null),
    (v_off, p_tenant_id, 6, 'Sistem ve e-posta erişimlerini kapat', 'hr', 0, null);
end
$$;

-- Notify the people who must act: HR holders once, each assignee once; text carries no person name.
create function private.notify_checklist(p_run public.checklist_runs)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select p_run.tenant_id, who_id, 'checklist_task',
    jsonb_build_object('run_id', p_run.id, 'title', n || ' görev')
  from (
    select t.assignee_id as who_id, count(*)::int as n from public.checklist_tasks t
    where t.run_id = p_run.id and t.assignee_id is not null and t.system_check is null
    group by t.assignee_id
    union all
    select h.id, (select count(*)::int from public.checklist_tasks t
      where t.run_id = p_run.id and t.who = 'hr' and t.system_check is null)
    from (
      select distinct e.id from public.employees e
      join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'checklists.manage'
      where e.tenant_id = p_run.tenant_id and e.status <> 'left' and e.user_id is not null) h
  ) x
  join public.employees e on e.id = x.who_id and e.status <> 'left' and e.user_id is not null
  where x.n > 0;
end
$$;

create function private.save_checklist_template(p_tenant_id uuid, p_kind text, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tpl uuid;
  i integer := 0;
  x jsonb;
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
    insert into public.checklist_template_items (template_id, tenant_id, sort, title, who, due_days, system_check)
    values (v_tpl, p_tenant_id, i, btrim(x ->> 'title'), x ->> 'who', coalesce((x ->> 'due_days')::int, 0),
      nullif(x ->> 'system_check', ''));
  end loop;
end
$$;

create function private.list_checklist_templates(p_tenant_id uuid)
returns table (kind text, items jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.ensure_checklists(p_tenant_id);
  return query
  select t.kind, coalesce((select jsonb_agg(jsonb_build_object('title', i.title, 'who', i.who,
      'due_days', i.due_days, 'system_check', i.system_check) order by i.sort)
    from public.checklist_template_items i where i.template_id = t.id), '[]'::jsonb)
  from public.checklist_templates t where t.tenant_id = p_tenant_id order by t.kind desc;
end
$$;

create function private.start_checklist(p_employee_id uuid, p_kind text, p_anchor date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.employees;
  v_tpl uuid;
  r public.checklist_runs;
begin
  select * into e from public.employees where id = p_employee_id;
  if e.id is null or not private.has_permission(e.tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind not in ('onboarding', 'offboarding') or p_anchor is null then
    raise exception 'Tür ve tarih gerekli' using errcode = '22023';
  end if;
  perform private.ensure_checklists(e.tenant_id);
  select id into v_tpl from public.checklist_templates where tenant_id = e.tenant_id and kind = p_kind;
  if not exists (select 1 from public.checklist_template_items where template_id = v_tpl) then
    raise exception 'Liste boş, önce madde ekleyin' using errcode = '22023';
  end if;
  begin
    insert into public.checklist_runs (tenant_id, employee_id, kind, anchor_on)
    values (e.tenant_id, e.id, p_kind, p_anchor) returning * into r;
  exception when unique_violation then
    raise exception 'Bu kişi için açık bir liste var' using errcode = '23505';
  end;
  insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, assignee_id, due_on, system_check)
  select r.id, r.tenant_id, i.sort, i.title,
    case when i.who = 'manager' and private.flow_upper(e.id) is null then 'hr' else i.who end,
    case i.who when 'person' then e.id when 'manager' then private.flow_upper(e.id) else null end,
    p_anchor + i.due_days, i.system_check
  from public.checklist_template_items i where i.template_id = v_tpl order by i.sort;
  perform private.notify_checklist(r);
  return r.id;
end
$$;

create function private.complete_checklist_task(p_task_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
  if not (private.has_permission(t.tenant_id, 'checklists.manage') or (v_me is not null and t.assignee_id = v_me)) then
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

create function private.close_checklist(p_run_id uuid)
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
  where kind = 'checklist_task' and read_at is null and data ->> 'run_id' = r.id::text;
end
$$;

-- Open and recently closed runs of the firm, with progress.
create function private.list_checklist_runs(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, full_name text, kind text, anchor_on date, status text, total integer,
  done integer, overdue integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select r.id, r.employee_id, e.first_name || ' ' || e.last_name, r.kind, r.anchor_on, r.status,
    count(t.id)::int,
    count(t.id) filter (where private.checklist_task_done(t, r.employee_id))::int,
    count(t.id) filter (where not private.checklist_task_done(t, r.employee_id) and t.due_on < current_date)::int
  from public.checklist_runs r
  join public.employees e on e.id = r.employee_id
  left join public.checklist_tasks t on t.run_id = r.id
  where r.tenant_id = p_tenant_id and (r.status = 'open' or r.closed_at > now() - interval '60 days')
  group by r.id, e.first_name, e.last_name
  order by r.status, r.anchor_on desc
  limit 200;
end
$$;

-- Tasks of one run (managers) or of one person's runs; done is the derived state.
create function private.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz)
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
    private.checklist_task_done(t, r.employee_id), t.system_check is not null, t.done_at
  from public.checklist_tasks t left join public.employees a on a.id = t.assignee_id
  where t.run_id = r.id order by t.sort;
end
$$;

create function private.employee_checklist_runs(p_employee_id uuid)
returns table (id uuid, kind text, anchor_on date, status text, total integer, done integer, overdue integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.employees e
      where e.id = p_employee_id and private.has_permission(e.tenant_id, 'checklists.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select r.id, r.kind, r.anchor_on, r.status, count(t.id)::int,
    count(t.id) filter (where private.checklist_task_done(t, r.employee_id))::int,
    count(t.id) filter (where not private.checklist_task_done(t, r.employee_id) and t.due_on < current_date)::int
  from public.checklist_runs r left join public.checklist_tasks t on t.run_id = r.id
  where r.employee_id = p_employee_id
  group by r.id order by r.status, r.anchor_on desc limit 20;
end
$$;

-- My open tasks: assigned to me, plus HR tasks when I hold the permission.
create function private.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean)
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
    t.assignee_id is null
  from public.checklist_tasks t
  join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
  join public.employees e on e.id = r.employee_id
  where t.tenant_id = p_tenant_id and t.system_check is null and t.done_at is null
    and ((v_me is not null and t.assignee_id = v_me) or (v_hr and t.assignee_id is null))
  order by t.due_on, t.sort
  limit 300;
end
$$;

-- public wrappers (security invoker) ---------------------------------------------------------------------
create function public.save_checklist_template(p_tenant_id uuid, p_kind text, p_items jsonb)
returns void language sql security invoker set search_path = ''
as $$ select private.save_checklist_template(p_tenant_id, p_kind, p_items) $$;
create function public.list_checklist_templates(p_tenant_id uuid)
returns table (kind text, items jsonb) language sql security invoker set search_path = ''
as $$ select * from private.list_checklist_templates(p_tenant_id) $$;
create function public.start_checklist(p_employee_id uuid, p_kind text, p_anchor date)
returns uuid language sql security invoker set search_path = ''
as $$ select private.start_checklist(p_employee_id, p_kind, p_anchor) $$;
create function public.complete_checklist_task(p_task_id uuid, p_done boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.complete_checklist_task(p_task_id, p_done) $$;
create function public.close_checklist(p_run_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.close_checklist(p_run_id) $$;
create function public.list_checklist_runs(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, full_name text, kind text, anchor_on date, status text, total integer,
  done integer, overdue integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_checklist_runs(p_tenant_id) $$;
create function public.checklist_tasks_of(p_run_id uuid)
returns table (id uuid, sort integer, title text, who text, assignee_name text, due_on date, done boolean,
  auto boolean, done_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.checklist_tasks_of(p_run_id) $$;
create function public.employee_checklist_runs(p_employee_id uuid)
returns table (id uuid, kind text, anchor_on date, status text, total integer, done integer, overdue integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.employee_checklist_runs(p_employee_id) $$;
create function public.my_checklist_tasks(p_tenant_id uuid)
returns table (id uuid, title text, due_on date, kind text, person_name text, overdue boolean, shared boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_checklist_tasks(p_tenant_id) $$;

revoke all on function
  private.checklist_task_done(public.checklist_tasks, uuid), private.ensure_checklists(uuid),
  private.notify_checklist(public.checklist_runs),
  private.save_checklist_template(uuid, text, jsonb), private.list_checklist_templates(uuid),
  private.start_checklist(uuid, text, date), private.complete_checklist_task(uuid, boolean),
  private.close_checklist(uuid), private.list_checklist_runs(uuid), private.checklist_tasks_of(uuid),
  private.employee_checklist_runs(uuid), private.my_checklist_tasks(uuid),
  public.save_checklist_template(uuid, text, jsonb), public.list_checklist_templates(uuid),
  public.start_checklist(uuid, text, date), public.complete_checklist_task(uuid, boolean),
  public.close_checklist(uuid), public.list_checklist_runs(uuid), public.checklist_tasks_of(uuid),
  public.employee_checklist_runs(uuid), public.my_checklist_tasks(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_checklist_template(uuid, text, jsonb), private.list_checklist_templates(uuid),
  private.start_checklist(uuid, text, date), private.complete_checklist_task(uuid, boolean),
  private.close_checklist(uuid), private.list_checklist_runs(uuid), private.checklist_tasks_of(uuid),
  private.employee_checklist_runs(uuid), private.my_checklist_tasks(uuid),
  public.save_checklist_template(uuid, text, jsonb), public.list_checklist_templates(uuid),
  public.start_checklist(uuid, text, date), public.complete_checklist_task(uuid, boolean),
  public.close_checklist(uuid), public.list_checklist_runs(uuid), public.checklist_tasks_of(uuid),
  public.employee_checklist_runs(uuid), public.my_checklist_tasks(uuid)
  to authenticated;
