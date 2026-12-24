-- Discount coupons (doc §15, decision 2026-12-24): HQ defines a percentage once and gives it to one firm, with a reason.
-- * A coupon's terms never change; it is archived instead. It has no code, so nobody can type it at checkout.
-- * A firm has one coupon at a time. It counts for the first card payment, for the next one of a running card
--   subscription, or for the transfers HQ enters, and is spent once: subscribing again does not bring it back.
-- * Months that do not fill a year count for monthly card payments only: Polar would take them off the whole year.

create table private.coupons (
  id uuid primary key default gen_random_uuid(),
  -- The firm sees it on Polar's payment form.
  name text not null check (length(btrim(name)) between 2 and 60),
  -- Never the whole price: a free firm is activated by hand, without a payment.
  percent int not null check (percent between 1 and 99),
  duration text not null check (duration in ('once', 'months', 'forever')),
  months int check (months between 1 and 36),
  polar_discount_id text not null unique,
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint coupons_months check ((duration = 'months') = (months is not null))
);
create unique index coupons_name on private.coupons (lower(btrim(name)));
create index coupons_created_by on private.coupons (created_by);
alter table private.coupons enable row level security;

create table private.tenant_coupons (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  coupon_id uuid not null references private.coupons (id),
  reason text not null,
  given_by uuid references auth.users (id) on delete set null,
  given_at timestamptz not null default clock_timestamp(),
  -- Card only: the subscription it went to and its first payment with the discount.
  subscription_id text,
  starts_at timestamptz,
  removed_at timestamptz,
  constraint tenant_coupons_card check ((subscription_id is null) = (starts_at is null))
);
create unique index tenant_coupons_one on private.tenant_coupons (tenant_id) where removed_at is null;
create index tenant_coupons_coupon on private.tenant_coupons (coupon_id);
create index tenant_coupons_given_by on private.tenant_coupons (given_by);
alter table private.tenant_coupons enable row level security;
revoke all on private.coupons, private.tenant_coupons from anon, authenticated;

create function private.coupon_fits(p_duration text, p_months int, p_interval text)
returns boolean
language sql immutable set search_path = ''
as $$ select p_duration <> 'months' or p_interval is distinct from 'year' or p_months % 12 = 0 $$;

-- The firm's coupon while it still counts, else no row.
-- waiting: nothing paid with it; card, transfer: in use; missed: the firm pays by card without it.
create function private.tenant_coupon(p_tenant_id uuid)
returns table (coupon_id uuid, name text, percent int, duration text, months int, polar_discount_id text, reason text,
  given_by uuid, given_at timestamptz, state text, since date, until date)
language sql stable security definer set search_path = ''
as $$
  with c as (
    select x.*, k.name, k.percent, k.duration, k.months, k.polar_discount_id,
      s.polar_subscription_id as card,
      -- The payments entered after it; one taken back does not count, so the coupon is there again.
      (select min(y.from_on) from private.transfer_payments y
        where y.tenant_id = x.tenant_id and y.voided_at is null and y.created_at > x.given_at) as paid_from
    from private.tenant_coupons x
    join private.coupons k on k.id = x.coupon_id
    left join public.tenant_subscriptions s on s.tenant_id = x.tenant_id and s.provider = 'polar'
      and s.status in ('active', 'trialing', 'past_due')
    where x.tenant_id = p_tenant_id and x.removed_at is null
  ), d as (
    select c.*, case when c.subscription_id is not null then (c.starts_at at time zone 'Europe/Istanbul')::date else c.paid_from end as day
    from c
  ), e as (
    select d.*, (d.day + make_interval(months => d.months))::date as last from d
  )
  select e.coupon_id, e.name, e.percent, e.duration, e.months, e.polar_discount_id, e.reason, e.given_by, e.given_at,
    case when e.subscription_id is not null then 'card' when e.card is not null then 'missed'
      when e.paid_from is not null then 'transfer' else 'waiting' end,
    e.day, e.last
  from e
  where case
    -- It ends with the card subscription it went to.
    when e.subscription_id is not null then e.card is not distinct from e.subscription_id
      and (e.duration <> 'once' or e.starts_at > now()) and (e.last is null or e.last > (now() at time zone 'Europe/Istanbul')::date)
    when e.paid_from is not null then e.duration <> 'once' and (e.last is null or e.last > private.transfer_from(e.tenant_id))
    else true end
