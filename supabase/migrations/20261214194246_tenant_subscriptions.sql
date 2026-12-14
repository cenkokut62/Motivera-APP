-- Subscriptions (PR 1.6b, doc §14.3, §15): one Polar subscription per tenant, written only from the
-- signed Polar webhook (BFF, service_role). A subscription that becomes active, trialing or past due
-- makes the tenant active; one that ends (canceled, unpaid, expired) locks it. Each such change is
-- kept in tenant_lifecycle_events. Card data never reaches us: Polar holds it.

create table public.tenant_subscriptions (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  polar_subscription_id text not null unique,
  plan_id uuid references public.plans (id) on delete set null,
  billing_interval text not null check (billing_interval in ('month', 'year')),
  seats integer not null check (seats >= 1),
  status text not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  -- Polar's modified_at: deliveries can arrive out of order; older ones are ignored.
  polar_modified_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create index tenant_subscriptions_plan_idx on public.tenant_subscriptions (plan_id);

alter table public.tenant_subscriptions enable row level security;
revoke all on public.tenant_subscriptions from anon, authenticated;
grant select on public.tenant_subscriptions to authenticated;
grant all on public.tenant_subscriptions to service_role;

-- Billing is the owner's (doc §14.3: a locked tenant's owner may still pay); HQ reads with hq.tenants.view.
create policy "owner and hq read subscriptions"
  on public.tenant_subscriptions for select to authenticated
  using (
    exists (select 1 from public.tenants t where t.id = tenant_id and t.owner_user_id = (select auth.uid()))
    or (select private.hq_has_permission('hq.tenants.view'))
  );

create trigger audit_tenant_subscriptions after insert or update or delete on public.tenant_subscriptions
  for each row execute function private.write_audit_log();
-- Open panels reload (billing page, lock state).
create trigger notify_access_change after insert or update or delete on public.tenant_subscriptions
  for each row execute function private.notify_access_change();

------------------------------------------------------------------------------
-- Webhook entry point (BFF, service_role only). Returns false when the event was ignored.
------------------------------------------------------------------------------
create function public.apply_polar_subscription(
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
  if target is null or target = tenant_status or tenant_status = 'anonymized' then
    return true;
  end if;

  update public.tenants set status = target where id = p_tenant_id;
  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
  values (p_tenant_id, null, tenant_status, target, 'Polar aboneliği: ' || p_status);
  return true;
end
$$;

revoke all on function public.apply_polar_subscription(uuid, text, text, integer, text, timestamptz, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.apply_polar_subscription(uuid, text, text, integer, text, timestamptz, boolean, timestamptz)
  to service_role;
