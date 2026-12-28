-- Paying by bank transfer: who may, invoice details, order and report (also while locked), HQ approval, the lock
-- waiting, files. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(50);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000077a0', 'bt-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000077b0', 'bt-other@example.invalid'),
  ('00000000-0000-4000-a000-0000000077c1', 'bt-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000077c2', 'bt-hq-billing@example.invalid'),
  ('00000000-0000-4000-a000-0000000077c3', 'bt-hq-approve@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'bt-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000077c1', 'BT izleme'), ('20000000-0000-4000-a000-0000000077c2', 'BT ödeme'),
  ('20000000-0000-4000-a000-0000000077c3', 'BT IBAN onayı');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000077c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000077c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000077c2', 'hq.billing.manage'),
  ('20000000-0000-4000-a000-0000000077c2', 'hq.bank.manage'),
  ('20000000-0000-4000-a000-0000000077c3', 'hq.bank.approve');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000077c1', '20000000-0000-4000-a000-0000000077c1'),
  ('00000000-0000-4000-a000-0000000077c2', '20000000-0000-4000-a000-0000000077c2'),
  ('00000000-0000-4000-a000-0000000077c3', '20000000-0000-4000-a000-0000000077c3');

select create_tenant_with_owner('Banka A', 'bt-a', '00000000-0000-4000-a000-0000000077a0');
select create_tenant_with_owner('Banka B', 'bt-b', '00000000-0000-4000-a000-0000000077b0');
insert into public.plans (id, name, monthly_price, yearly_price, min_seats, features, polar_monthly_product_id, polar_yearly_product_id)
values ('30000000-0000-4000-a000-000000000771', 'BT Başlangıç', 5000, 50000, 5, '{flows,leave}', 'bt-m', 'bt-y');
delete from private.bank_accounts;

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000077' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
create function pg_temp.status(slug text) returns text language sql security definer as $$ select status::text from public.tenants where tenants.slug = $1 $$;
create function pg_temp.receipt(slug text, n int) returns text language sql as $$
  select pg_temp.tid(slug)::text || '/receipt/40000000-0000-4000-a000-00000000770' || n || '.pdf' $$;
create function pg_temp.info(tax text) returns jsonb language sql as $$
  select jsonb_build_object('legal_name', 'Banka A Ltd. Şti.', 'tax_no', tax, 'tax_office', 'Fethiye',
    'billing_email', 'muhasebe@example.invalid', 'province', 'Muğla', 'district', 'Fethiye', 'address', 'Atatürk Caddesi No: 12')
$$;
create function pg_temp.order_(months int default 1, seats int default 5) returns jsonb language sql as $$
  select public.create_transfer_order(pg_temp.tid('bt-a'), '30000000-0000-4000-a000-000000000771', months, seats, '2.1') $$;
create function pg_temp.report(order_id uuid, file text) returns jsonb language sql as $$
  select public.submit_transfer_notice(order_id, 25000, 'Banka A Ltd. Şti.', 'Test Bankası', pg_temp.today(), '10:15', file, true, null) $$;
create function pg_temp.first_notice(state text) returns uuid language sql as $$
  select (public.hq_transfers(state) #>> '{items,0,id}')::uuid $$;
create function pg_temp.trial_over(slug text) returns void language sql security definer as $$
  update public.tenants set trial_ends_at = now() - interval '1 minute' where tenants.slug = $1;
  select private.run_tenant_lifecycle();
$$;
create function pg_temp.hold_over() returns void language sql security definer as $$
  update private.transfer_notices set hold_until = now() - interval '1 minute';
  select private.run_tenant_lifecycle();
$$;

-- Small rules.
select ok(private.valid_tax_no('1234567890') and not private.valid_tax_no('1234567891'), 'tax number check digit');
select ok(private.valid_national_id('10000000146') and not private.valid_national_id('10000000147'), 'identity number check');
select ok(private.valid_iban('TR330006100519786457841326') and not private.valid_iban('TR340006100519786457841326'), 'IBAN mod 97');
select is(private.last_paid_day('2027-01-31', 1), '2027-02-28'::date, 'a month end stays a month end');
select is(private.last_paid_day('2027-01-01', 12), '2027-12-31'::date, 'a whole year');
select is(private.last_paid_day('2026-12-24', 1), '2027-01-23'::date, 'the day before the same day');

-- Bank accounts.
set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select public.hq_bank_accounts()$$, '42501', null, 'the firm does not read HQ accounts');
select throws_ok($$select public.hq_save_bank_account(null, 'TR330006100519786457841326', 'Test Bankası', null, 'Motivera', true)$$, '42501', null, 'nor adds one');
select pg_temp.as_user('c1');
select throws_ok($$select public.hq_save_bank_account(null, 'TR330006100519786457841326', 'Test Bankası', null, 'Motivera', true)$$, '42501', null, 'HQ without the key adds none');
select throws_ok($$select public.hq_transfers('open')$$, '42501', null, 'and reads no reports');
select pg_temp.as_user('c2');
select throws_ok($$select public.hq_save_bank_account(null, 'TR340006100519786457841326', 'Test Bankası', null, 'Motivera', true)$$, '22023', null, 'a wrong IBAN is refused');
select lives_ok($$select public.hq_save_bank_account(null, 'TR33 0006 1005 1978 6457 8413 26', 'Test Bankası', 'Merkez', 'Motivera', true)$$, 'an account is asked for');
select pg_temp.as_user('c3');
select public.hq_approve_bank_change((public.hq_bank_changes() #>> '{0,id}')::uuid);

-- Owner only.
select pg_temp.as_user('b0');
select throws_ok($$select public.my_transfer(pg_temp.tid('bt-a'))$$, '42501', null, 'another owner reads nothing');
select throws_ok($$select public.save_invoice_info(pg_temp.tid('bt-a'), pg_temp.info('1234567890'))$$, '42501', null, 'writes nothing');
select throws_ok($$select pg_temp.order_()$$, '42501', null, 'and orders nothing');
select throws_ok($$select 1 from private.transfer_notices$$, '42501', null, 'tables are closed');

-- A locked owner fills in the details, orders and reports.
reset role;
select pg_temp.trial_over('bt-a');
select is(pg_temp.status('bt-a'), 'locked', 'the trial ended');
set local role authenticated;
select pg_temp.as_user('a0');
select is(public.my_transfer(pg_temp.tid('bt-a')) #>> '{banks,0,bank_name}', 'Test Bankası', 'the owner sees the open account');
select throws_ok($$select pg_temp.order_()$$, '22023', 'invoice', 'no order without invoice details');
select throws_ok($$select public.save_invoice_info(pg_temp.tid('bt-a'), pg_temp.info('1234567891'))$$, '22023', 'tax_no', 'a wrong tax number is refused');
select is(public.save_invoice_info(pg_temp.tid('bt-a'), pg_temp.info('1234567890')), '{}'::text[], 'complete details');
select is(public.save_invoice_info(pg_temp.tid('bt-a'), pg_temp.info(null)), '{tax_no}'::text[], 'a company needs its tax number');
select is(public.save_invoice_info(pg_temp.tid('bt-a'), pg_temp.info(null) || '{"company_type": "sole", "national_id": "10000000146"}'), '{}'::text[], 'a sole trader may give the identity number');
select is(public.my_transfer(pg_temp.tid('bt-a')) #>> '{invoice,national_id_mask}', '*********46', 'shown masked');
select throws_ok($$select pg_temp.order_(1, 4)$$, '22023', 'order', 'below the smallest headcount');
select throws_ok($$select pg_temp.order_(2, 5)$$, '22023', 'order', 'only the offered lengths');
select is((pg_temp.order_() ->> 'amount')::bigint, 25000::bigint, 'the server computes the amount');
select is(pg_temp.order_() ->> 'code', pg_temp.order_() ->> 'code', 'the same choice keeps its code');
select is(public.my_transfer(pg_temp.tid('bt-a')) #>> '{order,code}', pg_temp.order_() ->> 'code', 'the open order is there after coming back');
select matches(pg_temp.order_() ->> 'code', '^MTR-[0-9]{4}-[0-9]{4,5}$', 'the code');
select throws_ok($$select pg_temp.report((pg_temp.order_() ->> 'id')::uuid, pg_temp.receipt('bt-a', 1))$$, '22023', null, 'no report without the file');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('billing-files', pg_temp.receipt('bt-b', 1))$$, '42501', null, 'no file in another firm');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('billing-files', pg_temp.receipt('bt-a', 1))$$, 'the owner uploads a receipt');
select lives_ok($$select pg_temp.report((pg_temp.order_() ->> 'id')::uuid, pg_temp.receipt('bt-a', 1))$$, 'and reports the payment');
select throws_ok($$select pg_temp.order_(3)$$, '55000', 'waiting', 'nothing new while it waits');

select pg_temp.as_user('b0');
select is((select count(*) from storage.objects where bucket_id = 'billing-files'), 0::bigint, 'another owner sees no file');

-- HQ.
select pg_temp.as_user('c2');
select is(public.hq_transfer_national_id(pg_temp.first_notice('open')), '10000000146', 'HQ reads the identity number for the invoice');
select lives_ok($$select public.hq_review_transfer(pg_temp.first_notice('open'))$$, 'taken into review');
select throws_ok($$select public.hq_reject_transfer(pg_temp.first_notice('open'), '')$$, '22023', null, 'a rejection says why');
select lives_ok($$select public.hq_approve_transfer(pg_temp.first_notice('open'), pg_temp.today())$$, 'approved');
select is(pg_temp.status('bt-a'), 'active', 'the firm is open again');
select throws_ok($$select public.hq_approve_transfer(pg_temp.first_notice('approved'), pg_temp.today())$$, '55000', null, 'not twice');

-- The lock waits for a report, once per period.
reset role;
update public.tenant_subscriptions set current_period_end = now() + interval '1 day' where tenant_id = pg_temp.tid('bt-a');
set local role authenticated;
select pg_temp.as_user('a0');
insert into storage.objects (bucket_id, name) values ('billing-files', pg_temp.receipt('bt-a', 2));
select lives_ok($$select pg_temp.report((pg_temp.order_() ->> 'id')::uuid, pg_temp.receipt('bt-a', 2))$$, 'a renewal is reported');
reset role;
update public.tenant_subscriptions set status = 'past_due', current_period_end = (select period_end from private.transfer_notices where status = 'pending'),
  locks_at = now() - interval '1 minute' where tenant_id = pg_temp.tid('bt-a');
select private.run_tenant_lifecycle();
select is(pg_temp.status('bt-a'), 'active', 'no lock while the report waits');
select pg_temp.hold_over();
select is(pg_temp.status('bt-a'), 'locked', 'but only for so long');
set local role authenticated;
select pg_temp.as_user('c2');
select lives_ok($$select public.hq_reject_transfer(pg_temp.first_notice('open'), 'Ödeme hesabımıza ulaşmadı')$$, 'rejected');
select pg_temp.as_user('a0');
select is(public.my_transfer(pg_temp.tid('bt-a')) #>> '{notices,0,reject_reason}', 'Ödeme hesabımıza ulaşmadı', 'the owner reads why');
select is(public.my_transfer(pg_temp.tid('bt-a')) #>> '{order,id}', public.my_transfer(pg_temp.tid('bt-a')) #>> '{notices,0,order_id}', 'a rejected report leaves its order open');
insert into storage.objects (bucket_id, name) values ('billing-files', pg_temp.receipt('bt-a', 3));
select pg_temp.report((pg_temp.order_() ->> 'id')::uuid, pg_temp.receipt('bt-a', 3));
select is(public.my_transfer(pg_temp.tid('bt-a')) ->> 'order', null, 'a reported order is not open');
reset role;
select ok((select hold_until is null from private.transfer_notices where status = 'pending'), 'a locked firm gets no extra days');

select * from finish();
rollback;
