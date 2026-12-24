-- Firm billing in HQ (doc §15, §18, decisions 2026-12-24):
-- * A firm that pays by bank transfer gets a package, a headcount and an end date in the same row a Polar
--   subscription uses, so modules, limits, income and health need no second rule. HQ enters each payment.
-- * After the end the firm works seven more days ("past_due"), then it locks. An end HQ entered as final locks at once.
-- * One wrong entry is taken back: the latest payment is voided and the subscription returns to what it was before.
-- * HQ may open a module outside the package for one firm, with a reason and an optional end.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.billing.manage', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.billing.manage' from public.hq_roles r where r.name = 'Yönetici';

alter table public.tenant_subscriptions
  add column provider text not null default 'polar' check (provider in ('polar', 'transfer')),
  -- Transfer only: the day the account locks when nothing is paid.
  add column locks_at timestamptz,
  alter column polar_subscription_id drop not null,
  alter column polar_modified_at drop not null,
  add constraint tenant_subscriptions_polar check (provider = 'transfer'
    or (polar_subscription_id is not null and polar_modified_at is not null));

alter table public.tenant_lifecycle_events drop constraint tenant_lifecycle_events_event_check;
alter table public.tenant_lifecycle_events
  add constraint tenant_lifecycle_events_event_check check (event in ('status', 'owner', 'billing')),
  -- billing: what was done and to what, for the timeline.
  add column data jsonb;

alter table private.tenant_notices drop constraint tenant_notices_kind_check;
alter table private.tenant_notices
  add constraint tenant_notices_kind_check check (kind in ('trial', 'locked', 'transfer', 'transfer_due'));

create table private.transfer_payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- Kuruş.
  amount bigint not null check (amount > 0),
  paid_on date not null,
  -- The package as it was called then.
  plan_name text not null,
  seats int not null,
  from_on date not null,
  until_on date not null check (until_on >= from_on),
  note text check (length(note) <= 200),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  -- {status, subscription}: what the firm had before, so that the latest payment can be taken back.
  before jsonb,
  voided_at timestamptz,
  voided_by uuid references auth.users (id) on delete set null,
  void_reason text
);
create index transfer_payments_tenant on private.transfer_payments (tenant_id, created_at desc);
create index transfer_payments_recorded_by on private.transfer_payments (recorded_by);
create index transfer_payments_voided_by on private.transfer_payments (voided_by);
alter table private.transfer_payments enable row level security;

create table private.tenant_extra_features (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  feature text not null check (feature = any (private.all_features())),
  reason text not null check (length(btrim(reason)) between 3 and 300),
  -- null: until HQ closes it.
  ends_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, feature)
);
create index tenant_extra_features_created_by on private.tenant_extra_features (created_by);
alter table private.tenant_extra_features enable row level security;
-- Open panels reload their menu.
create trigger notify_access_change after insert or update or delete on private.tenant_extra_features
  for each row execute function private.notify_access_change();

-- The last second of a day in Türkiye.
create function private.day_end(p_day date)
returns timestamptz
language sql stable set search_path = ''
as $$ select (p_day + 1)::timestamp at time zone 'Europe/Istanbul' - interval '1 second' $$;

-- The firm, locked for a billing change; refuses who may not do it.
create function private.billing_tenant(p_tenant_id uuid, p_reason text)
returns public.tenants
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants;
begin
  if not private.hq_has_permission('hq.billing.manage') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.billing.manage and hq.tenants.view required' using errcode = '42501';
  end if;
  if length(btrim(p_reason)) not between 3 and 300 then
    raise exception 'reason needed' using errcode = '22023';
  end if;
  select * into t from public.tenants x where x.id = p_tenant_id for update;
  if not found or t.status = 'anonymized' then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  return t;
end
$$;

create function private.log_billing(t public.tenants, p_reason text, p_data jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, event, reason, data)
  values (t.id, (select auth.uid()), t.status, t.status, 'billing', btrim(p_reason), p_data)
$$;

