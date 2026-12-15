-- Seat sync (doc §15, decision 2026-12-14): Polar bills "aktif çalışan", every personnel card that has not
-- left. The hourly lifecycle cron (BFF) reads the subscriptions whose seat count differs and sets the new
-- count in Polar; the signed subscription.updated webhook then writes it back here.
create function public.seat_drift()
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
  where s.status in ('active', 'trialing', 'past_due') and not s.cancel_at_period_end
  group by s.tenant_id, s.polar_subscription_id, s.seats, p.min_seats
  having greatest(count(e.id)::int, coalesce(p.min_seats, 1), 1) <> s.seats
$$;
revoke all on function public.seat_drift() from public, anon, authenticated;
grant execute on function public.seat_drift() to service_role;
