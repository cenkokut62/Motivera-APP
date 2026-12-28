-- HQ payments overview and ledger (reads only): bank transfers taken in, reports waiting, what is due soon or late,
-- and which firm each card subscription belongs to. Card payments themselves stay in Polar; the BFF reads them live.
create function private.hq_payments()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  perform private.hq_billing_required();
  return jsonb_build_object(
    'month_transfer', (select coalesce(sum(y.amount), 0) from private.transfer_payments y
      where y.voided_at is null and date_trunc('month', y.paid_on) = date_trunc('month', v_today)),
    -- A taken-back payment needs no invoice.
    'uninvoiced', (select count(*) from private.transfer_notices n
      left join private.transfer_payments y on y.id = n.payment_id
      where n.status = 'approved' and n.invoice_sent_at is null and y.voided_at is null),
    'pending', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'tenant_id', t.id, 'tenant', t.name,
        'code', o.code, 'plan', o.plan_name, 'amount', n.amount, 'paid_on', n.paid_on) order by n.submitted_at), '[]')
      from private.transfer_notices n
      join private.transfer_orders o on o.id = n.order_id
      join public.tenants t on t.id = n.tenant_id
      where n.status in ('pending', 'review')),
    -- Null for who may not see refunds.
    'refunds', case when private.hq_has_permission('hq.refunds.open') or private.hq_has_permission('hq.refunds.approve')
      then (select jsonb_build_object('count', count(*), 'amount', coalesce(sum(r.amount), 0))
        from private.refunds r where r.status in ('pending', 'approved')) end,
    'transfers', (select coalesce(jsonb_agg(x.item order by x.paid_on desc, x.at desc), '[]') from (
      select y.paid_on, y.created_at as at, jsonb_build_object('id', y.id, 'tenant_id', t.id, 'tenant', t.name,
        'amount', y.amount, 'paid_on', y.paid_on, 'plan', y.plan_name, 'seats', y.seats, 'notice_id', n.id,
        'from_on', y.from_on, 'until_on', y.until_on, 'code', o.code,
        -- A payment HQ recorded by hand has no report, so its invoice is not followed here.
        'invoiced', case when n.id is not null then n.invoice_sent_at is not null end) as item
      from private.transfer_payments y
      join public.tenants t on t.id = y.tenant_id
      left join private.transfer_notices n on n.payment_id = y.id
      left join private.transfer_orders o on o.id = n.order_id
      where y.voided_at is null
      order by y.paid_on desc, y.created_at desc limit 200) x),
    -- Running subscriptions that renew or end within 30 days, and unpaid ones.
    'due', (select coalesce(jsonb_agg(jsonb_build_object('tenant_id', t.id, 'tenant', t.name, 'provider', s.provider,
        'subscription_id', s.polar_subscription_id, 'plan', p.name, 'seats', s.seats,
        'on', (s.current_period_end at time zone 'Europe/Istanbul')::date,
        'late', s.status in ('past_due', 'unpaid') or s.current_period_end <= now(),
        'amount', case when s.provider = 'transfer' then (select y.amount from private.transfer_payments y
          where y.tenant_id = t.id and y.voided_at is null order by y.created_at desc limit 1) end)
        order by s.current_period_end), '[]')
      from public.tenant_subscriptions s
      join public.tenants t on t.id = s.tenant_id and t.status in ('trial', 'active', 'locked')
      left join public.plans p on p.id = s.plan_id
      where (s.status in ('past_due', 'unpaid')
          or (s.status = 'active' and not s.cancel_at_period_end and s.current_period_end <= now() + interval '30 days'))
        -- A report waiting for HQ is not the firm's delay.
        and not private.transfer_waiting(t.id)),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('subscription_id', c.subscription_id,
        'tenant_id', t.id, 'tenant', t.name)), '[]')
      from private.polar_subscriptions c join public.tenants t on t.id = c.tenant_id));
end
$$;

create function public.hq_payments()
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.hq_payments() $$;

revoke all on function private.hq_payments(), public.hq_payments() from public, anon, authenticated;
grant execute on function private.hq_payments(), public.hq_payments() to authenticated;
