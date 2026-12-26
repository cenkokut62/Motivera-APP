-- Policy confirmation reminders and review date (doc §7, decision 2026-12-26).
-- * policies.manage reminds unconfirmed people by hand (public.remind_policy), at most once a day per person.
-- * Optional automatic reminder per policy (pg_cron, daily 06:00 UTC = 09:00 Istanbul, active/trial firms): 3 days after
--   the version is published, then every 3 days, at most 3 times per version. A new version restarts the count.
--   Days are compared as dates, so a cron run that starts a moment early does not slip to the next day.
-- * The counters live outside public.policies: each daily update would otherwise land in the firm's audit log.
-- * Optional review date: from 30 days before it, people whose role holds policies.manage are told once per date.
-- * The confirmation report also returns department, job and when the person was last reminded.
-- * Push texts carry the policy name only (firm content, no person data).

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table public.policies
  add column ack_auto_remind boolean not null default false,
  add column review_date date;
grant update (ack_auto_remind, review_date) on public.policies to authenticated;

create table private.policy_reminder_state (
  policy_id uuid primary key references public.policies (id) on delete cascade,
  reminder_count smallint not null default 0,
  last_reminded_at timestamptz,
  review_notified_for date
);
alter table private.policy_reminder_state enable row level security;
revoke all on private.policy_reminder_state from public, anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage',
  'policy_reminder', 'policy_review'));
select pg_temp.patch('private.push_topic(text)', $a$'policy_published')$a$,
  $b$'policy_published', 'policy_reminder', 'policy_review')$b$);

