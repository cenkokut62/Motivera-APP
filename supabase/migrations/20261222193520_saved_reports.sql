-- Reports ("Raporlar"): saved and scheduled reports (doc §10).
-- * A saved report is one person's own view: which report, its filters and a period. Nobody else sees it, and it holds
--   no report rows. The rows are read when the report is opened, with the permissions the person has at that moment.
-- * A schedule (every Monday, or the 1st of the month, 09:00 Istanbul) sends the owner a notification and an e-mail
--   with a link to the panel, never the file: personnel data must not leave for a mailbox.
-- * Nothing is sent when the person left, lost panel.access or the report's permission, or when the firm is locked.
-- * A fixed date range cannot be scheduled: every message would open the same old dates.

create table public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  report text not null check (report in ('personel', 'izin', 'izin-kullanim', 'tutar', 'zimmet', 'evrak')),
  name text not null check (length(btrim(name)) between 1 and 80),
  department text not null default '' check (length(department) <= 200),
  person text not null default '' check (length(person) <= 100),
  -- Only reports with a date range have a period.
  period text check (period in ('this_month', 'last_week', 'last_month', 'this_year', 'custom')),
  from_on date,
  to_on date,
  schedule text check (schedule in ('weekly', 'monthly')),
  last_sent_on date,
  created_at timestamptz not null default now(),
  constraint saved_reports_period check ((period is not null) = (report in ('izin-kullanim', 'tutar'))),
  constraint saved_reports_range check (
    case when period = 'custom' then from_on is not null and to_on is not null and from_on <= to_on and schedule is null
      else from_on is null and to_on is null end)
);
create index saved_reports_owner on public.saved_reports (owner_id, tenant_id);
create index saved_reports_tenant on public.saved_reports (tenant_id);

alter table public.saved_reports enable row level security;
revoke all on public.saved_reports from anon, authenticated;
grant all on public.saved_reports to service_role;
grant select, delete on public.saved_reports to authenticated;
grant insert (tenant_id, report, name, department, person, period, from_on, to_on, schedule)
  on public.saved_reports to authenticated;
grant update (name, schedule) on public.saved_reports to authenticated;
create policy saved_reports_own on public.saved_reports for all to authenticated
  using (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'))
  with check (owner_id = (select auth.uid()) and private.has_permission(tenant_id, 'panel.access'));
-- Not on last_sent_on: the job would write a line per message.
create trigger audit_saved_reports after insert or delete or update of name, schedule on public.saved_reports
  for each row execute function private.write_audit_log_redacted();

create function private.limit_saved_reports()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.saved_reports s where s.owner_id = new.owner_id and s.tenant_id = new.tenant_id) >= 20 then
    raise exception 'En çok 20 rapor kaydedebilirsiniz' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger saved_reports_limit before insert on public.saved_reports
  for each row execute function private.limit_saved_reports();

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack',
  'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue', 'checklist_comment',
  'report_ready'));

-- has_permission for someone who is not signed in here; like it, a narrower scope counts for scopable keys only.
create function private.user_has_permission(p_tenant_id uuid, p_user_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tenants t
      where t.id = p_tenant_id and t.owner_user_id = p_user_id and t.status in ('trial', 'active'))
    or exists (select 1 from public.tenants t
      join public.role_assignments ra on ra.tenant_id = t.id and ra.user_id = p_user_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
      join public.permissions p on p.key = rp.permission_key
      where t.id = p_tenant_id and t.status in ('trial', 'active') and (ra.scope_type = 'tenant' or p.scopable))
$$;

-- Daily; last_sent_on makes a second run on the same day harmless.
create function private.run_scheduled_reports(p_day date default (now() at time zone 'Europe/Istanbul')::date)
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

revoke all on function private.limit_saved_reports(), private.user_has_permission(uuid, uuid, text),
  private.run_scheduled_reports(date) from public, anon, authenticated;

select cron.schedule('scheduled-reports', '0 6 * * *', 'select private.run_scheduled_reports()');