$$;

create function private.hq_coupons()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.plans.manage') and not private.hq_has_permission('hq.billing.manage') then
    raise exception 'hq.plans.manage or hq.billing.manage required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'percent', k.percent, 'duration', k.duration,
      'months', k.months, 'active', k.is_active, 'by', private.support_hq_name(k.created_by), 'at', k.created_at,
      'firms', (select count(distinct x.tenant_id) from private.tenant_coupons x where x.coupon_id = k.id))
      order by k.created_at desc), '[]') from private.coupons k);
end
$$;

-- The BFF calls it as that person, after Polar has the discount.
create function private.hq_create_coupon(p_name text, p_percent int, p_duration text, p_months int, p_polar_discount_id text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.hq_has_permission('hq.plans.manage') then
    raise exception 'hq.plans.manage required' using errcode = '42501';
  end if;
  insert into private.coupons (name, percent, duration, months, polar_discount_id, created_by)
  values (btrim(p_name), p_percent, p_duration, p_months, p_polar_discount_id, (select auth.uid())) returning id into v_id;
  return v_id;
end
$$;

-- Archived: given to nobody any more; firms that have it keep it.
create function private.hq_archive_coupon(p_coupon_id uuid, p_active boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.plans.manage') then
    raise exception 'hq.plans.manage required' using errcode = '42501';
  end if;
  update private.coupons set is_active = p_active where id = p_coupon_id;
  if not found then
    raise exception 'coupon not found' using errcode = 'P0002';
  end if;
end
$$;

create function private.hq_tenant_coupon(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (select jsonb_build_object('name', c.name, 'percent', c.percent, 'duration', c.duration, 'months', c.months,
    'reason', c.reason, 'by', private.support_hq_name(c.given_by), 'at', c.given_at, 'state', c.state, 'since', c.since,
    'until', c.until) from private.tenant_coupon(p_tenant_id) c);
end
$$;

-- Gives a coupon, in place of the one before, or takes it away (null). The BFF calls it as that person, after Polar did
-- it; p_subscription_id is the card subscription it changed there, null when the firm has none.
create function private.hq_set_coupon(p_tenant_id uuid, p_coupon_id uuid, p_reason text, p_subscription_id text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  s public.tenant_subscriptions;
  k private.coupons;
  v_old text;
begin
  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id and x.provider = 'polar'
    and x.status in ('active', 'trialing', 'past_due');
  if s.polar_subscription_id is distinct from p_subscription_id then
    raise exception 'the subscription changed meanwhile' using errcode = '55000';
  end if;
  select c.name into v_old from private.tenant_coupon(t.id) c;
  if p_coupon_id is null then
    if v_old is null then
      raise exception 'no coupon' using errcode = 'P0002';
    end if;
  else
    select * into k from private.coupons x where x.id = p_coupon_id and x.is_active;
    if k.id is null or not private.coupon_fits(k.duration, k.months, s.billing_interval) then
      raise exception 'invalid coupon' using errcode = '22023';
    end if;
  end if;
  update private.tenant_coupons x set removed_at = now() where x.tenant_id = t.id and x.removed_at is null;
  if p_coupon_id is null then
    perform private.log_billing(t, p_reason, jsonb_build_object('type', 'coupon_off', 'name', v_old));
    return;
  end if;
  insert into private.tenant_coupons (tenant_id, coupon_id, reason, given_by, subscription_id, starts_at)
  values (t.id, k.id, btrim(p_reason), (select auth.uid()), s.polar_subscription_id,
    case when s.polar_subscription_id is not null then coalesce(s.current_period_end, now()) end);
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'coupon', 'name', k.name, 'percent', k.percent,
    'duration', k.duration, 'months', k.months));
end
$$;

-- What the owner sees next to the price: never why HQ gave it.
create function private.my_coupon(p_tenant_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('name', c.name, 'percent', c.percent, 'duration', c.duration, 'months', c.months,
    'state', c.state, 'since', c.since, 'until', c.until)
  from public.tenants t, private.tenant_coupon(t.id) c
  where t.id = p_tenant_id and t.owner_user_id = (select auth.uid()) and c.state <> 'missed'
$$;

-- For the BFF only: the Polar discount a new checkout carries. A coupon partly used on transfers has no months left to
-- count in Polar, so only one without an end moves to the card.
create function public.checkout_coupon(p_tenant_id uuid, p_interval text)
returns text
language sql stable security definer set search_path = ''
as $$
  select c.polar_discount_id from private.tenant_coupon(p_tenant_id) c
  where (c.state = 'waiting' or c.state = 'transfer' and c.duration = 'forever')
    and private.coupon_fits(c.duration, c.months, p_interval)
$$;

-- For the BFF only: the Polar discount of a coupon that may be given to the firm, else null.
create function public.coupon_discount(p_tenant_id uuid, p_coupon_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select k.polar_discount_id from private.coupons k
  where k.id = p_coupon_id and k.is_active and private.coupon_fits(k.duration, k.months,
    (select s.billing_interval from public.tenant_subscriptions s where s.tenant_id = p_tenant_id and s.provider = 'polar'
      and s.status in ('active', 'trialing', 'past_due')))
$$;

-- For the BFF only: the firm's card subscription started with its coupon.
create function public.coupon_used(p_tenant_id uuid, p_subscription_id text, p_polar_discount_id text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  k private.coupons;
begin
  update private.tenant_coupons x set subscription_id = p_subscription_id, starts_at = now()
  from private.coupons c
  where x.tenant_id = p_tenant_id and x.removed_at is null and x.subscription_id is null
    and c.id = x.coupon_id and c.polar_discount_id = p_polar_discount_id
  returning c.* into k;
  if k.id is null then
    return false;
  end if;
  perform private.log_billing((select t from public.tenants t where t.id = p_tenant_id), 'Kart ödemesinde kullanıldı',
    jsonb_build_object('type', 'coupon_used', 'name', k.name, 'percent', k.percent));
  return true;
end
$$;

create function public.hq_coupons()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_coupons() $$;
create function public.hq_create_coupon(p_name text, p_percent int, p_duration text, p_months int, p_polar_discount_id text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.hq_create_coupon(p_name, p_percent, p_duration, p_months, p_polar_discount_id) $$;
create function public.hq_archive_coupon(p_coupon_id uuid, p_active boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_archive_coupon(p_coupon_id, p_active) $$;
create function public.hq_tenant_coupon(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_coupon(p_tenant_id) $$;
create function public.hq_set_coupon(p_tenant_id uuid, p_coupon_id uuid, p_reason text, p_subscription_id text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_set_coupon(p_tenant_id, p_coupon_id, p_reason, p_subscription_id) $$;
create function public.my_coupon(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.my_coupon(p_tenant_id) $$;

revoke all on function private.coupon_fits(text, int, text), private.tenant_coupon(uuid), private.hq_coupons(),
  private.hq_create_coupon(text, int, text, int, text), private.hq_archive_coupon(uuid, boolean),
  private.hq_tenant_coupon(uuid), private.hq_set_coupon(uuid, uuid, text, text), private.my_coupon(uuid),
  public.checkout_coupon(uuid, text), public.coupon_discount(uuid, uuid), public.coupon_used(uuid, text, text),
  public.hq_coupons(), public.hq_create_coupon(text, int, text, int, text), public.hq_archive_coupon(uuid, boolean),
  public.hq_tenant_coupon(uuid), public.hq_set_coupon(uuid, uuid, text, text), public.my_coupon(uuid)
  from public, anon, authenticated;
grant execute on function public.checkout_coupon(uuid, text), public.coupon_discount(uuid, uuid),
  public.coupon_used(uuid, text, text) to service_role;
grant execute on function private.hq_coupons(), private.hq_create_coupon(text, int, text, int, text),
  private.hq_archive_coupon(uuid, boolean), private.hq_tenant_coupon(uuid), private.hq_set_coupon(uuid, uuid, text, text),
  private.my_coupon(uuid), public.hq_coupons(), public.hq_create_coupon(text, int, text, int, text),
  public.hq_archive_coupon(uuid, boolean), public.hq_tenant_coupon(uuid), public.hq_set_coupon(uuid, uuid, text, text),
  public.my_coupon(uuid) to authenticated;