-- The first day a new transfer pays for: the day after the paid period while the firm runs on a transfer, else today.
create function private.transfer_from(p_tenant_id uuid)
returns date
language sql stable security definer set search_path = ''
as $$
  select coalesce((select (s.current_period_end at time zone 'Europe/Istanbul')::date + 1
      from public.tenant_subscriptions s
      where s.tenant_id = p_tenant_id and s.provider = 'transfer' and s.status in ('active', 'past_due')),
    (now() at time zone 'Europe/Istanbul')::date)
$$;

create function private.hq_tenant_billing(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'subscription', (select jsonb_build_object('provider', s.provider, 'plan_id', s.plan_id, 'plan', p.name,
        'interval', s.billing_interval, 'seats', s.seats, 'status', s.status, 'ends_at', s.current_period_end,
        'canceling', s.cancel_at_period_end, 'locks_at', s.locks_at)
      from public.tenant_subscriptions s left join public.plans p on p.id = s.plan_id where s.tenant_id = p_tenant_id),
    'employees', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'),
    'next_from', private.transfer_from(p_tenant_id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'amount', y.amount, 'paid_on', y.paid_on,
        'plan', y.plan_name, 'seats', y.seats, 'from_on', y.from_on, 'until_on', y.until_on, 'note', y.note,
        'by', private.support_hq_name(y.recorded_by), 'at', y.created_at, 'voided_at', y.voided_at,
        'voided_by', private.support_hq_name(y.voided_by), 'void_reason', y.void_reason) order by y.created_at desc), '[]')
      from private.transfer_payments y where y.tenant_id = p_tenant_id),
    'extras', (select coalesce(jsonb_agg(jsonb_build_object('feature', x.feature, 'reason', x.reason, 'ends_at', x.ends_at,
        'by', private.support_hq_name(x.created_by), 'at', x.created_at) order by x.created_at), '[]')
      from private.tenant_extra_features x where x.tenant_id = p_tenant_id and (x.ends_at is null or x.ends_at > now())),
    -- What the firm uses, so that HQ sees what a package would close.
    'open', (select coalesce(jsonb_agg(f.key), '[]') from unnest(private.all_features()) f (key)
      where private.tenant_has_feature(p_tenant_id, f.key)),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'monthly_price', p.monthly_price,
        'yearly_price', p.yearly_price, 'min_seats', p.min_seats, 'features', p.features, 'active', p.is_active)
        order by p.sort_order, p.monthly_price), '[]')
      from public.plans p));
end
$$;

-- A transfer that arrived: extends the paid period, or starts one. p_from is the first day HQ saw on the screen.
create function private.hq_record_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_interval text, p_from date,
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
  if v_plan.id is null or p_seats is null or p_seats not between greatest(v_plan.min_seats, 1) and 100000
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
    current_period_end = excluded.current_period_end, cancel_at_period_end = false, locks_at = null, updated_at = now();

  perform private.log_billing(t, 'Havale ödemesi girildi', jsonb_build_object('type', 'transfer', 'amount', p_amount,
    'plan', v_plan.name, 'seats', p_seats, 'until', p_until));
  if t.status <> 'active' then
    update public.tenants set status = 'active' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, (select auth.uid()), t.status, 'active', 'Havale ödemesi alındı');
  end if;
end
$$;

-- Package, headcount or end without a payment.
create function private.hq_edit_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_until date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  s public.tenant_subscriptions;
  v_plan public.plans;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id for update;
  if s.provider is distinct from 'transfer' or s.status not in ('active', 'past_due') then
    raise exception 'no running transfer' using errcode = '55000';
  end if;
  select * into v_plan from public.plans p where p.id = p_plan_id and (p.is_active or p.id = s.plan_id);
  if v_plan.id is null or p_seats is null or p_seats not between greatest(v_plan.min_seats, 1) and 100000
    or p_until is null or p_until not between v_today and v_today + 1830 then
    raise exception 'invalid transfer' using errcode = '22023';
  end if;
  update public.tenant_subscriptions x set plan_id = v_plan.id, seats = p_seats, status = 'active',
    current_period_end = private.day_end(p_until), locks_at = null, updated_at = now()
  where x.tenant_id = t.id;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'edit', 'plan', v_plan.name, 'seats', p_seats,
    'until', p_until));
