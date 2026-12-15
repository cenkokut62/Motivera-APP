-- Account at card creation (PR 2.5c, doc §6): every new card gets a sign-in account. A new account
-- is opened with a random internal password nobody sees; the person signs in once with a 6-digit
-- temporary code (e-mail now, SMS once a provider exists) and must set their own password before
-- any session is issued. An existing account is linked only when the card's e-mail and phone both
-- point to it. The BFF (service_role) calls these functions; the code's plain value never reaches
-- the database, only its HMAC (secret in the BFF).

------------------------------------------------------------------------------
-- Temporary codes. One row per account that has never set a password. The row stays after the
-- code expires or is revoked (hash cleared) so HR can send a new code; it goes when the password
-- is set, the card or the account is deleted.
------------------------------------------------------------------------------
create table private.temp_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid not null,
  -- HMAC-SHA256 of the code; null = no usable code (not sent yet, expired or revoked).
  code_hash text,
  expires_at timestamptz,
  -- Wrong codes since the last issue; 10 revokes the code.
  failures integer not null default 0,
  notified_at timestamptz,
  notify_error text check (notify_error in ('no_email', 'send_failed')),
  -- Set-password ticket after a correct code (sha256, 10 minutes).
  ticket_hash text unique,
  ticket_expires_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);

create index temp_codes_tenant_idx on private.temp_codes (tenant_id);
create index temp_codes_employee_idx on private.temp_codes (employee_id, tenant_id);

alter table private.temp_codes enable row level security;
revoke all on private.temp_codes from public, anon, authenticated;

------------------------------------------------------------------------------
-- Caller check (as the user, firm scope): may open cards and accounts in this tenant.
------------------------------------------------------------------------------
create function public.account_check(p_slug text)
returns table (tenant_id uuid, tenant_name text)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.name from public.tenants t
  where t.slug = p_slug
    and private.has_permission(t.id, 'employees.create')
    and private.has_permission(t.id, 'members.invite')
$$;

revoke all on function public.account_check(text) from public, anon;
grant execute on function public.account_check(text) to authenticated;

