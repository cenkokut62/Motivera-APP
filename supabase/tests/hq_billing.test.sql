-- Firm billing in HQ: who may, a transfer from payment to lock, taking one back, card and transfer side by side,
-- extra modules. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(57);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000076a0', 'hb-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000076c1', 'hb-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000076c2', 'hb-hq-billing@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'hb-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000076c1', 'Test izleme'), ('20000000-0000-4000-a000-0000000076c2', 'Test ödeme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000076c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000076c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000076c2', 'hq.billing.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000076c1', '20000000-0000-4000-a000-0000000076c1'),
  ('00000000-0000-4000-a000-0000000076c2', '20000000-0000-4000-a000-0000000076c2');

select create_tenant_with_owner('Havale A', 'hb-a', '00000000-0000-4000-a000-0000000076a0');
select create_tenant_with_owner('Havale B', 'hb-b', '00000000-0000-4000-a000-0000000076a0');
select create_tenant_with_owner('Havale C', 'hb-c', '00000000-0000-4000-a000-0000000076a0');
insert into public.plans (id, name, monthly_price, yearly_price, min_seats, features, polar_monthly_product_id, polar_yearly_product_id)
values ('30000000-0000-4000-a000-000000000761', 'Test Başlangıç', 5000, 50000, 5, '{flows,leave}', 'hb-m', 'hb-y'),
  ('30000000-0000-4000-a000-000000000762', 'Test Tam', 9000, 90000, 1, '{flows,leave,chat,reports}', 'hb-m2', 'hb-y2'),
  ('30000000-0000-4000-a000-000000000763', 'Test Akışsız', 3000, 30000, 1, '{chat}', 'hb-m3', 'hb-y3');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000076' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.day(n int) returns date language sql as $$ select (now() at time zone 'Europe/Istanbul')::date + n $$;
-- "active/active": the firm / its subscription.
create function pg_temp.state(slug text) returns text language sql security definer as $$
  select t.status || '/' || coalesce(s.provider || ' ' || s.status, 'none') from public.tenants t
  left join public.tenant_subscriptions s on s.tenant_id = t.id where t.slug = $1
$$;
create function pg_temp.pay(slug text, from_day int, until_day int, seats int default 10,
  plan uuid default '30000000-0000-4000-a000-000000000761') returns void language sql as $$
  select public.hq_record_transfer(pg_temp.tid(slug), plan, seats, 'month', pg_temp.day(from_day), pg_temp.day(until_day), 50000,
    pg_temp.day(0), 'Dekont 4821')
$$;
create function pg_temp.move(slug text, ends interval, locks interval default null) returns void language sql security definer as $$
  update public.tenant_subscriptions s set current_period_end = now() + ends, locks_at = now() + locks where s.tenant_id = pg_temp.tid(slug)
$$;
create function pg_temp.run() returns void language sql security definer as $$ select private.run_tenant_lifecycle() $$;
create function pg_temp.latest() returns uuid language sql as $$
  select (public.hq_tenant_billing(pg_temp.tid('hb-a')) #>> '{payments,0,id}')::uuid $$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select public.hq_tenant_billing(pg_temp.tid('hb-a'))$$, '42501', null, 'the firm does not read HQ billing');
select throws_ok($$select 1 from private.transfer_payments$$, '42501', null, 'nor the payments');
select throws_ok($$select 1 from private.tenant_extra_features$$, '42501', null, 'nor the extra modules');
select throws_ok($$select pg_temp.pay('hb-a', 0, 30)$$, '42501', null, 'and enters no payment');
select pg_temp.as_user('c1');
select is(public.hq_tenant_billing(pg_temp.tid('hb-a')) -> 'subscription', 'null'::jsonb, 'HQ with the view key reads it');
select throws_ok($$select pg_temp.pay('hb-a', 0, 30)$$, '42501', null, 'but enters no payment');
select throws_ok($$select public.hq_open_features(pg_temp.tid('hb-a'), '{chat}', null, 'Deneme')$$, '42501', null, 'and opens no module');

-- A trial firm pays.
select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.pay('hb-a', 0, 30, 4)$$, '22023', null, 'below the smallest headcount is refused');
reset role;
insert into public.organizations (tenant_id, name) values (pg_temp.tid('hb-a'), 'Merkez');
insert into public.departments (organization_id, name)
select o.id, 'Depo' from public.organizations o where o.tenant_id = pg_temp.tid('hb-a') and o.name = 'Merkez';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-000000000761', d.id, 'Depo sorumlusu' from public.departments d where d.tenant_id = pg_temp.tid('hb-a') and d.name = 'Depo';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
select '50000000-0000-4000-a000-000000000761', 'HB-' || n, 'Deniz', 'Kara', '2026-01-05', 'indefinite' from generate_series(1, 8) n;
select is(private.staff_count(pg_temp.tid('hb-a')), 8, 'eight people work there');
set local role authenticated;
select throws_ok($$select pg_temp.pay('hb-a', 0, 30, 7)$$, '22023', null, 'and so is one below the staff');
select throws_ok($$select pg_temp.pay('hb-a', 5, 30)$$, '55000', null, 'a period from an old screen is refused');
select lives_ok($$select pg_temp.pay('hb-a', 0, 30)$$, 'a payment is entered');
select is(pg_temp.state('hb-a'), 'active/transfer active', 'the firm is active');
select is((public.hq_tenant_billing(pg_temp.tid('hb-a')) ->> 'next_from')::date, pg_temp.day(31), 'the next one starts the day after');
reset role;
select ok(not private.tenant_has_feature(pg_temp.tid('hb-a'), 'chat') and private.tenant_has_feature(pg_temp.tid('hb-a'), 'leave'),
  'the package decides what is open');