end
$$;

-- true: the firm stops at the end of the paid period, without extra days; false: it goes on.
create function private.hq_end_transfer(p_tenant_id uuid, p_end boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  v_end timestamptz;
begin
  update public.tenant_subscriptions s set cancel_at_period_end = p_end, updated_at = now()
  where s.tenant_id = t.id and s.provider = 'transfer' and s.status = 'active' and s.current_period_end > now()
    and s.cancel_at_period_end is distinct from p_end
  returning s.current_period_end into v_end;
  if v_end is null then
    raise exception 'no running transfer' using errcode = '55000';
  end if;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', case when p_end then 'end' else 'resume' end,
    'until', (v_end at time zone 'Europe/Istanbul')::date));
end
$$;

create function private.hq_void_transfer(p_payment_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants;
  y private.transfer_payments;
  o public.tenant_subscriptions;
  v_back public.tenant_status;
begin
  t := private.billing_tenant((select x.tenant_id from private.transfer_payments x where x.id = p_payment_id), p_reason);
  select * into y from private.transfer_payments x where x.tenant_id = t.id and x.voided_at is null
    order by x.created_at desc limit 1 for update;
  if y.id is distinct from p_payment_id then
    raise exception 'only the latest payment' using errcode = '55000';
  end if;
  update private.transfer_payments set voided_at = now(), voided_by = (select auth.uid()), void_reason = btrim(p_reason)
  where id = y.id;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'void', 'amount', y.amount));

  -- The firm pays by card meanwhile: only the entry goes.
  if not exists (select 1 from public.tenant_subscriptions s where s.tenant_id = t.id and s.provider = 'transfer') then
    return;
  end if;
  o := jsonb_populate_record(null::public.tenant_subscriptions, nullif(y.before -> 'subscription', 'null'));
  if o.tenant_id is null then
    delete from public.tenant_subscriptions where tenant_id = t.id;
  else
    update public.tenant_subscriptions s set provider = o.provider, polar_subscription_id = o.polar_subscription_id,
      polar_modified_at = o.polar_modified_at, plan_id = (select p.id from public.plans p where p.id = o.plan_id),
      billing_interval = o.billing_interval, seats = o.seats, status = o.status, current_period_end = o.current_period_end,
      cancel_at_period_end = o.cancel_at_period_end, updated_at = now(),
      -- Never locks within hours of the correction.
      locks_at = case when o.status = 'past_due' then greatest(o.locks_at, now() + interval '7 days') end
    where s.tenant_id = t.id;
  end if;
  v_back := (y.before ->> 'status')::public.tenant_status;
  if t.status = 'active' and v_back <> 'active' then
    update public.tenants set status = v_back where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, (select auth.uid()), t.status, v_back, 'Havale kaydı geri alındı');
  end if;
end
$$;

-- Leave, advance and expense run on the approval flows (see plans_features_needs): an extra one never outlasts them.
create function private.check_extra_needs(p_tenant_id uuid, p_features text[])
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if exists (select 1 from private.tenant_extra_features x
    where x.tenant_id = p_tenant_id and x.feature = any (p_features) and x.feature in ('leave', 'advance', 'expense')
      and (x.ends_at is null or x.ends_at > now())
      and not exists (select 1 from private.tenant_extra_features f where f.tenant_id = x.tenant_id and f.feature = 'flows'
        and coalesce(f.ends_at, 'infinity') >= coalesce(x.ends_at, 'infinity'))
      and exists (select 1 from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
        where s.tenant_id = x.tenant_id and s.status in ('active', 'trialing', 'past_due') and not 'flows' = any (p.features))) then
    raise exception 'needs flows' using errcode = '23514';
  end if;
end
$$;

