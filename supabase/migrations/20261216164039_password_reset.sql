-- Mobile "Şifremi unuttum" by SMS code (PR 2.4c, decision 2026-12-16). The reset code rides on
-- private.temp_codes with kind 'reset' and uses the same sign-in, lock, ticket and set-password
-- path as the first-login code; finishing it deletes the row as before. A reset row is short-lived
-- (30 minutes) and never shows on the card as "Şifre bekleniyor". With an SMS channel in place, the
-- "no e-mail means no channel" shortcut of the bulk notice goes.

alter table private.temp_codes
  add column kind text not null default 'first' check (kind in ('first', 'reset'));

-- Code for an account that already has a password and a card that has not left. No row for a
-- number without such an account, or for one still waiting for its first password (the BFF then
-- resends the first-login code).
create function public.reset_code_by_phone(p_phone text, p_code_hash text)
returns table (user_id uuid, phone text, tenant_name text)
language sql
security definer
set search_path = ''
as $$
  with target as (
    select u.id as user_id, u.phone::text as phone, e.id as employee_id, e.tenant_id, t.name
    from auth.users u
    join public.employees e on e.user_id = u.id and e.status <> 'left'
    join public.tenants t on t.id = e.tenant_id
    where u.phone = ltrim(p_phone, '+')
    order by e.created_at
    limit 1
  ), saved as (
    insert into private.temp_codes as c (user_id, tenant_id, employee_id, code_hash, expires_at, kind)
    select user_id, tenant_id, employee_id, p_code_hash, now() + interval '30 minutes', 'reset'
    from target
    on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at,
      failures = 0, ticket_hash = null, ticket_expires_at = null, notified_at = null,
      notify_error = null, sms_order_id = null, sms_status = null
    where c.kind = 'reset'
    returning c.user_id
  )
  select t.user_id, t.phone, t.name from target t join saved s on s.user_id = t.user_id
$$;

revoke all on function public.reset_code_by_phone(text, text) from public, anon, authenticated;
grant execute on function public.reset_code_by_phone(text, text) to service_role;

-- First-login only from here on: HR codes, bulk notices, resend, phone sync and the card.
create or replace function public.issue_temp_code(p_actor uuid, p_tenant_id uuid, p_employee_id uuid,
  p_code_hash text)
returns table (user_id uuid, email text, phone text, tenant_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not private.has_permission(p_tenant_id, 'members.invite') then
    return;
  end if;
  return query
  with issued as (
  update private.temp_codes c set
    code_hash = p_code_hash, expires_at = now() + interval '7 days', failures = 0,
    notified_at = null, notify_error = null, ticket_hash = null, ticket_expires_at = null
  from public.employees e, auth.users u, public.tenants t
  where c.tenant_id = p_tenant_id and c.employee_id = p_employee_id and c.kind = 'first'
    and e.id = c.employee_id and e.status <> 'left'
    and u.id = c.user_id and t.id = c.tenant_id
  returning c.user_id, u.email::text, u.phone::text, t.name
  )
  select * from issued;
end
$$;

create or replace function public.unnotified_accounts(p_actor uuid, p_tenant_id uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not private.has_permission(p_tenant_id, 'members.invite') then
    return;
  end if;
  return query
  select c.employee_id from private.temp_codes c
  join public.employees e on e.id = c.employee_id
  where c.tenant_id = p_tenant_id and c.notified_at is null and e.status <> 'left' and c.kind = 'first'
  order by c.created_at
  limit 500;
end
$$;

create or replace function public.unnotified_account_count(p_tenant_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from private.temp_codes c
  join public.employees e on e.id = c.employee_id
  where c.tenant_id = p_tenant_id and c.notified_at is null and e.status <> 'left' and c.kind = 'first'
    and private.has_permission(p_tenant_id, 'members.invite')
$$;

create or replace function public.resend_temp_code(p_phone text, p_code_hash text)
returns table (user_id uuid, phone text, tenant_name text)
language sql
security definer
set search_path = ''
as $$
  update private.temp_codes c set
    code_hash = p_code_hash, expires_at = now() + interval '7 days', failures = 0,
    notified_at = null, notify_error = null, ticket_hash = null, ticket_expires_at = null,
    sms_order_id = null, sms_status = null
  from auth.users u, public.employees e, public.tenants t
  where u.phone = ltrim(p_phone, '+') and c.user_id = u.id and c.kind = 'first'
    and e.id = c.employee_id and e.status <> 'left' and t.id = c.tenant_id
  returning c.user_id, u.phone::text, t.name
$$;

create or replace function private.sync_pending_account_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update auth.users u set phone = ltrim(new.mobile_phone, '+')
  from public.employees e
  join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id and c.kind = 'first'
  where e.id = new.employee_id and u.id = e.user_id
    and u.phone is distinct from ltrim(new.mobile_phone, '+');
  return new;
end
$$;

create or replace function public.employee_account(p_employee_id uuid)
returns table (has_account boolean, password_set boolean, code_expires_at timestamptz,
  notified_at timestamptz, notify_error text, sms_status text, login_phone_differs boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id is not null, e.user_id is not null and c.user_id is null,
    c.expires_at, c.notified_at, c.notify_error, c.sms_status,
    e.user_id is not null and u.phone is distinct from ltrim(p.mobile_phone, '+')
  from public.employees e
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id and c.kind = 'first'
  left join auth.users u on u.id = e.user_id
  left join public.employee_personal p on p.employee_id = e.id
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.view')
$$;

-- Retention (doc §17): spent or expired reset rows go; first-login rows keep the old rule.
select cron.schedule('expired-temp-codes', '23 3 * * *',
  $$delete from private.temp_codes where kind = 'reset' and expires_at < now() - interval '1 hour';
    update private.temp_codes set
      code_hash = case when expires_at < now() then null else code_hash end,
      ticket_hash = case when ticket_expires_at < now() then null else ticket_hash end,
      ticket_expires_at = case when ticket_expires_at < now() then null else ticket_expires_at end
    where expires_at < now() or ticket_expires_at < now()$$);
