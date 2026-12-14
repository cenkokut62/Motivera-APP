-- Lifecycle automation (doc §14.3, decision 2026-12-14):
-- * pg_cron runs private.run_tenant_lifecycle() every 15 minutes: an expired trial is locked; a tenant
--   locked for 30 days becomes anonymization_ready (HQ queue). Each move is kept in tenant_lifecycle_events.
-- * Reminder e-mails (trial days 7, 11, 13, 14; locked days 1, 15, 25, 29) are sent by the BFF, which a
--   Hostinger cron job calls hourly. claim_tenant_notices() hands out each reminder once.
-- * anonymization_ready behaves like locked until HQ anonymizes: the owner can still sign in to pay.

create extension if not exists pg_cron;

------------------------------------------------------------------------------
-- Owner access while anonymization_ready (same as locked)
------------------------------------------------------------------------------
create or replace function private.has_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.tenants t
    where t.id = p_tenant_id
      and (
        (t.owner_user_id = (select auth.uid())
          and (t.status in ('trial', 'active')
            or (t.status in ('locked', 'anonymization_ready') and p_key = 'panel.access')))
        or (t.status in ('trial', 'active') and exists (
          select 1
          from public.role_assignments ra
          join public.role_permissions rp on rp.role_id = ra.role_id
          where ra.tenant_id = p_tenant_id
            and ra.user_id = (select auth.uid())
            and rp.permission_key = p_key))
      )
  )
$$;

------------------------------------------------------------------------------
-- When the tenant entered locked (latest lifecycle event); null when no event recorded it.
------------------------------------------------------------------------------
create function private.locked_since(p_tenant_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(e.created_at) from public.tenant_lifecycle_events e
  where e.tenant_id = p_tenant_id and e.to_status = 'locked'
$$;

------------------------------------------------------------------------------
-- Scheduled transitions
------------------------------------------------------------------------------
create function private.run_tenant_lifecycle()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
begin
  for t in
    select id from public.tenants
    where status = 'trial' and trial_ends_at <= now()
    for update skip locked
  loop
    update public.tenants set status = 'locked' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, null, 'trial', 'locked', 'Deneme süresi doldu');
  end loop;

  for t in
    select id from public.tenants
    where status = 'locked' and private.locked_since(id) <= now() - interval '30 days'
    for update skip locked
  loop
    update public.tenants set status = 'anonymization_ready' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, null, 'locked', 'anonymization_ready', '30 gün kilitli kaldı');
  end loop;
end
$$;

revoke all on function private.run_tenant_lifecycle() from public, anon, authenticated;

select cron.schedule('tenant-lifecycle', '*/15 * * * *', 'select private.run_tenant_lifecycle()');

------------------------------------------------------------------------------
-- Reminder e-mails: one row per reminder handed to the BFF (no personal data).
------------------------------------------------------------------------------
create table private.tenant_notices (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('trial', 'locked')),
  -- trial_ends_at for trial reminders, the lock time for locked ones: a new trial or lock starts over.
  ref timestamptz not null,
  day integer not null,
  sent_at timestamptz not null default now(),
  primary key (tenant_id, kind, ref, day)
);
alter table private.tenant_notices enable row level security;
revoke all on private.tenant_notices from public, anon, authenticated;

-- Hands out due reminders once and records them. The BFF calls release_tenant_notice when sending fails.
create function public.claim_tenant_notices()
returns table (
  tenant_id uuid,
  tenant_name text,
  slug text,
  owner_email text,
  kind text,
  ref timestamptz,
  day integer,
  -- trial: when the trial ends; locked: when data goes to the anonymization queue
  deadline timestamptz
)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select t.id, t.name, t.slug, u.email::text as email, 'trial'::text as kind, t.trial_ends_at as ref,
      15 - ceil(extract(epoch from t.trial_ends_at - now()) / 86400)::int as day,
      t.trial_ends_at as deadline
    from public.tenants t join auth.users u on u.id = t.owner_user_id
    where t.status = 'trial' and t.trial_ends_at > now()
    union all
    select t.id, t.name, t.slug, u.email::text, 'locked', s.since,
      floor(extract(epoch from now() - s.since) / 86400)::int + 1,
      s.since + interval '30 days'
    from public.tenants t
    join auth.users u on u.id = t.owner_user_id
    cross join lateral (select private.locked_since(t.id) as since) s
    where t.status = 'locked' and s.since is not null
  ),
  claimed as (
    insert into private.tenant_notices (tenant_id, kind, ref, day)
    select d.id, d.kind, d.ref, d.day from due d
    where d.email is not null
      and ((d.kind = 'trial' and d.day in (7, 11, 13, 14)) or (d.kind = 'locked' and d.day in (1, 15, 25, 29)))
    on conflict do nothing
    returning tenant_notices.tenant_id, tenant_notices.kind, tenant_notices.ref, tenant_notices.day
  )
  select d.id, d.name, d.slug, d.email, d.kind, d.ref, d.day, d.deadline
  from claimed c join due d on d.id = c.tenant_id and d.kind = c.kind and d.ref = c.ref and d.day = c.day