create function private.hq_open_features(p_tenant_id uuid, p_features text[], p_until date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  if coalesce(cardinality(p_features), 0) = 0 or not p_features <@ private.all_features()
    or p_until not between v_today and v_today + 1830 then
    raise exception 'invalid features' using errcode = '22023';
  end if;
  insert into private.tenant_extra_features as x (tenant_id, feature, reason, ends_at, created_by)
  select t.id, f, btrim(p_reason), private.day_end(p_until), (select auth.uid()) from (select distinct unnest(p_features)) u (f)
  on conflict (tenant_id, feature) do update set reason = excluded.reason, ends_at = excluded.ends_at,
    created_by = excluded.created_by, created_at = excluded.created_at;
  perform private.check_extra_needs(t.id, p_features);
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'open', 'features', p_features, 'until', p_until));
end
$$;

create function private.hq_close_features(p_tenant_id uuid, p_features text[], p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  v_closed text[];
begin
  with gone as (
    delete from private.tenant_extra_features x where x.tenant_id = t.id and x.feature = any (p_features) returning x.feature)
  select array_agg(g.feature) into v_closed from gone g;
  if v_closed is null then
    raise exception 'not open' using errcode = 'P0002';
  end if;
  if 'flows' = any (v_closed) then
    perform private.check_extra_needs(t.id, array['leave', 'advance', 'expense']);
  end if;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'close', 'features', v_closed));
end
$$;

