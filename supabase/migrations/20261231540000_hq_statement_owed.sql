-- An order can show both an 'over' and a 'duplicate' line. What is owed now goes down by the refunds already
-- recorded for that order, so the same surplus is not repaid twice.

create or replace function private.hq_statement()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.hq_statement_required();
  return jsonb_build_object(
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'bank_name', b.bank_name,
        'last4', right(b.iban, 4)) order by b.is_active desc, b.bank_name), '[]') from private.bank_accounts b),
    -- Orders HQ is waiting for, to place a line that carries no code.
    'open', (select coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'tenant', t.name, 'amount', o.amount)
        order by t.name), '[]')
      from private.transfer_orders o join public.tenants t on t.id = o.tenant_id
      where exists (select 1 from private.transfer_notices n
        where n.order_id = o.id and n.status in ('pending', 'review'))),
    'lines', (select coalesce(jsonb_agg(x.item order by x.paid_on desc, x.at desc), '[]') from (
      select l.paid_on, l.created_at as at, jsonb_build_object('id', l.id, 'tenant_id', t.id, 'tenant', t.name,
        'code', o.code, 'plan', o.plan_name, 'paid_on', l.paid_on, 'amount', l.amount, 'expected', o.amount,
        'received', l.received, 'approved', a.id is not null,
        'notice_id', coalesce(a.id, w.id, r.id), 'declared', coalesce(a.amount, w.amount, r.amount),
        'owed', greatest(case when a.id is null and w.id is null and r.id is not null then l.received
          else l.received - o.amount end - coalesce(back.amount, 0), 0),
        'status', case
          when l.running - l.amount >= o.amount then 'duplicate'
          when l.running > o.amount then 'over'
          -- Approved already: its own receipts, unless the day is far from the reported one.
          when a.id is not null then case when abs(l.paid_on - a.paid_on) <= 3 then 'recorded' else 'check' end
          when w.id is null and r.id is not null then 'rejected'
          when w.id is null then 'no_notice'
          when l.received < o.amount then 'short'
          else 'match' end) as item
      from (select s.*,
          sum(s.amount) over (partition by s.order_id order by s.paid_on, s.created_at, s.id) as running,
          sum(s.amount) over (partition by s.order_id) as received
        from private.bank_statement_lines s) l
      join private.transfer_orders o on o.id = l.order_id
      join public.tenants t on t.id = o.tenant_id
      left join lateral (select n.id, n.amount, n.paid_on from private.transfer_notices n
        left join private.transfer_payments y on y.id = n.payment_id
        where n.order_id = o.id and n.status = 'approved' and y.voided_at is null
        order by n.decided_at desc limit 1) a on true
      left join lateral (select n.id, n.amount from private.transfer_notices n
        where n.order_id = o.id and n.status in ('pending', 'review') order by n.submitted_at desc limit 1) w on true
      left join lateral (select n.id, n.amount from private.transfer_notices n
        where n.order_id = o.id and n.status = 'rejected' order by n.submitted_at desc limit 1) r on true
      -- Surplus already under a refund record, so it is not offered a second time.
      left join lateral (select sum(f.amount)::bigint as amount from private.refunds f
        join private.transfer_notices n on n.id = f.notice_id
        where n.order_id = o.id and f.status <> 'cancelled' and f.reason in ('duplicate', 'excess', 'rejected')) back on true
      order by l.paid_on desc, l.created_at desc limit 200) x));
end
$$;
