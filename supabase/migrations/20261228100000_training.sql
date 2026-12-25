-- Training and certificate renewal: the firm's own list of trainings, who took which and when, and a reminder before
-- a certificate runs out. Validity periods are typed by the firm; no statutory period is built in.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

------------------------------------------------------------------------------ module and permissions
create or replace function private.all_features()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    -- sync:features:start
    'hr_documents', 'hr_checklists', 'hr_payroll', 'hr_fields', 'hr_discipline', 'hr_special',
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports', 'training'
    -- sync:features:end
  ]
$$;
-- Packages that contained everything until now contain the new module too.
update public.plans set features = features || array['training']
where features @> array['hr_documents', 'hr_checklists', 'hr_payroll', 'hr_fields', 'hr_discipline', 'hr_special',
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports']
  and not features @> array['training'];
alter table public.plans alter column features set default private.all_features();

create or replace function private.permission_feature(p_key text)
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
    when p_key like 'advances.%' then 'advance'
    when p_key like 'employees.training.%' then 'training'
  end
$$;

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.training.view', 'employees'),
  ('employees.training.edit', 'employees');
-- sync:permissions:end
update public.permissions set scopable = true where key in ('employees.training.view', 'employees.training.edit');
update public.role_templates
set permission_keys = permission_keys || array['employees.training.view', 'employees.training.edit']
where name = 'İK';
-- Roles that already look after personnel documents look after certificates too.
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, replace(p.permission_key, '.documents.', '.training.')
from public.role_permissions p where p.permission_key in ('employees.documents.view', 'employees.documents.edit')
on conflict do nothing;

------------------------------------------------------------------------------ tables
create table public.trainings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 150),
  -- Null: never expires.
  valid_months int check (valid_months between 1 and 600),
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);
create table public.training_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  training_id uuid not null,
  employee_id uuid not null,
  completed_on date not null check (completed_on >= '1970-01-01'),
  expires_on date check (expires_on is null or expires_on >= completed_on),
  -- 0 nothing sent, 1 "soon", 2 "expired".
  reminded_stage smallint not null default 0 check (reminded_stage between 0 and 2),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (training_id, tenant_id) references public.trainings (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  unique (employee_id, training_id, completed_on)
);
create index training_records_tenant on public.training_records (tenant_id, expires_on);
create index training_records_training on public.training_records (training_id, tenant_id);

create function private.training_expiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.expires_on is null then
    select (new.completed_on + make_interval(months => t.valid_months))::date into new.expires_on
    from public.trainings t where t.id = new.training_id and t.valid_months is not null;
  end if;
  return new;
end
$$;
revoke all on function private.training_expiry() from public, anon, authenticated;
create trigger training_expiry before insert on public.training_records
  for each row execute function private.training_expiry();

alter table public.trainings enable row level security;
alter table public.training_records enable row level security;
revoke all on public.trainings, public.training_records from anon, authenticated;
grant select, delete on public.trainings, public.training_records to authenticated;
grant insert (tenant_id, name, valid_months) on public.trainings to authenticated;
grant update (name, valid_months) on public.trainings to authenticated;
grant insert (tenant_id, training_id, employee_id, completed_on, expires_on) on public.training_records to authenticated;
grant all on public.trainings, public.training_records to service_role;

create policy trainings_read on public.trainings for select to authenticated
  using (private.has_permission(tenant_id, 'employees.training.view')
    or private.has_permission(tenant_id, 'employees.training.edit')
    or exists (select 1 from public.employees e where e.tenant_id = trainings.tenant_id and e.user_id = (select auth.uid())));
create policy trainings_add on public.trainings for insert to authenticated
  with check (private.has_permission(tenant_id, 'employees.training.edit'));
create policy trainings_change on public.trainings for update to authenticated
  using (private.has_permission(tenant_id, 'employees.training.edit'))
  with check (private.has_permission(tenant_id, 'employees.training.edit'));
