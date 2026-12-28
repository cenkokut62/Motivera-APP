-- One month for the accountant: bank transfers taken and refunds sent, with the invoice names. Card sales come
-- from Polar through the BFF; this names the firms behind their subscriptions. No identity numbers.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.accounting.export', 'tenants');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.accounting.export' from public.hq_roles r where r.name = 'Yönetici';

-- p_month: any day of the month.
create function private.hq_accounting_export(p_month date)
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
    'transfers', (select coalesce(jsonb_agg(jsonb_build_object('on', y.paid_on, 'tenant', t.name,
        'legal_name', coalesce(n.invoice ->> 'legal_name', p.legal_name),
        'tax_no', coalesce(n.invoice ->> 'tax_no', p.tax_no), 'invoice_no', n.invoice_no, 'plan', y.plan_name,
        'amount', y.amount) order by y.paid_on, y.created_at), '[]')
      from private.transfer_payments y
      join public.tenants t on t.id = y.tenant_id
      left join public.tenant_profiles p on p.tenant_id = t.id
      left join private.transfer_notices n on n.payment_id = y.id and n.status = 'approved'
      where y.voided_at is null and y.paid_on >= v_from and y.paid_on < v_to),
    'refunds', (select coalesce(jsonb_agg(jsonb_build_object('on', f.sent_on, 'tenant', t.name,
        'legal_name', coalesce(n.invoice ->> 'legal_name', p.legal_name),
        'tax_no', coalesce(n.invoice ->> 'tax_no', p.tax_no), 'invoice_no', n.invoice_no,
        'amount', f.amount, 'reason', f.reason,
        -- Whether the money paid back is also in the file as taken. A duplicate or rejected transfer never is;
        -- an excess only when the recorded payment was above the price.
        'recorded', exists (select 1 from private.transfer_payments y
          join private.transfer_orders o on o.id = n.order_id
          where y.id = n.payment_id and y.voided_at is null
            and (f.reason in ('withdrawal', 'defect') or (f.reason = 'excess' and y.amount > o.amount))))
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

create function public.hq_accounting_export(p_month date)
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.hq_accounting_export(p_month) $$;

revoke all on function private.hq_accounting_export(date), public.hq_accounting_export(date)
  from public, anon, authenticated;
grant execute on function private.hq_accounting_export(date), public.hq_accounting_export(date) to authenticated;
