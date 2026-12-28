-- HQ payments overview: who may read it, and what counts as taken in, waiting, due and late. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000089a0', 'py-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000089c1', 'py-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000089c2', 'py-hq-billing@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'py-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000089c1', 'PY izleme'), ('20000000-0000-4000-a000-0000000089c2', 'PY tahsilat');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000089c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000089c2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000089c2', 'hq.billing.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000089c1', '20000000-0000-4000-a000-0000000089c1'),
  ('00000000-0000-4000-a000-0000000089c2', '20000000-0000-4000-a000-0000000089c2');

select create_tenant_with_owner('Ödeme A', 'py-a', '00000000-0000-4000-a000-0000000089a0');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000089' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'py-a' $$;
create function pg_temp.due() returns jsonb language sql as $$
  select x from jsonb_array_elements(public.hq_payments() -> 'due') x where x ->> 'tenant_id' = pg_temp.tid()::text $$;

insert into private.transfer_payments (tenant_id, amount, paid_on, plan_name, seats, from_on, until_on)
select pg_temp.tid(), 119200, current_date, 'Başlangıç', 2, current_date, current_date + 30;
insert into public.tenant_subscriptions (tenant_id, provider, billing_interval, seats, status, current_period_end)
values (pg_temp.tid(), 'transfer', 'month', 2, 'active', now() + interval '10 days');

set local role authenticated;

select pg_temp.as_user('a0');
select throws_ok('select public.hq_payments()', '42501', null, 'a firm owner cannot read it');
select pg_temp.as_user('c1');
select throws_ok('select public.hq_payments()', '42501', null, 'seeing firms is not enough');
select pg_temp.as_user('c2');
select is((select x ->> 'amount' from jsonb_array_elements(public.hq_payments() -> 'transfers') x
  where x ->> 'tenant_id' = pg_temp.tid()::text), '119200', 'the transfer is listed');
select is((select x ->> 'invoiced' from jsonb_array_elements(public.hq_payments() -> 'transfers') x
  where x ->> 'tenant_id' = pg_temp.tid()::text), null, 'a hand-recorded one has no invoice state');
select is(public.hq_payments() -> 'refunds', 'null'::jsonb, 'no refund figures without a refund permission');
select is(pg_temp.due() ->> 'late', 'false', 'ending in ten days is expected, not late');
select is(pg_temp.due() ->> 'amount', '119200', 'with the last amount paid');

reset role;
update public.tenant_subscriptions set status = 'past_due', current_period_end = now() - interval '2 days'
where tenant_id = pg_temp.tid();
set local role authenticated;
select is(pg_temp.due() ->> 'late', 'true', 'unpaid is late');

reset role;
update public.tenant_subscriptions set status = 'active', current_period_end = now() + interval '90 days'
where tenant_id = pg_temp.tid();
set local role authenticated;
select is(pg_temp.due(), null, 'a far renewal is not listed');

reset role;
insert into private.transfer_orders (id, tenant_id, code, plan_name, months, seats, amount, terms_version)
values ('30000000-0000-4000-a000-000000008901', pg_temp.tid(), 'PY-TEST-1', 'Başlangıç', 1, 2, 119200, '2.3');
insert into private.transfer_notices (id, tenant_id, order_id, amount, paid_on, sender, sending_bank, receipt_path, invoice)
values ('30000000-0000-4000-a000-000000008902', pg_temp.tid(), '30000000-0000-4000-a000-000000008901', 119200,
  current_date, 'Ödeme A', 'Akbank', 'py-test/receipt.pdf', '{}');
create function pg_temp.mine(list text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.hq_payments() -> list) x where x ->> 'tenant_id' = pg_temp.tid()::text $$;
create temp table before_ (n int);
grant all on before_ to authenticated;
set local role authenticated;
select is(pg_temp.mine('pending') ->> 'code', 'PY-TEST-1', 'a waiting report is listed');
select is(pg_temp.due(), null, 'and its firm is not called late or due');
reset role;
update private.transfer_notices set status = 'approved',
  payment_id = (select id from private.transfer_payments where tenant_id = pg_temp.tid())
where id = '30000000-0000-4000-a000-000000008902';
set local role authenticated;
insert into before_ select (public.hq_payments() ->> 'uninvoiced')::int;
reset role;
update private.transfer_payments set voided_at = now() where tenant_id = pg_temp.tid();
set local role authenticated;
select is((public.hq_payments() ->> 'uninvoiced')::int, (select n - 1 from before_), 'a voided payment needs no invoice');
select is(pg_temp.mine('transfers'), null, 'and is not listed');

select * from finish();
rollback;
