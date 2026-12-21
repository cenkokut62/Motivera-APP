-- Push test tools (Faz 3): a person can send themself a test notification and see their devices and the state of
-- the last push, so the mobile team can test registration, delivery and sign-out without opening a real request.
-- * send_test_notification(tenant): writes a 'test' in-app notification for the caller's own card; the normal
--   path (trigger -> outbox -> BFF cron) then pushes it to their devices. One per 20 seconds.
-- * my_push_devices(): the caller's registered devices (platform, last seen); never the token itself.
-- * my_last_push(): state of the caller's latest push (pending / sent / failed, attempts, short error code).

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test'));

create function private.send_test_notification(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp uuid := (select e.id from public.employees e join public.tenants t on t.id = e.tenant_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
      and t.status in ('trial', 'active'));
begin
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.notifications n where n.employee_id = v_emp and n.kind = 'test'
    and n.created_at > now() - interval '20 seconds') then
    raise exception 'Biraz sonra tekrar deneyin' using errcode = '53400';
  end if;
  insert into public.notifications (tenant_id, employee_id, kind) values (p_tenant_id, v_emp, 'test');
end
$$;

create function private.my_push_devices()
returns table (platform text, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select t.platform, t.updated_at from private.push_tokens t
  where t.user_id = (select auth.uid()) order by t.updated_at desc
$$;

create function private.my_last_push(p_tenant_id uuid)
returns table (status text, attempts int, last_error text, created_at timestamptz, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.status, o.attempts, o.last_error, o.created_at, o.template
  from private.outbox o
  join public.employees e on e.id = private.try_uuid(o.recipient ->> 'employee_id') and e.user_id = (select auth.uid())
  where o.channel = 'push' and o.tenant_id = p_tenant_id
  order by o.created_at desc limit 1
$$;

create function public.send_test_notification(p_tenant_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.send_test_notification(p_tenant_id) $$;
create function public.my_push_devices()
returns table (platform text, updated_at timestamptz) language sql stable security invoker set search_path = ''
as $$ select * from private.my_push_devices() $$;
create function public.my_last_push(p_tenant_id uuid)
returns table (status text, attempts int, last_error text, created_at timestamptz, kind text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_last_push(p_tenant_id) $$;

revoke all on function private.send_test_notification(uuid), private.my_push_devices(), private.my_last_push(uuid),
  public.send_test_notification(uuid), public.my_push_devices(), public.my_last_push(uuid) from public, anon, authenticated;
grant execute on function private.send_test_notification(uuid), private.my_push_devices(), private.my_last_push(uuid),
  public.send_test_notification(uuid), public.my_push_devices(), public.my_last_push(uuid) to authenticated;