create function public.hq_tenant_billing(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_billing(p_tenant_id) $$;
create function public.hq_record_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_interval text, p_from date,
  p_until date, p_amount bigint, p_paid_on date, p_note text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_record_transfer(p_tenant_id, p_plan_id, p_seats, p_interval, p_from, p_until, p_amount, p_paid_on, p_note) $$;
create function public.hq_edit_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_until date, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_edit_transfer(p_tenant_id, p_plan_id, p_seats, p_until, p_reason) $$;
create function public.hq_end_transfer(p_tenant_id uuid, p_end boolean, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_end_transfer(p_tenant_id, p_end, p_reason) $$;
create function public.hq_void_transfer(p_payment_id uuid, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_void_transfer(p_payment_id, p_reason) $$;
create function public.hq_open_features(p_tenant_id uuid, p_features text[], p_until date, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_open_features(p_tenant_id, p_features, p_until, p_reason) $$;
create function public.hq_close_features(p_tenant_id uuid, p_features text[], p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_close_features(p_tenant_id, p_features, p_reason) $$;

revoke all on function private.day_end(date), private.billing_tenant(uuid, text), private.log_billing(public.tenants, text, jsonb),
  private.transfer_from(uuid), private.check_extra_needs(uuid, text[]), private.hq_tenant_billing(uuid),
  private.hq_record_transfer(uuid, uuid, int, text, date, date, bigint, date, text),
  private.hq_edit_transfer(uuid, uuid, int, date, text), private.hq_end_transfer(uuid, boolean, text),
  private.hq_void_transfer(uuid, text), private.hq_open_features(uuid, text[], date, text), private.hq_close_features(uuid, text[], text),
  public.hq_tenant_billing(uuid), public.hq_record_transfer(uuid, uuid, int, text, date, date, bigint, date, text),
  public.hq_edit_transfer(uuid, uuid, int, date, text), public.hq_end_transfer(uuid, boolean, text),
  public.hq_void_transfer(uuid, text), public.hq_open_features(uuid, text[], date, text), public.hq_close_features(uuid, text[], text)
  from public, anon, authenticated;
grant execute on function private.hq_tenant_billing(uuid),
  private.hq_record_transfer(uuid, uuid, int, text, date, date, bigint, date, text),
  private.hq_edit_transfer(uuid, uuid, int, date, text), private.hq_end_transfer(uuid, boolean, text),
  private.hq_void_transfer(uuid, text), private.hq_open_features(uuid, text[], date, text), private.hq_close_features(uuid, text[], text),
  public.hq_tenant_billing(uuid), public.hq_record_transfer(uuid, uuid, int, text, date, date, bigint, date, text),
  public.hq_edit_transfer(uuid, uuid, int, date, text), public.hq_end_transfer(uuid, boolean, text),
  public.hq_void_transfer(uuid, text), public.hq_open_features(uuid, text[], date, text), public.hq_close_features(uuid, text[], text)
  to authenticated;

-- Unchanged but for a transfer that a card payment replaces; a late end of an older Polar subscription never ends it.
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
    or (old.polar_subscription_id is distinct from p_subscription_id
      and p_status in ('canceled', 'unpaid', 'incomplete_expired'))
  ) then
    return false;
  end if;

  insert into public.tenant_subscriptions as s (tenant_id, provider, polar_subscription_id, plan_id, billing_interval, seats,
    status, current_period_end, cancel_at_period_end, polar_modified_at)
  values (p_tenant_id, 'polar', p_subscription_id, plan.id, plan.billing_interval, greatest(coalesce(p_seats, 1), 1),
    p_status, p_current_period_end, coalesce(p_cancel_at_period_end, false), p_modified_at)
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

-- Unchanged but for subscriptions paid by transfer.
create or replace function private.run_tenant_lifecycle()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_status text;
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

  -- Paid by transfer: the period ends, seven days to pay, then the lock. One that HQ ended gets no extra days.
  for t in
    select x.id, x.status, s.status as paid, s.cancel_at_period_end
    from public.tenant_subscriptions s join public.tenants x on x.id = s.tenant_id
    where s.provider = 'transfer' and x.status <> 'anonymized'
      and (s.status = 'active' and s.current_period_end <= now() or s.status = 'past_due' and s.locks_at <= now())
    for update skip locked
  loop
    v_status := case when t.paid = 'past_due' then 'unpaid' when t.cancel_at_period_end then 'canceled' else 'past_due' end;
    update public.tenant_subscriptions s set status = v_status, updated_at = now(),
      -- Seven whole days, also when this job ran late.
      locks_at = case when v_status = 'past_due' then greatest(s.current_period_end, now() - interval '1 day') + interval '7 days' end
    where s.tenant_id = t.id;
    if v_status <> 'past_due' and t.status = 'active' then
      update public.tenants set status = 'locked' where id = t.id;
      insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
      values (t.id, null, 'active', 'locked',
        case v_status when 'unpaid' then 'Havale ödemesi gelmedi' else 'Havale aboneliği sona erdi' end);
    end if;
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

-- Unchanged but for transfers: 14, 7 and 1 day before the end, and once when the extra days start.
create or replace function public.claim_tenant_notices()
returns table (
  tenant_id uuid,
  tenant_name text,
  slug text,
  owner_email text,
  kind text,
  ref timestamptz,
  day integer,
  -- trial: when the trial ends; locked: when data goes to the anonymization queue;
  -- transfer: when the paid period ends; transfer_due: when the account locks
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
    union all
    select t.id, t.name, t.slug, u.email::text, case s.status when 'active' then 'transfer' else 'transfer_due' end,
      s.current_period_end,
      case s.status when 'active' then ceil(extract(epoch from s.current_period_end - now()) / 86400)::int else 0 end,
      case s.status when 'active' then s.current_period_end else s.locks_at end
    from public.tenant_subscriptions s
    join public.tenants t on t.id = s.tenant_id
    join auth.users u on u.id = t.owner_user_id
    where s.provider = 'transfer' and t.status = 'active' and not s.cancel_at_period_end
      and (s.status = 'active' and s.current_period_end > now() or s.status = 'past_due' and s.locks_at > now())
  ),
  claimed as (
    insert into private.tenant_notices (tenant_id, kind, ref, day)
    select d.id, d.kind, d.ref, d.day from due d
    where d.email is not null
      and ((d.kind = 'trial' and d.day in (7, 11, 13, 14)) or (d.kind = 'locked' and d.day in (1, 15, 25, 29))
        or (d.kind = 'transfer' and d.day in (14, 7, 1)) or d.kind = 'transfer_due')
    on conflict do nothing
    returning tenant_notices.tenant_id, tenant_notices.kind, tenant_notices.ref, tenant_notices.day
  )
  select d.id, d.name, d.slug, d.email, d.kind, d.ref, d.day, d.deadline
  from claimed c join due d on d.id = c.tenant_id and d.kind = c.kind and d.ref = c.ref and d.day = c.day
$$;

-- Only Polar bills by headcount.
create or replace function public.seat_drift()
returns table (tenant_id uuid, polar_subscription_id text, seats int)
language sql
stable
security definer
set search_path = ''
as $$
  select s.tenant_id, s.polar_subscription_id,
    greatest(count(e.id)::int, coalesce(p.min_seats, 1), 1) as seats
  from public.tenant_subscriptions s
  left join public.plans p on p.id = s.plan_id
  left join public.employees e on e.tenant_id = s.tenant_id and e.status <> 'left'
  -- Polar refuses seat changes on canceled, canceling or ended subscriptions.
  where s.provider = 'polar' and s.status in ('active', 'trialing', 'past_due') and not s.cancel_at_period_end
  group by s.tenant_id, s.polar_subscription_id, s.seats, p.min_seats
  having greatest(count(e.id)::int, coalesce(p.min_seats, 1), 1) <> s.seats
$$;

-- Unchanged but for what HQ opened for the firm.
create or replace function private.tenant_has_feature(p_tenant_id uuid, p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_feature is null or exists (
    select 1 from private.tenant_extra_features x
    where x.tenant_id = p_tenant_id and x.feature = p_feature and (x.ends_at is null or x.ends_at > now())
      -- A later package without the flows leaves these nothing to run on.
      and (p_feature not in ('leave', 'advance', 'expense') or private.tenant_has_feature(p_tenant_id, 'flows'))
  ) or not exists (
    select 1
    from public.tenant_subscriptions s
    join public.plans p on p.id = s.plan_id
    where s.tenant_id = p_tenant_id
      and s.status in ('active', 'trialing', 'past_due')
      and not p_feature = any (p.features))
$$;

-- Unchanged but for the transfer payments.
create or replace function private.hq_anonymize_tenant(p_tenant_id uuid, p_confirm_name text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  tbl text;
  left_over boolean;
  users uuid[];
  -- These reference each other without a cascade, so they go first and in this order.
  first_tables constant text[] := array['public.flow_runs', 'public.employees', 'public.flows', 'public.policies',
    'public.positions', 'public.teams', 'public.departments', 'public.locations', 'public.organizations'];
  kept_tables constant text[] := array['public.tenant_lifecycle_events', 'public.tenant_subscriptions',
    'public.audit_log', 'private.transfer_payments'];
  all_tables text[];
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  select * into t from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  if t.status <> 'anonymization_ready' then
    raise exception 'tenant is not ready for anonymization' using errcode = '22023';
  end if;
  if btrim(p_confirm_name) is distinct from btrim(t.name) then
    raise exception 'confirmation does not match' using errcode = '22023';
  end if;
  if exists (select 1 from public.tenant_subscriptions s
    where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')) then
    raise exception 'subscription is still running' using errcode = '55000';
  end if;

  select array_agg(distinct u.id) into users from (
    select t.owner_user_id as id
    union all select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id
    union all select e.user_id from public.employees e where e.tenant_id = p_tenant_id
    union all select c.user_id from private.temp_codes c where c.tenant_id = p_tenant_id
  ) u where u.id is not null;

  -- Also fires shred_anonymized_tenant: encrypted rows and the tenant key go here.
  update public.tenants
  set status = 'anonymized', name = 'Anonimleştirilmiş firma', owner_user_id = null,
      slug = 'anonim-' || replace(p_tenant_id::text, '-', '')
  where id = p_tenant_id;

  -- Every table with a tenant_id that is not on the keep list: a new table is covered without a change here.
  select array_agg(q.name order by q.name) into all_tables from (
    select n.nspname || '.' || c.relname as name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
  ) q where q.name <> all (kept_tables);

  foreach tbl in array first_tables || all_tables loop
    execute format('delete from %s where tenant_id = $1', tbl::regclass) using p_tenant_id;
  end loop;
  -- A delete trigger may have written to a table that was already emptied.
  foreach tbl in array all_tables loop
    execute format('select exists (select 1 from %s where tenant_id = $1)', tbl::regclass)
      into left_over using p_tenant_id;
    if left_over then
      raise exception 'rows left in %', tbl;
    end if;
  end loop;

  -- Accounts with no other firm and no HQ access.
  delete from auth.users u
  where u.id = any (users)
    and not exists (select 1 from public.tenants o where o.owner_user_id = u.id)
    and not exists (select 1 from public.tenant_members m where m.user_id = u.id)
    and not exists (select 1 from public.employees e where e.user_id = u.id)
    and not exists (select 1 from private.temp_codes c where c.user_id = u.id)
    and not exists (select 1 from public.hq_staff h where h.user_id = u.id);

  -- Paid amounts and dates stay with the subscription; free text and the copy of the old row go.
  update private.transfer_payments set note = null, void_reason = null, before = null where tenant_id = p_tenant_id;
  update public.tenant_lifecycle_events set reason = 'Anonimleştirildi' where tenant_id = p_tenant_id and event = 'billing';

  -- Last: the changes above were audited with their old contents.
  update public.audit_log set old_data = null, new_data = null
  where tenant_id = p_tenant_id and (old_data is not null or new_data is not null);

  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
  values (p_tenant_id, (select auth.uid()), t.status, 'anonymized', btrim(p_reason));
end
$$;

-- Unchanged but for transfers that end or are due.
create or replace function private.hq_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb := '{}';
begin
  if not private.is_hq() then
    raise exception 'hq only' using errcode = '42501';
  end if;

  if private.hq_has_permission('hq.tenants.view') then
    v := v || jsonb_build_object(
      'firms', (
        select jsonb_build_object(
          'trial', count(*) filter (where t.status = 'trial'),
          'active', count(*) filter (where t.status = 'active'),
          'locked', count(*) filter (where t.status in ('locked', 'anonymization_ready')),
          'new', count(*) filter (where t.created_at > now() - interval '30 days'))
        from public.tenants t where t.status <> 'anonymized'),
      -- At today's package prices; a firm that joined earlier may still pay the old one.
      'income', (
        select jsonb_build_object(
          'monthly', coalesce(round(sum(s.seats * case s.billing_interval
            when 'year' then p.yearly_price / 12.0 else p.monthly_price end)), 0),
          'subscriptions', count(*),
          'seats', coalesce(sum(s.seats), 0))
        from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
        where s.status in ('active', 'past_due')),
      'attention', (
        select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'at', x.at)
          order by x.rank, x.at), '[]')
        from (
          select * from (
            select t.id, t.name, case s.provider when 'transfer' then 'transfer_due' else 'past_due' end kind,
              coalesce(s.locks_at, s.current_period_end) at, 1 rank
            from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
            where s.status = 'past_due' and t.status <> 'anonymized'
            union all
            select t.id, t.name, 'anonymization_ready', null, 2
            from public.tenants t where t.status = 'anonymization_ready'
            union all
            select t.id, t.name, 'trial_ending', t.trial_ends_at, 3
            from public.tenants t where t.status = 'trial' and t.trial_ends_at < now() + interval '7 days'
            union all
            select t.id, t.name, 'canceling', s.current_period_end, 4
            from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
            where s.status = 'active' and s.cancel_at_period_end and t.status <> 'anonymized'
            union all
            select t.id, t.name, 'transfer_ending', s.current_period_end, 4
            from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
            where s.provider = 'transfer' and s.status = 'active' and not s.cancel_at_period_end
              and s.current_period_end < now() + interval '14 days' and t.status = 'active'
            union all
            select t.id, t.name, 'locked', null, 5 from public.tenants t where t.status = 'locked'
          ) a order by a.rank, a.at limit 20
        ) x),
      'recent', (
        select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'status', r.status,
          'created_at', r.created_at, 'setup_done', r.done, 'setup_total', r.total) order by r.created_at desc), '[]')
        from (
          select t.*, st.done, st.total
          from (select x.id, x.name, x.status, x.created_at from public.tenants x where x.status <> 'anonymized'
            order by x.created_at desc limit 5) t
          cross join lateral (select count(*) filter (where s.done) done, count(*) total
            from private.setup_state(t.id) s) st
        ) r),
      'system', jsonb_build_object(
        'failed_messages', (select count(*) from private.outbox o
          where o.status = 'failed' and o.created_at > now() - interval '7 days'),
        -- As the senders pick them (webhook has none yet): a locked firm's messages wait on purpose, except support e-mails.
        'late_messages', (select count(*) from private.outbox o join public.tenants t on t.id = o.tenant_id
          where o.status = 'pending' and o.channel <> 'webhook' and o.next_attempt_at < now() - interval '15 minutes'
            and (t.status in ('trial', 'active')
              or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))),
        'late_steps', (select count(*) from private.flow_jobs j join public.tenants t on t.id = j.tenant_id
          where j.done_at is null and j.due_at < now() - interval '15 minutes'
            and t.status in ('trial', 'active')),
        'failed_flows', (select count(*) from public.flow_runs f
          where f.status = 'failed' and f.ended_at > now() - interval '7 days')));
  end if;

  if private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage') then
    v := v || jsonb_build_object('support', (
      select jsonb_build_object(
        'open', count(*) filter (where s.status in ('open', 'waiting')),
        'waiting', count(*) filter (where s.waiting_since is not null),
        'mine', count(*) filter (where s.waiting_since is not null and s.assignee_id = (select auth.uid())),
        'unassigned', count(*) filter (where s.status in ('open', 'waiting') and s.assignee_id is null),
        'oldest', min(s.waiting_since))
      from private.support_tickets s where s.status in ('open', 'waiting')));
  end if;
  return v;