-- The unconfirmed people of the published version who were not reminded in the last day. null = everybody.
create function private.send_policy_reminder(p_policy_id uuid, p_employee_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select e.tenant_id, e.id, 'policy_reminder',
    jsonb_build_object('title', p.name, 'policy_id', p.id, 'version', v.version)
  from public.policies p
  join public.policy_versions v on v.policy_id = p.id and v.status = 'published'
  join public.tenants t on t.id = p.tenant_id and t.status in ('trial', 'active')
  join public.employees e on e.tenant_id = p.tenant_id and e.status <> 'left' and e.user_id is not null
  where p.id = p_policy_id and p.require_ack and p.employee_visible
    and private.tenant_has_feature(p.tenant_id, 'flows')
    and (p_employee_ids is null or e.id = any (p_employee_ids))
    and not exists (select 1 from public.policy_acks k
      where k.policy_id = p.id and k.version = v.version and k.employee_id = e.id)
    and not exists (select 1 from public.notifications n
      where n.employee_id = e.id and n.kind = 'policy_reminder' and n.data ->> 'policy_id' = p.id::text
        and n.data ->> 'version' = v.version::text and n.created_at > now() - interval '23 hours');
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function private.send_policy_reminder(uuid, uuid[]) from public, anon, authenticated;

create function private.remind_policy(p_policy_id uuid, p_employee_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.policies p
    where p.id = p_policy_id and private.has_permission(p.tenant_id, 'policies.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.send_policy_reminder(p_policy_id, p_employee_ids);
end
$$;
create function public.remind_policy(p_policy_id uuid, p_employee_ids uuid[] default null)
returns int language sql security invoker set search_path = ''
as $$ select private.remind_policy(p_policy_id, p_employee_ids) $$;
revoke all on function private.remind_policy(uuid, uuid[]), public.remind_policy(uuid, uuid[]) from public, anon;
grant execute on function private.remind_policy(uuid, uuid[]), public.remind_policy(uuid, uuid[]) to authenticated;

create function private.run_policy_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  p record;
  v_count int := 0;
begin
  for p in select x.id from public.policies x
    join public.policy_versions v on v.policy_id = x.id and v.status = 'published'
    join public.tenants t on t.id = x.tenant_id and t.status in ('trial', 'active')
    left join private.policy_reminder_state s on s.policy_id = x.id
    where x.ack_auto_remind and x.require_ack and x.employee_visible and coalesce(s.reminder_count, 0) < 3
      and v.published_at::date <= current_date - 3
      and (s.last_reminded_at is null or s.last_reminded_at::date <= current_date - 3)
    for update of x skip locked loop
    if private.send_policy_reminder(p.id, null) > 0 then
      insert into private.policy_reminder_state as s (policy_id, reminder_count, last_reminded_at)
      values (p.id, 1, now())
      on conflict (policy_id) do update set reminder_count = s.reminder_count + 1, last_reminded_at = now();
      v_count := v_count + 1;
    end if;
  end loop;

  for p in select x.* from public.policies x
    join public.tenants t on t.id = x.tenant_id and t.status in ('trial', 'active')
    left join private.policy_reminder_state s on s.policy_id = x.id
    where x.review_date <= current_date + 30 and s.review_notified_for is distinct from x.review_date
      and private.tenant_has_feature(x.tenant_id, 'flows')
    for update of x skip locked loop
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select distinct e.tenant_id, e.id, 'policy_review',
      jsonb_build_object('title', p.name, 'policy_id', p.id, 'review_date', p.review_date)
    from public.employees e
    join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'policies.manage'
    where e.tenant_id = p.tenant_id and e.status <> 'left' and e.user_id is not null;
    insert into private.policy_reminder_state (policy_id, review_notified_for) values (p.id, p.review_date)
    on conflict (policy_id) do update set review_notified_for = excluded.review_notified_for;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;
revoke all on function private.run_policy_reminders() from public, anon, authenticated;
select cron.schedule('policy-reminders', '0 6 * * *', 'select private.run_policy_reminders()');

-- A new version starts counting again.
create function private.restart_policy_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.policy_reminder_state set reminder_count = 0, last_reminded_at = null
  where policy_id = new.policy_id;
  return null;
end
$$;
create trigger restart_reminders after update of status on public.policy_versions
  for each row when (new.status = 'published' and old.status is distinct from 'published')
  execute function private.restart_policy_reminders();

-- Confirming reads the reminders.
create function private.read_policy_reminders()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications set read_at = now()
  where employee_id = new.employee_id and kind = 'policy_reminder' and read_at is null
    and data ->> 'policy_id' = new.policy_id::text;
  return null;
end
$$;
create trigger read_reminders after insert on public.policy_acks
  for each row execute function private.read_policy_reminders();

-- The report gains columns, so it is created again.
drop function public.policy_ack_report(uuid);
drop function private.policy_ack_report(uuid);
create function private.policy_ack_report(p_policy_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz, department text, job text,
  reminded_at timestamptz, has_account boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.policies p
    where p.id = p_policy_id and private.has_permission(p.tenant_id, 'policies.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, k.acked_at, d.name, coalesce(e.title, pos.name),
    (select max(n.created_at) from public.notifications n
      where n.employee_id = e.id and n.kind = 'policy_reminder' and n.data ->> 'policy_id' = p.id::text
        and n.data ->> 'version' = v.version::text),
    e.user_id is not null
  from public.policies p
  join public.policy_versions v on v.policy_id = p.id and v.status = 'published'
  join public.employees e on e.tenant_id = p.tenant_id and e.status <> 'left'
  join public.positions pos on pos.id = e.position_id
  join public.departments d on d.id = pos.department_id
  left join public.policy_acks k on k.policy_id = p.id and k.version = v.version and k.employee_id = e.id
  where p.id = p_policy_id
  order by k.acked_at nulls first, e.first_name, e.last_name;
end
$$;
create function public.policy_ack_report(p_policy_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz, department text, job text,
  reminded_at timestamptz, has_account boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.policy_ack_report(p_policy_id) $$;
revoke all on function private.policy_ack_report(uuid), public.policy_ack_report(uuid) from public, anon;
grant execute on function private.policy_ack_report(uuid), public.policy_ack_report(uuid) to authenticated;