select ok(not exists (select 1 from public.seat_drift() where tenant_id = pg_temp.tid('hb-a')), 'Polar is not told a headcount');

-- Reminders.
select pg_temp.move('hb-a', interval '13 days 5 hours');
select results_eq($$select kind, day from public.claim_tenant_notices() where slug = 'hb-a'$$, $$values ('transfer'::text, 14)$$,
  'reminded 14 days before');
select is_empty($$select 1 from public.claim_tenant_notices() where slug = 'hb-a'$$, 'once');

-- The end, the extra days, the lock.
select pg_temp.move('hb-a', interval '-1 hour');
select pg_temp.run();
select is(pg_temp.state('hb-a'), 'active/transfer past_due', 'after the end the firm still works');
select ok((select locks_at between now() + interval '6 days 22 hours' and now() + interval '7 days'
  from public.tenant_subscriptions where tenant_id = pg_temp.tid('hb-a')), 'for seven days');
select results_eq($$select kind, day from public.claim_tenant_notices() where slug = 'hb-a'$$, $$values ('transfer_due'::text, 0)$$,
  'the owner hears of it');
select pg_temp.move('hb-a', interval '-7 days 1 hour', interval '-1 minute');
select pg_temp.run();
select is(pg_temp.state('hb-a'), 'locked/transfer unpaid', 'then it locks');

