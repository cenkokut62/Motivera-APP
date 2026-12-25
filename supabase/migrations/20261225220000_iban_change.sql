-- The employee asks to change their IBAN; a payroll editor decides (doc §4, decision 2026-12-25). The value never
-- goes through the flow engine: it is sealed with the firm's key at once, in its own private table.

create table private.iban_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  iban bytea,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  note text check (length(note) <= 500),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create unique index iban_requests_one_pending on private.iban_requests (employee_id) where status = 'pending';
create index iban_requests_tenant on private.iban_requests (tenant_id);
alter table private.iban_requests enable row level security;
revoke all on private.iban_requests from public, anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'iban_requested', 'iban_decided'));

create or replace function private.push_topic(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('approval_decided', 'exception_offered', 'rules_rejected', 'flow_message', 'request_completed',
      'request_withdrawn', 'advance_paid', 'advance_reminder', 'advance_converted', 'advance_document', 'iban_decided')
      then 'requests'
    when p_kind in ('announcement', 'announcement_reminder') then 'announcements'
    when p_kind in ('celebration', 'congratulation') then 'celebrations'
    when p_kind in ('document_ack', 'document_expiring', 'document_reminder', 'asset_assigned', 'policy_published')
      then 'documents'
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment', 'task_assigned', 'task_reminder') then 'tasks'
  end
$$;

-- The caller's own card in this firm, when the pay switch is on.
create function private.iban_card(p_tenant_id uuid)
returns public.employees
language sql stable security definer set search_path = ''
as $$
  select e.* from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active') and t.payroll_data_enabled
    and private.tenant_has_feature(t.id, 'hr_payroll')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
$$;

create function private.request_iban_change(p_tenant_id uuid, p_iban text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  e public.employees := private.iban_card(p_tenant_id);
  ib text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'));
  v_replaced boolean;
begin
  if e.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not private.valid_iban(ib) then
    raise exception 'Geçerli bir TR IBAN yazın' using errcode = '22023';
  end if;
  -- A new request replaces the waiting one; nothing of the old value is kept.
  update private.iban_requests set status = 'cancelled', iban = null, decided_at = now()
  where employee_id = e.id and status = 'pending';
  v_replaced := found;
  insert into private.iban_requests (tenant_id, employee_id, iban) values (e.tenant_id, e.id, private.seal(e.tenant_id, ib));
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select distinct e.tenant_id, a.id, 'iban_requested',
    jsonb_build_object('subject_name', e.first_name || ' ' || e.last_name)
  from public.employees a
  join public.role_assignments ra on ra.user_id = a.user_id and ra.tenant_id = a.tenant_id and ra.scope_type = 'tenant'
  join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'employees.payroll.edit'
  -- Asking again while one waits tells nobody twice.
  where a.tenant_id = e.tenant_id and a.status <> 'left' and a.id <> e.id and not v_replaced;
end
$$;

-- What the person sees: the masked current IBAN and their last request.
create function private.my_iban(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  e public.employees := private.iban_card(p_tenant_id);
  v_now text;
  r private.iban_requests;
begin
  if e.id is null then
    return null;
  end if;
  select private.unseal(e.tenant_id, s.iban) into v_now from private.employee_secure s where s.employee_id = e.id;
  select * into r from private.iban_requests where employee_id = e.id and status <> 'cancelled'
  order by created_at desc limit 1;
  return jsonb_build_object('current', left(v_now, 4) || ' **** ' || right(v_now, 4),
    'request', case when r.id is null then null else jsonb_build_object('id', r.id, 'status', r.status,
      'note', r.note, 'created_at', r.created_at,
      'iban', case when r.iban is not null then right(private.unseal(e.tenant_id, r.iban), 4) end) end);
end
$$;

create function private.cancel_iban_change(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update private.iban_requests r set status = 'cancelled', iban = null, decided_at = now()
  where r.id = p_id and r.status = 'pending' and private.is_my_employee(r.employee_id);
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

-- Waiting requests the caller may decide (never their own). The new value is opened one at a time.
create function private.iban_requests(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, masked text, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.id, r.employee_id, e.first_name || ' ' || e.last_name,
    left(v.iban, 4) || ' **** ' || right(v.iban, 4), r.created_at
  from private.iban_requests r
  join public.employees e on e.id = r.employee_id
  cross join lateral (select private.unseal(r.tenant_id, r.iban) as iban) v
  where r.tenant_id = p_tenant_id and r.status = 'pending'
    and private.payroll_tenant(r.employee_id, 'employees.payroll.edit') is not null
    and not private.is_my_employee(r.employee_id)
  order by r.created_at
$$;

create function private.reveal_iban_request(p_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  r private.iban_requests;
begin
  select * into r from private.iban_requests where id = p_id and status = 'pending';
  if r.id is null or private.payroll_tenant(r.employee_id, 'employees.payroll.edit') is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.audit_payroll(r.tenant_id, 'reveal', 'employee_secure', r.employee_id, array['iban']);
  return private.unseal(r.tenant_id, r.iban);
end
$$;

create function private.decide_iban_change(p_id uuid, p_approve boolean, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r private.iban_requests;
begin
  select * into r from private.iban_requests where id = p_id and status = 'pending' for update;
  if r.id is null or private.payroll_tenant(r.employee_id, 'employees.payroll.edit') is null
      or private.is_my_employee(r.employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p_approve and coalesce(btrim(p_note), '') = '' then
    raise exception 'Ret nedenini yazın' using errcode = '22023';
  end if;
  if p_approve then
    insert into private.employee_secure as s (employee_id, tenant_id, iban, updated_by)
    values (r.employee_id, r.tenant_id, r.iban, (select auth.uid()))
    on conflict (employee_id) do update set iban = excluded.iban, updated_at = now(), updated_by = excluded.updated_by;
    perform private.audit_payroll(r.tenant_id, 'update', 'employee_secure', r.employee_id, array['iban']);
  end if;
  update private.iban_requests set status = case when p_approve then 'approved' else 'rejected' end,
    iban = null, note = nullif(btrim(p_note), ''), decided_at = now(), decided_by = (select auth.uid())
  where id = r.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  values (r.tenant_id, r.employee_id, 'iban_decided', jsonb_build_object('approved', p_approve));
end
$$;

create function public.request_iban_change(p_tenant_id uuid, p_iban text) returns void
language sql security invoker set search_path = '' as $$ select private.request_iban_change(p_tenant_id, p_iban) $$;
create function public.my_iban(p_tenant_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.my_iban(p_tenant_id) $$;
create function public.cancel_iban_change(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.cancel_iban_change(p_id) $$;
create function public.iban_requests(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, masked text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.iban_requests(p_tenant_id) $$;
create function public.reveal_iban_request(p_id uuid) returns text
language sql security invoker set search_path = '' as $$ select private.reveal_iban_request(p_id) $$;
create function public.decide_iban_change(p_id uuid, p_approve boolean, p_note text default null) returns void
language sql security invoker set search_path = '' as $$ select private.decide_iban_change(p_id, p_approve, p_note) $$;

revoke all on function private.iban_card(uuid), private.request_iban_change(uuid, text), private.my_iban(uuid),
  private.cancel_iban_change(uuid), private.iban_requests(uuid), private.reveal_iban_request(uuid),
  private.decide_iban_change(uuid, boolean, text), public.request_iban_change(uuid, text), public.my_iban(uuid),
  public.cancel_iban_change(uuid), public.iban_requests(uuid), public.reveal_iban_request(uuid),
  public.decide_iban_change(uuid, boolean, text) from public, anon, authenticated;
grant execute on function private.request_iban_change(uuid, text), private.my_iban(uuid),
  private.cancel_iban_change(uuid), private.iban_requests(uuid), private.reveal_iban_request(uuid),
  private.decide_iban_change(uuid, boolean, text), public.request_iban_change(uuid, text), public.my_iban(uuid),
  public.cancel_iban_change(uuid), public.iban_requests(uuid), public.reveal_iban_request(uuid),
  public.decide_iban_change(uuid, boolean, text) to authenticated;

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
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;