create policy trainings_remove on public.trainings for delete to authenticated
  using (private.has_permission(tenant_id, 'employees.training.edit'));
create policy training_records_read on public.training_records for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.training.view') or private.is_my_employee(employee_id));
create policy training_records_add on public.training_records for insert to authenticated
  with check (private.can_on_employee(employee_id, 'employees.training.edit'));
create policy training_records_remove on public.training_records for delete to authenticated
  using (private.can_on_employee(employee_id, 'employees.training.edit'));

create trigger audit_trainings after insert or update or delete on public.trainings
  for each row execute function private.write_audit_log_redacted();
create trigger audit_training_records after insert or delete on public.training_records
  for each row execute function private.write_audit_log_redacted();

------------------------------------------------------------------------------ reminders
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring'));
select pg_temp.patch('private.push_topic(text)', $a$'document_expiring', $a$, $b$'document_expiring', 'training_expiring', $b$);

-- Only a person's latest record of a training counts: a renewed certificate silences the old one.
create function private.run_training_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_stage smallint;
  v_count int := 0;
begin
  for r in
    select x.*, t.name from public.training_records x
    join public.trainings t on t.id = x.training_id
    join public.employees e on e.id = x.employee_id and e.status <> 'left'
    join public.tenants f on f.id = x.tenant_id and f.status in ('trial', 'active')
    where x.expires_on <= current_date + 30 and private.tenant_has_feature(x.tenant_id, 'training')
      and not exists (select 1 from public.training_records n where n.employee_id = x.employee_id
        and n.training_id = x.training_id and n.completed_on > x.completed_on)
    for update of x skip locked
  loop
    v_stage := case when r.expires_on < current_date then 2 else 1 end;
    continue when v_stage <= r.reminded_stage;
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select e.tenant_id, e.id, 'training_expiring',
      jsonb_build_object('title', r.name, 'expired', v_stage = 2, 'own', e.id = r.employee_id,
        'subject_name', s.first_name || ' ' || s.last_name)
    from public.employees s
    join public.employees e on e.tenant_id = s.tenant_id and e.status <> 'left' and e.user_id is not null
    where s.id = r.employee_id
      and (e.id = s.id or exists (select 1 from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'employees.training.edit'
        where ra.user_id = e.user_id and ra.tenant_id = e.tenant_id and ra.scope_type = 'tenant'));
    update public.training_records set reminded_stage = v_stage where id = r.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;
revoke all on function private.run_training_reminders() from public, anon, authenticated;
select cron.schedule('training-reminders', '20 6 * * *', 'select private.run_training_reminders()');

------------------------------------------------------------------------------ export and anonymisation
select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    'positions', (select$a$,
  $b$    'training_records', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no, 'training', tr.name,
        'completed_on', x.completed_on, 'expires_on', x.expires_on) order by x.completed_on)
      from public.training_records x join public.trainings tr on tr.id = x.training_id
      join public.employees e on e.id = x.employee_id where x.tenant_id = p_tenant_id),
    'positions', (select$b$);

create or replace function private.shred_anonymized_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.employee_discipline where tenant_id = new.id;
  delete from private.employee_special where tenant_id = new.id;
  delete from private.employee_salaries where tenant_id = new.id;
  delete from private.employee_secure where tenant_id = new.id;
  -- Unsent values of these two would otherwise stay: a locked firm's queue is never claimed.
  delete from private.outbox where tenant_id = new.id and channel in ('webhook', 'document');
  delete from private.webhook_endpoints where tenant_id = new.id;
  update public.advances set note = null where tenant_id = new.id;
  delete from private.advance_documents where tenant_id = new.id;
  update public.advance_settlements set note = null where tenant_id = new.id;
  delete from private.iban_requests where tenant_id = new.id;
  delete from private.discipline_cases where tenant_id = new.id;
  delete from public.absences where tenant_id = new.id;
  delete from public.training_records where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;
