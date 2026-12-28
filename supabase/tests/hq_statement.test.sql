-- HQ bank statement matching: permission, what is kept, and each status. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000008aa0', 'st-owner@example.invalid'),
  ('00000000-0000-4000-a000-000000008ac1', 'st-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-000000008ac2', 'st-hq-billing@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'st-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-000000008ac1', 'ST izleme'), ('20000000-0000-4000-a000-000000008ac2', 'ST tahsilat');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-000000008ac1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-000000008ac2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-000000008ac2', 'hq.billing.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-000000008ac1', '20000000-0000-4000-a000-000000008ac1'),
  ('00000000-0000-4000-a000-000000008ac2', '20000000-0000-4000-a000-000000008ac2');

select create_tenant_with_owner('Ekstre A', 'st-a', '00000000-0000-4000-a000-000000008aa0');
insert into public.hq_role_permissions (role_id, permission_key)
values ('20000000-0000-4000-a000-000000008ac2', 'hq.bank.statements');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-000000008a' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'st-a' $$;
insert into private.bank_accounts (id, iban, bank_name, holder)
values ('30000000-0000-4000-a000-000000008a01', 'TR000000000000000000000801', 'Deneme Bankası', 'Motivera');
insert into private.transfer_orders (id, tenant_id, code, plan_name, months, seats, amount, terms_version)
select ('30000000-0000-4000-a000-000000008a1' || i)::uuid, pg_temp.tid(), 'ST-TEST-' || i, 'Başlangıç', 1, 2, 1000, '2.3'
from generate_series(1, 3) i;
insert into private.transfer_notices (id, tenant_id, order_id, amount, paid_on, sender, sending_bank, receipt_path, invoice, status)
select ('30000000-0000-4000-a000-000000008a2' || i)::uuid, pg_temp.tid(), ('30000000-0000-4000-a000-000000008a1' || i)::uuid,
  1000, date '2026-12-20', 'Ekstre A', 'Akbank', 'st-' || i || '.pdf', '{}', case i when 1 then 'pending' else 'approved' end
from generate_series(1, 2) i;

create function pg_temp.save(lines text) returns jsonb language sql as $$
  select public.hq_statement_save('30000000-0000-4000-a000-000000008a01', lines::jsonb) $$;
create function pg_temp.states(p_code text) returns text language sql as $$
  select string_agg(x ->> 'status', ',' order by x ->> 'paid_on')
  from jsonb_array_elements(public.hq_statement() -> 'lines') x where x ->> 'code' = p_code $$;

set local role authenticated;
select pg_temp.as_user('c1');
select throws_ok($$ select public.hq_statement() $$, '42501', null, 'without the permission nothing is read');
select throws_ok($$ select pg_temp.save('[]') $$, '42501', null, 'or saved');

select pg_temp.as_user('c2');
select throws_ok($$ select * from private.bank_statement_lines $$, '42501', null, 'the table is closed');
select is(pg_temp.save('[{"code":"ST-TEST-1","paid_on":"2026-12-20","amount":400,"seq":1},
  {"code":"ST-TEST-NONE","paid_on":"2026-12-20","amount":400,"seq":1}]'),
  '{"saved": 1, "unknown": ["ST-TEST-NONE"]}'::jsonb, 'an unknown code is reported and not kept');
select is(pg_temp.states('ST-TEST-1'), 'short', 'a part payment is short');
select pg_temp.save('[{"code":"ST-TEST-1","paid_on":"2026-12-21","amount":600,"seq":1}]');
select is(pg_temp.states('ST-TEST-1'), 'match,match', 'two parts complete the order');
select is(pg_temp.save('[{"code":"ST-TEST-1","paid_on":"2026-12-21","amount":600,"seq":1}]') ->> 'saved', '0',
  'the same file adds nothing');
select pg_temp.save('[{"code":"ST-TEST-1","paid_on":"2026-12-22","amount":1000,"seq":1}]');
select is(pg_temp.states('ST-TEST-1'), 'match,match,duplicate', 'money after the full price is a duplicate');
select pg_temp.save('[{"code":"ST-TEST-2","paid_on":"2026-12-20","amount":1000,"seq":1},
  {"code":"ST-TEST-2","paid_on":"2026-12-20","amount":1000,"seq":2}]');
select is((select count(*) from jsonb_array_elements(public.hq_statement() -> 'lines') x
  where x ->> 'code' = 'ST-TEST-2' and x ->> 'status' = 'recorded'), 1::bigint,
  'the receipt of an approved transfer is already recorded');
select is((select count(*) from jsonb_array_elements(public.hq_statement() -> 'lines') x
  where x ->> 'code' = 'ST-TEST-2' and x ->> 'status' = 'duplicate'), 1::bigint, 'its twin is a duplicate');
select pg_temp.save('[{"code":"ST-TEST-3","paid_on":"2026-12-20","amount":1000,"seq":1}]');
select is(pg_temp.states('ST-TEST-3'), 'no_notice', 'an order the firm never reported');
select pg_temp.save('[{"code":"ST-TEST-1","paid_on":"2026-12-19","amount":1,"seq":1}]');
select is((select x ->> 'status' from jsonb_array_elements(public.hq_statement() -> 'lines') x
  where x ->> 'code' = 'ST-TEST-1' and x ->> 'paid_on' = '2026-12-21'), 'over', 'more than the price is over');

select public.hq_statement_delete((x ->> 'id')::uuid) from jsonb_array_elements(public.hq_statement() -> 'lines') x
where x ->> 'code' like 'ST-TEST-%';
select is(jsonb_array_length(jsonb_path_query_array(public.hq_statement() -> 'lines', '$[*] ? (@.code starts with "ST-TEST-")')),
  0, 'a line can be taken off');
select pg_temp.save('[{"code":"ST-TEST-2","paid_on":"2026-12-20","amount":1008,"seq":1}]');
select is(pg_temp.states('ST-TEST-2'), 'over', 'an approved overpayment is over, not a duplicate');
select is((select x ->> 'owed' from jsonb_array_elements(public.hq_statement() -> 'lines') x
  where x ->> 'code' = 'ST-TEST-2'), '8', 'and only the excess is owed');
reset role;
insert into private.refunds (tenant_id, notice_id, amount, reason, requested_on)
select o.tenant_id, n.id, 8, 'excess', '2026-12-28' from private.transfer_notices n
join private.transfer_orders o on o.id = n.order_id where o.code = 'ST-TEST-2' limit 1;
set local role authenticated;
select is((select x ->> 'owed' from jsonb_array_elements(public.hq_statement() -> 'lines') x
  where x ->> 'code' = 'ST-TEST-2'), '0', 'an excess already under a refund is not owed again');
reset role;
delete from private.bank_statement_lines where order_id = '30000000-0000-4000-a000-000000008a12';
set local role authenticated;
select pg_temp.save('[{"code":"ST-TEST-2","paid_on":"2026-12-10","amount":1000,"seq":1}]');
select is(pg_temp.states('ST-TEST-2'), 'check', 'a day far from the reported one asks for a look, not a refund');
select pg_temp.as_user('c1');
select throws_ok($$ select public.hq_statement_delete(gen_random_uuid()) $$, '42501', null, 'removing needs it too');

select * from finish();
rollback;