-- Paid late: open again, and taken back: locked again.
set local role authenticated;
select pg_temp.as_user('c2');
select lives_ok($$select pg_temp.pay('hb-a', 0, 60)$$, 'a late payment starts a new period');
select is(pg_temp.state('hb-a'), 'active/transfer active', 'and opens the firm');
select throws_ok($$select public.hq_void_transfer((public.hq_tenant_billing(pg_temp.tid('hb-a')) #>> '{payments,1,id}')::uuid, 'Yanlış')$$,
  '55000', null, 'only the latest payment is taken back');
select throws_ok($$select public.hq_void_transfer(pg_temp.latest(), '')$$, '22023', null, 'with a reason');
select lives_ok($$select public.hq_void_transfer(pg_temp.latest(), 'Başka firmanın havalesi')$$, 'it is taken back');
select is(pg_temp.state('hb-a'), 'locked/transfer unpaid', 'the firm is as before');
select is(public.hq_tenant_billing(pg_temp.tid('hb-a')) #>> '{payments,0,void_reason}', 'Başka firmanın havalesi', 'the entry stays, marked');

-- Changes without a payment, and an end that is final.
select throws_ok($$select public.hq_edit_transfer(pg_temp.tid('hb-a'), '30000000-0000-4000-a000-000000000762', 12, pg_temp.day(20), 'Paket değişti')$$,
  '55000', null, 'an ended subscription is not edited');
select pg_temp.pay('hb-a', 0, 30);
select lives_ok($$select public.hq_edit_transfer(pg_temp.tid('hb-a'), '30000000-0000-4000-a000-000000000762', 12, pg_temp.day(20), 'Paket değişti')$$,
  'package, headcount and end are changed');
select is(public.hq_tenant_billing(pg_temp.tid('hb-a')) #>> '{subscription,plan}', 'Test Tam', 'to the new package');
select lives_ok($$select public.hq_end_transfer(pg_temp.tid('hb-a'), true, 'Firma ayrılıyor')$$, 'the end is made final');
select throws_ok($$select public.hq_end_transfer(pg_temp.tid('hb-a'), true, 'Firma ayrılıyor')$$, '55000', null, 'once');
select lives_ok($$select public.hq_end_transfer(pg_temp.tid('hb-a'), false, 'Vazgeçti')$$, 'and undone');
select public.hq_end_transfer(pg_temp.tid('hb-a'), true, 'Yine ayrılıyor');
reset role;
select pg_temp.move('hb-a', interval '-1 hour');
select pg_temp.run();
select is(pg_temp.state('hb-a'), 'locked/transfer canceled', 'a final end locks without extra days');

-- Card and transfer.
select public.apply_polar_subscription(pg_temp.tid('hb-b'), 'hb-sub-1', 'hb-m', 6, 'active', now() + interval '20 days', false, now() - interval '2 hours');
set local role authenticated;
select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.pay('hb-b', 0, 30)$$, '55000', null, 'no transfer while a card subscription runs');
reset role;
select public.apply_polar_subscription(pg_temp.tid('hb-b'), 'hb-sub-1', 'hb-m', 6, 'canceled', null, false, now() - interval '1 hour');
set local role authenticated;
select pg_temp.as_user('c2');
select pg_temp.pay('hb-b', 0, 30);
reset role;
select ok(not public.apply_polar_subscription(pg_temp.tid('hb-b'), 'hb-sub-1', 'hb-m', 6, 'canceled', null, false, now()),
  'a late end of the old card subscription is ignored');
select is(pg_temp.state('hb-b'), 'active/transfer active', 'the paying firm stays open');
select ok(public.apply_polar_subscription(pg_temp.tid('hb-b'), 'hb-sub-2', 'hb-m', 6, 'active', now() + interval '1 month', false, now()),
  'a new card subscription takes over');
select is(pg_temp.state('hb-b'), 'active/polar active', 'from the transfer');

-- Extra modules.
set local role authenticated;
select pg_temp.as_user('c2');
select throws_ok($$select public.hq_open_features(pg_temp.tid('hb-b'), '{yok}', null, 'Deneme')$$, '22023', null, 'an unknown module is refused');
select lives_ok($$select public.hq_open_features(pg_temp.tid('hb-b'), '{chat,reports}', pg_temp.day(10), 'Satış denemesi')$$, 'modules are opened');
reset role;
select ok(private.tenant_has_feature(pg_temp.tid('hb-b'), 'chat'), 'outside the package');
update private.tenant_extra_features set ends_at = now() - interval '1 second' where tenant_id = pg_temp.tid('hb-b') and feature = 'chat';
select ok(not private.tenant_has_feature(pg_temp.tid('hb-b'), 'chat'), 'until the end date');
set local role authenticated;
select pg_temp.as_user('c2');
select lives_ok($$select public.hq_close_features(pg_temp.tid('hb-b'), '{reports}', 'Deneme bitti')$$, 'or until HQ closes them');
select is(public.hq_tenant_billing(pg_temp.tid('hb-b')) -> 'extras', '[]'::jsonb, 'then none is left');
select is((select array_agg(distinct x #>> '{data,type}' order by x #>> '{data,type}')
  from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('hb-a')) || public.hq_tenant_timeline(pg_temp.tid('hb-b'))) x
  where x ->> 'kind' = 'billing'), '{close,edit,end,open,resume,transfer,void}'::text[], 'the timeline tells it all');

-- The first payment of a firm is taken back: it is a trial firm again.
select pg_temp.pay('hb-c', 0, 30, 10, '30000000-0000-4000-a000-000000000763');
select lives_ok($$select public.hq_void_transfer((public.hq_tenant_billing(pg_temp.tid('hb-c')) #>> '{payments,0,id}')::uuid, 'Yanlış firma')$$,
  'a first payment is taken back');
select is(pg_temp.state('hb-c'), 'trial/none', 'the firm is on trial again');

-- Leave runs on the approval flows.
select pg_temp.pay('hb-c', 0, 30, 10, '30000000-0000-4000-a000-000000000763');
select throws_ok($$select public.hq_open_features(pg_temp.tid('hb-c'), '{leave}', null, 'Deneme')$$, '23514', null, 'leave needs the flows');
select lives_ok($$select public.hq_open_features(pg_temp.tid('hb-c'), '{flows,leave}', pg_temp.day(10), 'Deneme')$$, 'with them it opens');
select throws_ok($$select public.hq_open_features(pg_temp.tid('hb-c'), '{leave}', pg_temp.day(20), 'Deneme')$$, '23514', null, 'but not for longer');
select throws_ok($$select public.hq_close_features(pg_temp.tid('hb-c'), '{flows}', 'Bitti')$$, '23514', null, 'the flows do not close alone');
select lives_ok($$select public.hq_close_features(pg_temp.tid('hb-c'), '{flows,leave}', 'Bitti')$$, 'both close together');

-- Anonymization keeps amounts, not what people wrote.
select public.hq_open_features(pg_temp.tid('hb-c'), '{reports}', null, 'Ayşe Hanım istedi');
reset role;
insert into public.hq_role_permissions values ('20000000-0000-4000-a000-0000000076c2', 'hq.tenants.manage');
update public.tenant_subscriptions set status = 'unpaid' where tenant_id = pg_temp.tid('hb-c');
update public.tenants set status = 'anonymization_ready' where slug = 'hb-c';
create temp table firm_c as select id from public.tenants where slug = 'hb-c';
grant select on firm_c to authenticated;
set local role authenticated;
select pg_temp.as_user('c2');
select public.hq_anonymize_tenant((select id from firm_c), 'Havale C', 'Saklama süresi doldu');
reset role;
select ok(not exists (select 1 from public.tenant_lifecycle_events where tenant_id = (select id from firm_c) and event = 'billing'
  and reason <> 'Anonimleştirildi'), 'billing reasons are gone');
select ok((select count(*) = 2 and bool_and(amount > 0 and note is null and void_reason is null and before is null)
  from private.transfer_payments where tenant_id = (select id from firm_c)), 'payments keep the amount only');

select * from finish();
rollback;
