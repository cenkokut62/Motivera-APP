-- A person asks for their sign-in account to be deleted (doc §13, decision 2026-12-23). Seven days to change their
-- mind, then the BFF deletes it. One account can serve several firms, so no firm approves it: the people who manage
-- accounts are told. The personnel card and the requests stay with the firm (its own retention period).
create table private.account_deletions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  requested_at timestamptz not null default now(),
  delete_after timestamptz not null default now() + interval '7 days'
);
alter table private.account_deletions enable row level security;
create index account_deletions_due_idx on private.account_deletions (delete_after);

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion'));

/** One audit row per firm the person works in; no value is written. */
create function private.audit_account_deletion(p_user uuid, p_action text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  select e.tenant_id, p_user, p_action, 'account_deletions', e.id::text
  from public.employees e where e.user_id = p_user and e.status <> 'left'
$$;

create function private.request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_after timestamptz;
begin
  if v_user is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.tenants t where t.owner_user_id = v_user) then
    raise exception 'Firma sahibinin hesabı silinemez. Önce firma sahipliği devredilmeli; bunun için destek ekibine yazın.'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hq_staff s where s.user_id = v_user) then
    raise exception 'Motivera ekibinin hesabı uygulamadan silinemez.' using errcode = 'P0001';
  end if;

  insert into private.account_deletions (user_id) values (v_user)
  on conflict (user_id) do nothing returning delete_after into v_after;
  if v_after is null then
    -- Asked before: the first date stands, and nobody is told twice.
    select d.delete_after into v_after from private.account_deletions d where d.user_id = v_user;
    return v_after;
  end if;

  insert into public.notifications (tenant_id, employee_id, kind, data)
  select s.tenant_id, h.id, 'account_deletion', jsonb_build_object('subject_id', s.id,
    'subject_name', s.first_name || ' ' || s.last_name, 'delete_after', v_after)
  from public.employees s
  join public.employees h on h.tenant_id = s.tenant_id and h.user_id is not null and h.user_id <> v_user
    and h.status <> 'left' and private.user_has_permission(h.tenant_id, h.user_id, 'members.invite')
  where s.user_id = v_user and s.status <> 'left';
  perform private.audit_account_deletion(v_user, 'insert');
  return v_after;
end
$$;

/** "Vazgeç": the firms' notices go too, or they would announce a deletion that will not happen. */
create function private.cancel_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  delete from private.account_deletions where user_id = v_user;
  if not found then
    return;
  end if;
  delete from public.notifications n using public.employees s
  where s.user_id = v_user and n.tenant_id = s.tenant_id and n.kind = 'account_deletion'
    and n.data ->> 'subject_id' = s.id::text;
  perform private.audit_account_deletion(v_user, 'delete');
end
$$;

create function private.my_account_deletion()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select d.delete_after from private.account_deletions d where d.user_id = (select auth.uid())
$$;

create function public.request_account_deletion() returns timestamptz
language sql security invoker set search_path = ''
as $$ select private.request_account_deletion() $$;
create function public.cancel_account_deletion() returns void
language sql security invoker set search_path = ''
as $$ select private.cancel_account_deletion() $$;
create function public.my_account_deletion() returns timestamptz
language sql stable security invoker set search_path = ''
as $$ select private.my_account_deletion() $$;

------------------------------------------------------------------------------
-- The BFF's hourly job: files first (only the Storage API removes them), then the data, then the account.
------------------------------------------------------------------------------
/** Accounts whose time is up. Someone who became an owner or HQ staff meanwhile is left alone. */
create function public.due_account_deletions()
returns table (user_id uuid, email text, avatars text[])
language sql
stable
security definer
set search_path = ''
as $$
  select d.user_id, u.email::text,
    coalesce((select array_agg(e.avatar_path) from public.employees e
      where e.user_id = d.user_id and e.avatar_path is not null), '{}')
  from private.account_deletions d join auth.users u on u.id = d.user_id
  where d.delete_after <= now()
    and not exists (select 1 from public.tenants t where t.owner_user_id = d.user_id)
    and not exists (select 1 from public.hq_staff s where s.user_id = d.user_id)
  order by d.delete_after
  limit 50
$$;

/** What the account's own cascade does not reach. Safe to repeat; does nothing for an account that is not due. */
create function public.clear_account_data(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.account_deletions d where d.user_id = p_user_id and d.delete_after <= now()) then
    return false;
  end if;
  update public.employees set avatar_path = null where user_id = p_user_id and avatar_path is not null;
  delete from public.notifications n using public.employees e where e.user_id = p_user_id and n.employee_id = e.id;
  return true;
end
$$;

-- The card shows a pending deletion (one more column, so the function is made anew).
drop function public.employee_account(uuid);
create function public.employee_account(p_employee_id uuid)
returns table (has_account boolean, password_set boolean, code_expires_at timestamptz,
  notified_at timestamptz, notify_error text, sms_status text, login_phone_differs boolean, delete_after timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id is not null, e.user_id is not null and c.user_id is null,
    c.expires_at, c.notified_at, c.notify_error, c.sms_status,
    e.user_id is not null and u.phone is distinct from ltrim(p.mobile_phone, '+'), d.delete_after
  from public.employees e
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id and c.kind = 'first'
  left join auth.users u on u.id = e.user_id
  left join public.employee_personal p on p.employee_id = e.id
  left join private.account_deletions d on d.user_id = e.user_id
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.view')
$$;

revoke all on function public.employee_account(uuid), private.audit_account_deletion(uuid, text),
  private.request_account_deletion(), private.cancel_account_deletion(), private.my_account_deletion(),
  public.request_account_deletion(), public.cancel_account_deletion(), public.my_account_deletion(),
  public.due_account_deletions(), public.clear_account_data(uuid) from public, anon, authenticated;
grant execute on function public.employee_account(uuid),
  private.request_account_deletion(), private.cancel_account_deletion(), private.my_account_deletion(),
  public.request_account_deletion(), public.cancel_account_deletion(), public.my_account_deletion() to authenticated;
grant execute on function public.due_account_deletions(), public.clear_account_data(uuid) to service_role;
