-- The month's transfers and refunds for the accountant: both keys, edges of the month, no voided payment. Live DB,
-- rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000ac01', 'ax-owner@example.invalid'),
  ('00000000-0000-4000-a000-00000000acc1', 'ax-hq@example.invalid'),
  ('00000000-0000-4000-a000-00000000acc2', 'ax-view@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email in ('ax-hq@example.invalid', 'ax-view@example.invalid');
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-00000000acc1', 'AX döküm'), ('20000000-0000-4000-a000-00000000acc2', 'AX izle');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-00000000acc1', 'hq.accounting.export'),
  ('20000000-0000-4000-a000-00000000acc1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-00000000acc2', 'hq.tenants.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-00000000acc1', '20000000-0000-4000-a000-00000000acc1'),
  ('00000000-0000-4000-a000-00000000acc2', '20000000-0000-4000-a000-00000000acc2');
select create_tenant_with_owner('Döküm A.Ş.', 'ax-a', '00000000-0000-4000-a000-00000000ac01');

-- A month nothing real falls in.
insert into private.transfer_payments (tenant_id, amount, paid_on, plan_name, seats, from_on, until_on, voided_at)
select t.id, x.amount, x.paid_on, 'Profesyonel', 5, x.paid_on, x.paid_on + 30, x.voided
from public.tenants t, (values (100, date '2020-02-29', null::timestamptz), (200, date '2020-03-01', null),
  (300, date '2020-03-31', null), (400, date '2020-03-15', now()), (500, date '2020-04-01', null)) x(amount, paid_on, voided)
where t.slug = 'ax-a';
insert into private.refunds (tenant_id, amount, reason, requested_on, status, sent_on)
select t.id, x.amount, 'excess', '2020-03-02', x.status, x.sent_on
from public.tenants t, (values (10, 'sent', date '2020-03-10'), (20, 'approved', null::date), (30, 'sent', date '2020-04-02'))
  x(amount, status, sent_on)
where t.slug = 'ax-a';

-- One refund of an excess whose whole transfer was recorded.
insert into private.transfer_orders (id, tenant_id, code, plan_name, months, seats, amount, terms_version)
select '30000000-0000-4000-a000-00000000ac01', t.id, 'AX-TEST-1', 'Profesyonel', 1, 5, 250, '1'
from public.tenants t where t.slug = 'ax-a';
insert into private.transfer_notices (id, tenant_id, order_id, status, amount, paid_on, sender, sending_bank,
  receipt_path, invoice, payment_id)
select '40000000-0000-4000-a000-00000000ac01', o.tenant_id, o.id, 'approved', 300, '2020-03-31', 'Döküm A.Ş.',
  'Test Bankası', 'ax/receipt/1.pdf', '{}', y.id
from private.transfer_orders o join private.transfer_payments y on y.tenant_id = o.tenant_id and y.amount = 300
where o.code = 'AX-TEST-1';
insert into private.refunds (tenant_id, notice_id, amount, reason, requested_on, status, sent_on)
select n.tenant_id, n.id, 50, 'excess', '2020-03-31', 'sent', '2020-03-31'
from private.transfer_notices n where n.id = '40000000-0000-4000-a000-00000000ac01';

-- The same order paid twice at the bank, and a rejected report whose money did arrive.
insert into private.bank_accounts (id, bank_name, iban, holder)
values ('50000000-0000-4000-a000-00000000ac01', 'Test Bankası', 'TR330006100519786457841326', 'Test');
insert into private.transfer_orders (id, tenant_id, code, plan_name, months, seats, amount, terms_version)
select '30000000-0000-4000-a000-00000000ac02', t.id, 'AX-TEST-2', 'Profesyonel', 1, 5, 70, '1'
from public.tenants t where t.slug = 'ax-a';
insert into private.transfer_notices (tenant_id, order_id, status, amount, paid_on, sender, sending_bank,
  receipt_path, invoice)
select o.tenant_id, o.id, 'rejected', 70, '2020-03-20', 'Döküm A.Ş.', 'Test Bankası', 'ax/receipt/2.pdf', '{}'
from private.transfer_orders o where o.code = 'AX-TEST-2';
insert into private.bank_statement_lines (account_id, order_id, paid_on, amount, seq)
values ('50000000-0000-4000-a000-00000000ac01', '30000000-0000-4000-a000-00000000ac01', '2020-03-30', 300, 1),
  ('50000000-0000-4000-a000-00000000ac01', '30000000-0000-4000-a000-00000000ac01', '2020-03-31', 250, 1),
  ('50000000-0000-4000-a000-00000000ac01', '30000000-0000-4000-a000-00000000ac02', '2020-03-20', 70, 1);

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-00000000ac' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.amounts(kind text) returns text language sql as $$
  select string_agg(x ->> 'amount', ',' order by x ->> 'on')
  from jsonb_array_elements(public.hq_accounting_export('2020-03-20') -> kind) x $$;

set local role authenticated;
select pg_temp.as_user('01');
select throws_ok($$ select public.hq_accounting_export('2020-03-01') $$, '42501', null, 'a firm owner gets nothing');
select pg_temp.as_user('c2');
select throws_ok($$ select public.hq_accounting_export('2020-03-01') $$, '42501', null, 'nor HQ without the key');
select pg_temp.as_user('c1');
select is(pg_temp.amounts('transfers'), '200,70,300,250', 'the whole month, nothing voided, money without a record');
select is((select string_agg(x ->> 'amount', ',' order by x ->> 'on')
  from jsonb_array_elements(public.hq_accounting_export('2020-03-01') -> 'transfers') x where (x ->> 'surplus')::boolean),
  '70,250', 'the second transfer and the rejected one are marked');
select is(pg_temp.amounts('refunds'), '10,50', 'only refunds sent in it');
select is((select string_agg((x ->> 'recorded') || ':' || (x ->> 'reason'), ',' order by x ->> 'on')
  from jsonb_array_elements(public.hq_accounting_export('2020-03-01') -> 'refunds') x), 'false:excess,true:excess',
  'and says whether the money paid back is in the file');
select is(public.hq_accounting_export('2020-03-01') #>> '{transfers,0,tenant}', 'Döküm A.Ş.', 'named');
select is((select count(*)::int from jsonb_array_elements(public.hq_accounting_export('2020-04-01') -> 'transfers') x
  where x ->> 'surplus' is not null), 0, 'only in the month the bank took it');
select throws_ok($$ select 1 from private.transfer_payments $$, '42501', null, 'the table stays closed');

select * from finish();
rollback;
