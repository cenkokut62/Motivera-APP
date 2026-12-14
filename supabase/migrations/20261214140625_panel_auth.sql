-- Panel login (PR 1.3a): failed-login lockout kept by the BFF, and the panel access check.

------------------------------------------------------------------------------
-- Lockout (doc §16): 5 failures lock the address for 15 min; each later lock is 4x longer, capped at 24 h.
-- The free plan has no password-verification hook, so the BFF calls these around every sign-in.
-- Keyed by a hash so the table holds no e-mail address. Nothing here is readable from the client.
------------------------------------------------------------------------------
create table private.login_failures (
  email_hash text primary key,
  failures int not null default 0 check (failures >= 0),
  lock_level int not null default 0 check (lock_level >= 0),
  locked_until timestamptz,
  last_failure_at timestamptz not null default now()
);

-- No policies: only the security definer functions below touch it.
alter table private.login_failures enable row level security;
revoke all on private.login_failures from public, anon, authenticated;

create function private.login_email_hash(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex')
$$;

-- When the address is locked, the lock end; otherwise null.
create function public.login_locked_until(p_email text)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select f.locked_until
  from private.login_failures f
  where f.email_hash = private.login_email_hash(p_email) and f.locked_until > now()
$$;

-- Records a failed sign-in. Returns the new lock end (null when not locked) and whether to e-mail the
-- account owner: only when this failure started a lock and the address belongs to a real account.
create function public.login_failed(p_email text)
returns table (locked_until timestamptz, notify boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  h text := private.login_email_hash(p_email);
  r private.login_failures;
begin
  -- Retention (doc §17): rows untouched for 30 days go.
  delete from private.login_failures where last_failure_at < now() - interval '30 days';

  insert into private.login_failures as f (email_hash, failures, last_failure_at)
  values (h, 1, now())
  on conflict (email_hash) do update set
    -- A quiet day forgets earlier failures and lock history.
    failures = case when f.last_failure_at < now() - interval '24 hours' then 1 else f.failures + 1 end,
    lock_level = case when f.last_failure_at < now() - interval '24 hours' then 0 else f.lock_level end,
    last_failure_at = now()
  returning * into r;

  if r.failures >= 5 then
    update private.login_failures f set
      failures = 0,
      lock_level = r.lock_level + 1,
      locked_until = now() + least(interval '15 minutes' * power(4, r.lock_level), interval '24 hours')
    where f.email_hash = h
    returning * into r;
    return query select r.locked_until,
      exists (select 1 from auth.users u where lower(u.email) = lower(btrim(p_email)));
  else
    return query select null::timestamptz, false;
  end if;
end
$$;

-- A successful sign-in clears the counter and the lock history.
create function public.login_succeeded(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.login_failures where email_hash = private.login_email_hash(p_email)
$$;

revoke all on function private.login_email_hash(text), public.login_locked_until(text),
  public.login_failed(text), public.login_succeeded(text) from public, anon, authenticated;
grant execute on function public.login_locked_until(text), public.login_failed(text),
  public.login_succeeded(text) to service_role;

------------------------------------------------------------------------------
-- Panel access: the signed-in user's tenant for this slug, only with panel.access.
-- Used by the BFF after sign-in and by the panel on every load.
------------------------------------------------------------------------------
create function public.panel_access(p_slug text)
returns table (tenant_id uuid, tenant_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name
  from public.tenants t
  where t.slug = p_slug and private.has_permission(t.id, 'panel.access')
$$;

revoke all on function public.panel_access(text) from public, anon;
grant execute on function public.panel_access(text) to authenticated;

------------------------------------------------------------------------------
-- E-mail link pages live at panel.motivera.app/dogrula and /sifre-yenile when no tenant is in the link.
-- Mirrors RESERVED_TENANT_SLUGS in packages/shared (sync.test.ts).
------------------------------------------------------------------------------
alter table public.tenants drop constraint tenants_slug_not_reserved;
alter table public.tenants add constraint tenants_slug_not_reserved check (
  slug <> all (array[
-- sync:reserved-slugs:start
    'hq', 'admin', 'api', 'login', 'app', 'm', 'www', 'destek', 'giris', 'kayit', 'sifre',
    'dogrula', 'sifre-yenile', 'sifremi-unuttum'
-- sync:reserved-slugs:end
  ]::text[])
);
