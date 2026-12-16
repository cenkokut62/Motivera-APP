-- Mobile sign-in through the BFF (PR 2.4a, decisions 2026-12-16): the person asks for a new temporary
-- code by phone (at most 3 an hour, BFF), and HR moves the sign-in phone of an account that already
-- has a password to the card's number.

-- A new code for the account waiting for its password behind this phone. No row: no such account
-- (the BFF answers the same either way).
create function public.resend_temp_code(p_phone text, p_code_hash text)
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
  where u.phone = ltrim(p_phone, '+') and c.user_id = u.id
    and e.id = c.employee_id and e.status <> 'left' and t.id = c.tenant_id
  returning c.user_id, u.phone::text, t.name
$$;

-- "Giriş numarasını güncelle": the account's phone becomes the card's. ok | taken | not_found.
create function public.set_login_phone(p_actor uuid, p_tenant_id uuid, p_employee_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_phone text;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not private.has_permission(p_tenant_id, 'members.invite') then
    return 'not_found';
  end if;
  select e.user_id, ltrim(p.mobile_phone, '+') into v_user, v_phone
  from public.employees e
  join public.employee_personal p on p.employee_id = e.id
  where e.id = p_employee_id and e.tenant_id = p_tenant_id and e.status <> 'left';
  if v_user is null then
    return 'not_found';
  end if;
  update auth.users set phone = v_phone, phone_confirmed_at = coalesce(phone_confirmed_at, now())
  where id = v_user and phone is distinct from v_phone;
  return 'ok';
exception when unique_violation then
  return 'taken';
end
$$;

revoke all on function public.resend_temp_code(text, text), public.set_login_phone(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.resend_temp_code(text, text), public.set_login_phone(uuid, uuid, uuid)
  to service_role;

-- The card also says whether the sign-in phone still matches the card (new last column).
drop function public.employee_account(uuid);
create function public.employee_account(p_employee_id uuid)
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
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id
  left join auth.users u on u.id = e.user_id
  left join public.employee_personal p on p.employee_id = e.id
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.view')
$$;

revoke all on function public.employee_account(uuid) from public, anon;
grant execute on function public.employee_account(uuid) to authenticated;
