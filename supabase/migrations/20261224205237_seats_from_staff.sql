-- A subscription covers at least the firm's staff (doc §15, decision 2026-12-24).
-- * Bought for at least the people on the payroll that day; the owner may take more for later hires.
-- * More people than paid for: the count grows by itself. Fewer: it stays until the owner lowers it, from the next renewal on.

alter table public.tenant_subscriptions add column next_seats integer check (next_seats >= 1);
comment on column public.tenant_subscriptions.next_seats is 'Card only: the smaller count that starts with the next renewal.';

create function private.staff_count(p_tenant_id uuid)
returns int
language sql stable security definer set search_path = ''
as $$ select count(*)::int from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left' $$;

-- What the owner's page and the people who add staff need: how many work there and how many are paid for.
create function private.seat_usage(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('staff', private.staff_count(t.id), 'seats', s.seats, 'interval', s.billing_interval,
    'grows', coalesce(s.provider = 'polar' and not s.cancel_at_period_end, false))
  from public.tenants t
  left join public.tenant_subscriptions s on s.tenant_id = t.id and s.status in ('active', 'trialing', 'past_due')
  where t.id = p_tenant_id and (t.owner_user_id = (select auth.uid()) or private.has_permission(t.id, 'employees.create')
    or private.has_permission(t.id, 'employees.edit'))
$$;
create function public.seat_usage(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.seat_usage(p_tenant_id) $$;

-- Only upwards. Yearly subscriptions once a day (10:00): their difference is charged at once, so hires of a day are one
-- payment and a refused card is not tried every hour. Monthly ones get it on the next invoice.
drop function public.seat_drift();
create function public.seat_drift(p_hour int default extract(hour from now() at time zone 'Europe/Istanbul')::int)
returns table (tenant_id uuid, polar_subscription_id text, seats int, billing_interval text)
language sql stable security definer set search_path = ''
as $$
  select s.tenant_id, s.polar_subscription_id, c.n, s.billing_interval
  from public.tenant_subscriptions s
  cross join lateral (select private.staff_count(s.tenant_id) as n) c
  -- Polar refuses seat changes on canceled, canceling or ended subscriptions.
  where s.provider = 'polar' and not s.cancel_at_period_end and c.n > s.seats
    and (s.billing_interval = 'month' and s.status in ('active', 'trialing', 'past_due')
      or s.billing_interval = 'year' and s.status in ('active', 'trialing') and p_hour = 10)
$$;

drop function public.apply_polar_subscription(uuid, text, text, integer, text, timestamptz, boolean, timestamptz);
create function public.apply_polar_subscription(
  p_tenant_id uuid,
  p_subscription_id text,
  p_product_id text,
  p_seats integer,
  p_status text,
  p_current_period_end timestamptz,
  p_cancel_at_period_end boolean,
  p_modified_at timestamptz,
  -- A smaller count the owner asked for: Polar applies it at the next renewal.
  p_next_seats integer default null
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
    or (old.polar_subscription_id is distinct from p_subscription_id
      and p_status in ('canceled', 'unpaid', 'incomplete_expired'))
  ) then
    return false;
  end if;

  insert into public.tenant_subscriptions as s (tenant_id, provider, polar_subscription_id, plan_id, billing_interval, seats,
    status, current_period_end, cancel_at_period_end, polar_modified_at, next_seats)
  values (p_tenant_id, 'polar', p_subscription_id, plan.id, plan.billing_interval, greatest(coalesce(p_seats, 1), 1),
    p_status, p_current_period_end, coalesce(p_cancel_at_period_end, false), p_modified_at, p_next_seats)
  on conflict (tenant_id) do update set
    provider = excluded.provider,
    polar_subscription_id = excluded.polar_subscription_id,
    locks_at = null,
    plan_id = excluded.plan_id,
    billing_interval = excluded.billing_interval,
    seats = excluded.seats,
    status = excluded.status,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end,
    polar_modified_at = excluded.polar_modified_at,
    next_seats = excluded.next_seats,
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

-- A new transfer: the same smallest count. Correcting a running one (hq_edit_transfer) is not a purchase.
create or replace function private.hq_record_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_interval text, p_from date,
  p_until date, p_amount bigint, p_paid_on date, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, 'Havale ödemesi');
  s public.tenant_subscriptions;
  v_plan public.plans;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id for update;
  if s.provider = 'polar' and s.status in ('active', 'trialing', 'past_due') then
    raise exception 'a card subscription is running' using errcode = '55000';
  end if;
  if p_from is distinct from private.transfer_from(t.id) then
    raise exception 'the period changed meanwhile' using errcode = '40001';
  end if;
  select * into v_plan from public.plans p where p.id = p_plan_id and (p.is_active or p.id = s.plan_id);
  if v_plan.id is null or p_seats is null or p_seats not between greatest(v_plan.min_seats, private.staff_count(t.id), 1) and 100000
    or p_interval is null or p_interval not in ('month', 'year')
    or p_until is null or p_until < v_today or p_until < p_from or p_until > v_today + 1830
    or p_amount is null or p_amount not between 1 and 100000000000
    or p_paid_on is null or p_paid_on not between v_today - 366 and v_today then
    raise exception 'invalid transfer' using errcode = '22023';
  end if;

  insert into private.transfer_payments (tenant_id, amount, paid_on, plan_name, seats, from_on, until_on, note, recorded_by, before)
  values (t.id, p_amount, p_paid_on, v_plan.name, p_seats, p_from, p_until, nullif(btrim(p_note), ''), (select auth.uid()),
    jsonb_build_object('status', t.status, 'subscription', case when s.tenant_id is not null then to_jsonb(s) end));

  insert into public.tenant_subscriptions as x (tenant_id, provider, plan_id, billing_interval, seats, status, current_period_end)
  values (t.id, 'transfer', v_plan.id, p_interval, p_seats, 'active', private.day_end(p_until))
  on conflict (tenant_id) do update set provider = 'transfer', polar_subscription_id = null, polar_modified_at = null,
    plan_id = excluded.plan_id, billing_interval = excluded.billing_interval, seats = excluded.seats, status = 'active',
    current_period_end = excluded.current_period_end, cancel_at_period_end = false, locks_at = null, next_seats = null, updated_at = now();

  perform private.log_billing(t, 'Havale ödemesi girildi', jsonb_build_object('type', 'transfer', 'amount', p_amount,
    'plan', v_plan.name, 'seats', p_seats, 'until', p_until));
  if t.status <> 'active' then
    update public.tenants set status = 'active' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, (select auth.uid()), t.status, 'active', 'Havale ödemesi alındı');
  end if;
end
$$;

revoke all on function private.staff_count(uuid), private.seat_usage(uuid), public.seat_usage(uuid), public.seat_drift(int),
  public.apply_polar_subscription(uuid, text, text, integer, text, timestamptz, boolean, timestamptz, integer)
  from public, anon, authenticated;
grant execute on function private.seat_usage(uuid), public.seat_usage(uuid) to authenticated;
grant execute on function public.seat_drift(int),
  public.apply_polar_subscription(uuid, text, text, integer, text, timestamptz, boolean, timestamptz, integer) to service_role;
