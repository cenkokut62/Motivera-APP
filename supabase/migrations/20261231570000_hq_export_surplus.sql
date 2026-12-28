-- The accountant file also carries money that reached the bank but is in no payment record (duplicate or rejected
-- transfers), taken from the bank statement, so a refund of it has its incoming row.

create or replace function private.hq_accounting_export(p_month date)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month')::date;
begin
  if not private.hq_has_permission('hq.accounting.export') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.accounting.export and hq.tenants.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'transfers', (select coalesce(jsonb_agg(x.item order by x.paid_on, x.at), '[]') from (
      select y.paid_on, y.created_at as at, jsonb_build_object('on', y.paid_on, 'tenant', t.name,
        'legal_name', coalesce(n.invoice ->> 'legal_name', p.legal_name),
        'tax_no', coalesce(n.invoice ->> 'tax_no', p.tax_no), 'invoice_no', n.invoice_no, 'plan', y.plan_name,
        'amount', y.amount) as item
      from private.transfer_payments y
      join public.tenants t on t.id = y.tenant_id
      left join public.tenant_profiles p on p.tenant_id = t.id
      left join private.transfer_notices n on n.payment_id = y.id and n.status = 'approved'
      where y.voided_at is null and y.paid_on >= v_from and y.paid_on < v_to
      union all
      -- Money the bank statement shows that no payment record holds (a duplicate, a rejected transfer).
      select e.paid_on, e.created_at, jsonb_build_object('on', e.paid_on, 'tenant', t.name,
        'legal_name', coalesce(n.invoice ->> 'legal_name', p.legal_name),
        'tax_no', coalesce(n.invoice ->> 'tax_no', p.tax_no), 'invoice_no', null, 'plan', o.plan_name,
        'amount', e.extra, 'surplus', true)
      from (select l.*, least(l.amount, l.running - l.paid) as extra from (
        select s.order_id, s.paid_on, s.created_at, s.amount,
          sum(s.amount) over (partition by s.order_id order by s.paid_on, s.created_at, s.id) as running,
          coalesce((select sum(y.amount) from private.transfer_notices n
            join private.transfer_payments y on y.id = n.payment_id where n.order_id = s.order_id), 0) as paid
        from private.bank_statement_lines s
        -- Only once HQ has decided. An order with a voided payment is left out: its money may be recorded elsewhere.
        where exists (select 1 from private.transfer_notices n
            where n.order_id = s.order_id and n.status in ('approved', 'rejected'))
          and not exists (select 1 from private.transfer_notices n
            left join private.transfer_payments y on y.id = n.payment_id
            where n.order_id = s.order_id and (n.status in ('pending', 'review') or y.voided_at is not null))
      ) l where l.running > l.paid) e
      join private.transfer_orders o on o.id = e.order_id
      join public.tenants t on t.id = o.tenant_id
      left join public.tenant_profiles p on p.tenant_id = t.id
      left join lateral (select n.invoice from private.transfer_notices n
        where n.order_id = o.id order by n.submitted_at desc limit 1) n on true
      where e.paid_on >= v_from and e.paid_on < v_to) x),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('on', f.sent_on, 'tenant', t.name,
        'legal_name', coalesce(n.invoice ->> 'legal_name', p.legal_name),
        'tax_no', coalesce(n.invoice ->> 'tax_no', p.tax_no), 'invoice_no', n.invoice_no,
        'amount', f.amount, 'reason', f.reason,
        -- Whether the money paid back is also in the file as taken. A duplicate or rejected transfer never is;
        -- an excess only when the recorded payment was above the price.
        'recorded', exists (select 1 from private.transfer_payments y
          join private.transfer_orders o on o.id = n.order_id
          where y.id = n.payment_id and y.voided_at is null
            and (f.reason in ('withdrawal', 'defect') or (f.reason = 'excess' and y.amount > o.amount)))
          or (f.reason in ('duplicate', 'excess', 'rejected') and coalesce((select sum(e.extra)
            from (select l.*, least(l.amount, l.running - l.paid) as extra from (
        select s.order_id, s.paid_on, s.created_at, s.amount,
          sum(s.amount) over (partition by s.order_id order by s.paid_on, s.created_at, s.id) as running,
          coalesce((select sum(y.amount) from private.transfer_notices n
            join private.transfer_payments y on y.id = n.payment_id where n.order_id = s.order_id), 0) as paid
        from private.bank_statement_lines s
        -- Only once HQ has decided. An order with a voided payment is left out: its money may be recorded elsewhere.
        where exists (select 1 from private.transfer_notices n
            where n.order_id = s.order_id and n.status in ('approved', 'rejected'))
          and not exists (select 1 from private.transfer_notices n
            left join private.transfer_payments y on y.id = n.payment_id
            where n.order_id = s.order_id and (n.status in ('pending', 'review') or y.voided_at is not null))
      ) l where l.running > l.paid) e where e.order_id = n.order_id), 0) >= f.amount))
        order by f.sent_on, f.sent_at), '[]')
      from private.refunds f
      join public.tenants t on t.id = f.tenant_id
      left join public.tenant_profiles p on p.tenant_id = t.id
      left join private.transfer_notices n on n.id = f.notice_id
      where f.status = 'sent' and f.sent_on >= v_from and f.sent_on < v_to),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object('subscription_id', s.subscription_id, 'tenant', t.name)), '[]')
      from private.polar_subscriptions s join public.tenants t on t.id = s.tenant_id));
end
$$;
