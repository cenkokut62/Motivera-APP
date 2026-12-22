-- Checklists ("Süreçler"): when the hire or leave date on the card changes, the open list that was started for the old
-- date moves with it: every unfinished task shifts by the same number of days, tasks added by hand included. Finished
-- tasks keep their date. A list started for a date other than the one on the card stays as it is, and so does an exit
-- list when the leave date is cleared (HR closes it).

create or replace function private.checklists_on_employee()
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
  -- A started list follows its date. One started by hand for another date stays.
  if tg_op = 'UPDATE' then
    with moved as (
      update public.checklist_runs r set anchor_on = d.new_on
      from (values ('onboarding', old.hire_date, new.hire_date), ('offboarding', old.leave_date, new.leave_date)) d(kind, old_on, new_on)
      where r.employee_id = new.id and r.status = 'open' and r.kind = d.kind and r.anchor_on = d.old_on and d.new_on <> d.old_on
      returning r.id, d.new_on - d.old_on as days
    )
    update public.checklist_tasks k set due_on = k.due_on + m.days
    from moved m where k.run_id = m.id and k.done_at is null;
  end if;
  return null;
end
$$;

drop trigger employees_checklists on public.employees;
create trigger employees_checklists after insert or update of status, leave_date, hire_date on public.employees
  for each row execute function private.checklists_on_employee();
