-- Checklists ("Süreçler"): start by themselves, and take over a leaver's tasks (doc §10).
-- * checklist_templates.auto_start, off by default; people holding checklists.manage switch it per list.
--   onboarding: when a card is added whose hire date is at most 7 days ago or in the future. The limit keeps a first
--     import of the existing staff from opening a list for everyone.
--   offboarding: when a card gets both the status leaving/left and a leave date. Skipped when the person already has
--     an exit list for this employment (anchor on or after the hire date).
--   Whoever edits the card needs no checklists.manage. An empty list or an open run starts nothing and never blocks
--   the change of the card. Shortcut: moving the leave date later does not move the due dates of a started list.
-- * When a person becomes left, their unfinished tasks in open lists become shared HR tasks and HR is told once
--   ("N görev"). Tasks of the person themselves go to HR as well when the list starts after they left.

alter table public.checklist_templates add column auto_start boolean not null default false;
create trigger audit_checklist_templates after insert or update or delete on public.checklist_templates
  for each row execute function private.write_audit_log_redacted();

-- Copies the list for a person and notifies the owners; null when there is nothing to start. No permission check:
-- callers do that.
create function private.begin_checklist(e public.employees, p_kind text, p_anchor date)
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

create or replace function private.start_checklist(p_employee_id uuid, p_kind text, p_anchor date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.employees;
  v_run uuid;
begin
  select * into e from public.employees where id = p_employee_id;
  if e.id is null or not private.has_permission(e.tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_kind not in ('onboarding', 'offboarding') or p_anchor is null then
    raise exception 'Tür ve tarih gerekli' using errcode = '22023';
  end if;
  perform private.ensure_checklists(e.tenant_id);
  if exists (select 1 from public.checklist_runs where employee_id = e.id and kind = p_kind and status = 'open') then
    raise exception 'Bu kişi için açık bir liste var' using errcode = '23505';
  end if;
  v_run := private.begin_checklist(e, p_kind, p_anchor);
  if v_run is null then
    raise exception 'Liste boş, önce madde ekleyin' using errcode = '22023';
  end if;
  return v_run;
end
$$;

create function private.checklists_on_employee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_anchor date;
  v_count int;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('leaving', 'left') and new.hire_date >= current_date - 7 then
      v_kind := 'onboarding';
      v_anchor := new.hire_date;
    end if;
  elsif new.status in ('leaving', 'left') and new.leave_date is not null
    and (old.status not in ('leaving', 'left') or old.leave_date is null)
    and not exists (select 1 from public.checklist_runs r
      where r.employee_id = new.id and r.kind = 'offboarding' and r.anchor_on >= new.hire_date) then
    v_kind := 'offboarding';
    v_anchor := new.leave_date;
  end if;
  if v_kind is not null and exists (select 1 from public.checklist_templates t
      where t.tenant_id = new.tenant_id and t.kind = v_kind and t.auto_start) then
    perform private.begin_checklist(new, v_kind, v_anchor);
  end if;

  if tg_op = 'UPDATE' and new.status = 'left' and old.status <> 'left' then
    update public.checklist_tasks k set assignee_id = null, who = 'hr'
    from public.checklist_runs r
    where r.id = k.run_id and r.status = 'open' and k.assignee_id = new.id and k.done_at is null
      and k.system_check is null;
    get diagnostics v_count = row_count;
    if v_count > 0 then
      insert into public.notifications (tenant_id, employee_id, kind, data)
      select distinct h.tenant_id, h.id, 'checklist_task', jsonb_build_object('title', v_count || ' görev')
      from public.employees h
      join public.role_assignments ra on ra.user_id = h.user_id and ra.tenant_id = h.tenant_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'checklists.manage'
      where h.tenant_id = new.tenant_id and h.status <> 'left' and h.id <> new.id;
    end if;
  end if;
  return null;
end
$$;
create trigger employees_checklists after insert or update of status, leave_date on public.employees
  for each row execute function private.checklists_on_employee();

create function private.set_checklist_auto_start(p_tenant_id uuid, p_kind text, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'checklists.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.ensure_checklists(p_tenant_id);
  update public.checklist_templates set auto_start = p_on where tenant_id = p_tenant_id and kind = p_kind;
  if not found then
    raise exception 'Liste bulunamadı' using errcode = '22023';
  end if;
end
$$;
create function public.set_checklist_auto_start(p_tenant_id uuid, p_kind text, p_on boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_checklist_auto_start(p_tenant_id, p_kind, p_on) $$;

-- The lists screen also reads the switch.
drop function public.list_checklist_templates(uuid);
drop function private.list_checklist_templates(uuid);
create function private.list_checklist_templates(p_tenant_id uuid)
returns table (kind text, items jsonb, auto_start boolean)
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
    from public.checklist_template_items i where i.template_id = t.id), '[]'::jsonb), t.auto_start
  from public.checklist_templates t where t.tenant_id = p_tenant_id order by t.kind desc;
end
$$;
create function public.list_checklist_templates(p_tenant_id uuid)
returns table (kind text, items jsonb, auto_start boolean) language sql security invoker set search_path = ''
as $$ select * from private.list_checklist_templates(p_tenant_id) $$;

revoke all on function
  private.begin_checklist(public.employees, text, date), private.checklists_on_employee(),
  private.set_checklist_auto_start(uuid, text, boolean), private.list_checklist_templates(uuid),
  public.set_checklist_auto_start(uuid, text, boolean), public.list_checklist_templates(uuid)
  from public, anon, authenticated;
grant execute on function
  private.set_checklist_auto_start(uuid, text, boolean), private.list_checklist_templates(uuid),
  public.set_checklist_auto_start(uuid, text, boolean), public.list_checklist_templates(uuid)
  to authenticated;
