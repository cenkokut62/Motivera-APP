-- Checklists ("Süreçler"), overdue reminders (doc §10).
-- * private.run_checklist_reminders (pg_cron, daily 06:00 UTC = 09:00 Istanbul, active/trial firms, open runs): one
--   notification per person (kind checklist_overdue, "N görev", no person name) on the 1st, 8th and 15th day after
--   a task's due date, so at most three times per task. N counts all of the person's overdue tasks.
-- * HR tasks go to the people holding checklists.manage. So does a task whose assignee left or has no account:
--   nobody else would hear about it.
-- * The days come from due_on, nothing is stored. Shortcut: a day on which the job does not run is not made up for,
--   and running it twice in a day notifies twice; store the last reminder if that starts to matter.
-- * System items (assets returned, documents confirmed) are not reminded here, as in the start notice.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack',
  'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue'));

create function private.run_checklist_reminders()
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
    join public.tenants t on t.id = k.tenant_id and t.status in ('trial', 'active')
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

revoke all on function private.run_checklist_reminders() from public, anon, authenticated;

select cron.schedule('checklist-reminders', '0 6 * * *', 'select private.run_checklist_reminders()');