------------------------------------------------------------------------------
-- Which account the card's e-mail and phone point to: new | existing | conflict.
-- existing only when the card has both and both point to the same account (doc §6).
------------------------------------------------------------------------------
create function public.resolve_account(p_email text, p_phone text)
returns table (result text, user_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  by_email uuid;
  by_phone uuid;
begin
  if nullif(btrim(p_email), '') is not null then
    select u.id into by_email from auth.users u where lower(u.email) = lower(btrim(p_email));
  end if;
  -- Auth stores phones without the plus sign.
  select u.id into by_phone from auth.users u where u.phone in (p_phone, ltrim(p_phone, '+'));
  if by_email is null and by_phone is null then
    return query select 'new', null::uuid;
  elsif by_email is not null and by_email = by_phone then
    return query select 'existing', by_email;
  else
    return query select 'conflict', null::uuid;
  end if;
end
$$;

------------------------------------------------------------------------------
-- Card + account link + membership in one transaction. p_actor is the caller the BFF verified;
-- the checks run again here as that user. A new account also gets its temp_codes row (no code yet).
------------------------------------------------------------------------------
create function public.create_employee_account(
  p_actor uuid, p_tenant_id uuid, p_user_id uuid, p_new_account boolean, p_employee jsonb, p_personal jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not (private.has_permission(p_tenant_id, 'employees.create')
      and private.has_permission(p_tenant_id, 'members.invite')) then
    raise exception 'Bu işlem için yetkiniz yok.' using errcode = '42501';
  end if;

  new_id := public.create_employee(p_employee, p_personal);
  -- RLS does not apply here: the position must not move the card into another tenant.
  if (select e.tenant_id from public.employees e where e.id = new_id) <> p_tenant_id then
    raise exception 'Bu işlem için yetkiniz yok.' using errcode = '42501';
  end if;

  update public.employees set user_id = p_user_id where id = new_id;
  insert into public.tenant_members (tenant_id, user_id) values (p_tenant_id, p_user_id);
  if p_new_account then
    insert into private.temp_codes (user_id, tenant_id, employee_id) values (p_user_id, p_tenant_id, new_id);
  end if;
  return new_id;
end
$$;

------------------------------------------------------------------------------
-- A new code for an account that never set a password (card creation, "Yeni geçici kod gönder",
-- bulk notices). The old one stops working. Returns where to send it; no row when not allowed.
------------------------------------------------------------------------------
create function public.issue_temp_code(p_actor uuid, p_tenant_id uuid, p_employee_id uuid, p_code_hash text)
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
  where c.tenant_id = p_tenant_id and c.employee_id = p_employee_id
    and e.id = c.employee_id and e.status <> 'left'
    and u.id = c.user_id and t.id = c.tenant_id
  returning c.user_id, u.email::text, u.phone::text, t.name
  )
  select * from issued;
end
$$;

-- Accounts of this tenant whose notice has not gone out (import, failed e-mail).
create function public.unnotified_accounts(p_actor uuid, p_tenant_id uuid)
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
  where c.tenant_id = p_tenant_id and c.notified_at is null and e.status <> 'left'
    -- shortcut: no e-mail means no channel until an SMS provider exists; then drop this line.
    and c.notify_error is distinct from 'no_email'
  order by c.created_at
  limit 500;
end
$$;

create function public.mark_temp_code_notified(p_user_id uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.temp_codes set
    notified_at = case when p_error is null then now() end,
    notify_error = p_error
  where user_id = p_user_id
$$;

------------------------------------------------------------------------------
-- Sign-in with the code (e-mail on the web, phone on mobile): ok | invalid | revoked.
-- A correct code stores a set-password ticket; the code itself stays valid until the password is set.
------------------------------------------------------------------------------
create function public.verify_temp_code(p_email text, p_phone text, p_code_hash text, p_ticket_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  r private.temp_codes;
begin
  select u.id into uid from auth.users u
  where (p_email is not null and lower(u.email) = lower(btrim(p_email)))
     or (p_phone is not null and u.phone in (p_phone, ltrim(p_phone, '+')))
  limit 1;
  select * into r from private.temp_codes c where c.user_id = uid for update;
  if r.user_id is null or r.code_hash is null or r.expires_at < now() then
    return 'invalid';
  end if;
  if r.code_hash = p_code_hash then
    update private.temp_codes set ticket_hash = p_ticket_hash, ticket_expires_at = now() + interval '10 minutes'
    where user_id = uid;
    return 'ok';
  end if;
  update private.temp_codes set failures = failures + 1,
    code_hash = case when failures + 1 >= 10 then null else code_hash end
  where user_id = uid;
  return case when r.failures + 1 >= 10 then 'revoked' else 'invalid' end;
end
$$;

-- The account behind a live ticket (not spent: a rejected password may be retried).
create function public.temp_code_ticket_user(p_ticket_hash text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select user_id from private.temp_codes
  where ticket_hash = p_ticket_hash and ticket_expires_at > now()
$$;

-- Password set: the code, the ticket and the row go.
create function public.finish_temp_code(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.temp_codes where user_id = p_user_id
$$;

revoke all on function public.resolve_account(text, text),
  public.create_employee_account(uuid, uuid, uuid, boolean, jsonb, jsonb),
  public.issue_temp_code(uuid, uuid, uuid, text), public.unnotified_accounts(uuid, uuid),
  public.mark_temp_code_notified(uuid, text), public.verify_temp_code(text, text, text, text),
  public.temp_code_ticket_user(text), public.finish_temp_code(uuid)
  from public, anon, authenticated;
grant execute on function public.resolve_account(text, text),
  public.create_employee_account(uuid, uuid, uuid, boolean, jsonb, jsonb),
  public.issue_temp_code(uuid, uuid, uuid, text), public.unnotified_accounts(uuid, uuid),
  public.mark_temp_code_notified(uuid, text), public.verify_temp_code(text, text, text, text),
  public.temp_code_ticket_user(text), public.finish_temp_code(uuid)
  to service_role;

------------------------------------------------------------------------------
-- What the card shows about the account (employees.view): no plain or hashed values.
------------------------------------------------------------------------------
create function public.employee_account(p_employee_id uuid)
returns table (has_account boolean, password_set boolean, code_expires_at timestamptz,
  notified_at timestamptz, notify_error text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id is not null, e.user_id is not null and c.user_id is null,
    c.expires_at, c.notified_at, c.notify_error
  from public.employees e
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id
  where e.id = p_employee_id and private.has_permission(e.tenant_id, 'employees.view')
$$;

-- How many accounts in the tenant wait for their notice (members.invite); for the bulk button.
create function public.unnotified_account_count(p_tenant_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int from private.temp_codes c
  join public.employees e on e.id = c.employee_id
  where c.tenant_id = p_tenant_id and c.notified_at is null and e.status <> 'left'
    and c.notify_error is distinct from 'no_email'
    and private.has_permission(p_tenant_id, 'members.invite')
$$;

revoke all on function public.employee_account(uuid), public.unnotified_account_count(uuid) from public, anon;
grant execute on function public.employee_account(uuid), public.unnotified_account_count(uuid) to authenticated;

------------------------------------------------------------------------------
-- Retention (doc §17): expired codes and tickets lose their hashes daily; the row (no personal
-- data beyond the account id) stays until the password is set so HR can send a new code.
------------------------------------------------------------------------------
select cron.schedule('expired-temp-codes', '23 3 * * *',
  $$update private.temp_codes set
      code_hash = case when expires_at < now() then null else code_hash end,
      ticket_hash = case when ticket_expires_at < now() then null else ticket_hash end,
      ticket_expires_at = case when ticket_expires_at < now() then null else ticket_expires_at end
    where expires_at < now() or ticket_expires_at < now()$$);