end
$$;

-- Unchanged but for the details of a subscription change.
create or replace function private.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_support boolean := private.support_hq(false);
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'by', x.by, 'text', x.text,
      'from', x.f, 'to', x.t, 'until', x.until, 'ref', x.ref, 'data', x.data) order by x.at desc), '[]')
    from (
      select * from (
        select 'created' as kind, t.created_at as at, null::text as by, null::text as text,
          null::text as f, null::text as t, null::timestamptz as until, null::uuid as ref, null::jsonb as data
          from public.tenants t where t.id = p_tenant_id
        union all
        select e.event, e.created_at, private.support_hq_name(e.actor_user_id), e.reason,
          e.from_status::text, e.to_status::text, e.trial_ends_at, null, e.data
          from public.tenant_lifecycle_events e where e.tenant_id = p_tenant_id
        union all
        select 'assigned', g.created_at, case when g.automatic then 'Otomatik atama' else private.support_hq_name(g.actor_id) end,
          private.support_hq_name(g.owner_id), null, null, null, null, null
          from private.tenant_assignments g where g.tenant_id = p_tenant_id
        union all
        select 'automation', a.created_at, 'Otomasyon', a.rule_name, null, null, null, null, null
          from private.automation_runs a where a.tenant_id = p_tenant_id and not a.skipped and a.error is null
        union all
        select 'visit', s.started_at, s.user_name, s.reason, null, null, null, null, null
          from private.support_sessions s where s.tenant_id = p_tenant_id
        union all
        select 'note', n.created_at, private.support_hq_name(n.author_id), n.body, null, null, null, null, null
          from private.tenant_notes n where n.tenant_id = p_tenant_id
        union all
        select 'task', k.done_at, private.support_hq_name(k.done_by), k.title, null, null, null, null, null
          from private.tenant_tasks k where k.tenant_id = p_tenant_id and k.done_at is not null
        union all
        select 'ticket', i.created_at, null, i.subject, null, null, null, i.id, null
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id
        union all
        select 'solved', i.resolved_at, null, i.subject, null, null, null, i.id, null
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id and i.resolved_at is not null
      ) a order by a.at desc limit 200
    ) x);
end
$$;
