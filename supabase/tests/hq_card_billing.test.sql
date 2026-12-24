-- Card subscriptions in HQ: which subscription ids are kept, who may note an end, and what is written. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000077a0', 'hc-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000077c1', 'hc-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000077c2', 'hc-hq-billing@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'hc-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000077c1', 'Test izleme'), ('20000000-0000-4000-a000-0000000077c2', 'Test ödeme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000077c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000077c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000077c2', 'hq.billing.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000077c1', '20000000-0000-4000-a000-0000000077c1'),
  ('00000000-0000-4000-a000-0000000077c2', '20000000-0000-4000-a000-0000000077c2');
select create_tenant_with_owner('Kart A', 'hc-a', '00000000-0000-4000-a000-0000000077a0');
select create_tenant_with_owner('Kart B', 'hc-b', '00000000-0000-4000-a000-0000000077a0');
insert into public.plans (id, name, monthly_price, yearly_price, min_seats, features, polar_monthly_product_id, polar_yearly_product_id)
values ('30000000-0000-4000-a000-000000000771', 'Test Kart', 5000, 50000, 1, '{flows,leave}', 'hc-m', 'hc-y');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000077' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.polar(slug text, sub text, status text, canceling boolean, at interval) returns boolean language sql security definer as $$
  select public.apply_polar_subscription(pg_temp.tid(slug), sub, 'hc-m', 4, status, '2027-01-20 09:00+03', canceling, now() + at)
$$;

select is((select c::text from public.card_subscriptions(pg_temp.tid('hc-a')) c), '({},,,)', 'a firm without a card subscription');
select pg_temp.polar('hc-a', 'sub-1', 'active', false, '1 minute');
select pg_temp.polar('hc-a', 'sub-1', 'active', false, '2 minutes');
select is((select c::text from public.card_subscriptions(pg_temp.tid('hc-a')) c), '({sub-1},sub-1,active,f)', 'the id is kept once');
select pg_temp.polar('hc-a', 'sub-1', 'canceled', false, '3 minutes');
select pg_temp.polar('hc-a', 'sub-2', 'active', false, '4 minutes');
select is((select c::text from public.card_subscriptions(pg_temp.tid('hc-a')) c), '("{sub-2,sub-1}",sub-2,active,f)', 'an earlier one stays');
select is((select ids from public.card_subscriptions(pg_temp.tid('hc-b'))), '{}'::text[], 'another firm has none of them');

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select * from public.card_subscriptions(pg_temp.tid('hc-a'))$$, '42501', null, 'no browser reads the ids');
select throws_ok($$select 1 from private.polar_subscriptions$$, '42501', null, 'nor the table');
select throws_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), true, 'Firma istedi')$$, '42501', null, 'the owner notes nothing in HQ');
select pg_temp.as_user('c1');
select throws_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), true, 'Firma istedi')$$, '42501', null, 'viewing is not enough');
select pg_temp.as_user('c2');
select throws_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), true, 'Firma istedi')$$, '55000', null, 'an end Polar does not know is not noted');
select throws_ok($$select public.hq_log_card_end(pg_temp.tid('hc-b'), false, 'Firma istedi')$$, '55000', null, 'nor one of a firm without a card');
select pg_temp.polar('hc-a', 'sub-2', 'active', true, '5 minutes');
select throws_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), true, ' x ')$$, '22023', null, 'a reason is needed');
select lives_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), true, ' Firma istedi ')$$, 'the end is noted');
select is((select e -> 'data' from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('hc-a'))) e where e ->> 'text' = 'Firma istedi'),
  '{"type": "end", "until": "2027-01-20"}'::jsonb, 'and stands in the timeline with its day');
select pg_temp.polar('hc-a', 'sub-2', 'active', false, '6 minutes');
select lives_ok($$select public.hq_log_card_end(pg_temp.tid('hc-a'), false, 'Vazgeçti')$$, 'taking it back is noted');
select is((select e #>> '{data,type}' from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('hc-a'))) e where e ->> 'text' = 'Vazgeçti'),
  'resume', 'as such');
reset role;
select is((select actor_user_id from public.tenant_lifecycle_events where tenant_id = pg_temp.tid('hc-a') and reason = 'Vazgeçti'),
  '00000000-0000-4000-a000-0000000077c2'::uuid, 'with who did it');
select is(has_function_privilege('anon', 'public.hq_log_card_end(uuid, boolean, text)', 'execute')
  or has_function_privilege('anon', 'public.card_subscriptions(uuid)', 'execute'), false, 'anon calls neither');

select * from finish();
rollback;