$$;

create function public.release_tenant_notice(p_tenant_id uuid, p_kind text, p_ref timestamptz, p_day integer)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.tenant_notices
  where tenant_id = p_tenant_id and kind = p_kind and ref = p_ref and day = p_day
$$;

revoke all on function public.claim_tenant_notices() from public, anon, authenticated;
revoke all on function public.release_tenant_notice(uuid, text, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.claim_tenant_notices() to service_role;
grant execute on function public.release_tenant_notice(uuid, text, timestamptz, integer) to service_role;

------------------------------------------------------------------------------
-- A Polar subscription ending must not pull an anonymization_ready tenant back to locked (and restart
-- its 30 days). Same function as 20261214194246, plus that guard.
------------------------------------------------------------------------------
create or replace function public.apply_polar_subscription(
  p_tenant_id uuid,
  p_subscription_id text,
  p_product_id text,
  p_seats integer,
  p_status text,
  p_current_period_end timestamptz,
  p_cancel_at_period_end boolean,
  p_modified_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  old public.tenant_subscriptions;
  plan record;
  tenant_status public.tenant_status;
  target public.tenant_status;
begin
  select p.id, case when p.polar_monthly_product_id = p_product_id then 'month' else 'year' end as billing_interval
  into plan
  from public.plans p
  where p_product_id in (p.polar_monthly_product_id, p.polar_yearly_product_id);
  if not found then
    raise exception 'unknown Polar product' using errcode = 'P0002';
  end if;

  select t.status into tenant_status from public.tenants t where t.id = p_tenant_id for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;

  select * into old from public.tenant_subscriptions s where s.tenant_id = p_tenant_id;
  if found and (
    old.polar_modified_at > p_modified_at
    -- A late event of a replaced subscription must not override the current one.
    or (old.polar_subscription_id <> p_subscription_id
      and p_status in ('canceled', 'unpaid', 'incomplete_expired'))
  ) then
    return false;
  end if;

  insert into public.tenant_subscriptions as s (tenant_id, polar_subscription_id, plan_id, billing_interval, seats,
    status, current_period_end, cancel_at_period_end, polar_modified_at)
  values (p_tenant_id, p_subscription_id, plan.id, plan.billing_interval, greatest(coalesce(p_seats, 1), 1),
    p_status, p_current_period_end, coalesce(p_cancel_at_period_end, false), p_modified_at)
  on conflict (tenant_id) do update set
    polar_subscription_id = excluded.polar_subscription_id,
    plan_id = excluded.plan_id,
    billing_interval = excluded.billing_interval,
    seats = excluded.seats,
    status = excluded.status,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    polar_modified_at = excluded.polar_modified_at,
    updated_at = now();

  -- Only a change of subscription status moves the tenant, so an HQ lock survives seat or renewal updates.
  if old.status is not distinct from p_status and old.polar_subscription_id = p_subscription_id then
    return true;
  end if;
  target := case
    when p_status in ('active', 'trialing', 'past_due') then 'active'
    when p_status in ('canceled', 'unpaid', 'incomplete_expired') then 'locked'
  end;
  if target is null or target = tenant_status or tenant_status = 'anonymized'
    or (target = 'locked' and tenant_status = 'anonymization_ready') then
    return true;
  end if;

  update public.tenants set status = target where id = p_tenant_id;
  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
  values (p_tenant_id, null, tenant_status, target, 'Polar aboneliği: ' || p_status);
  return true;
end
$$;
