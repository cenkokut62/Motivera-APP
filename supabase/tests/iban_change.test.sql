-- The employee asks to change their IBAN, a payroll editor decides (doc §4). Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000032a0', 'ib-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000032a1', 'ib-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000032b0', 'ib-other@example.invalid');
select create_tenant_with_owner('Deneme Tekstil', 'ib-test-a', '00000000-0000-4000-a000-0000000032a0');
select create_tenant_with_owner('Başka Tekstil', 'ib-test-b', '00000000-0000-4000-a000-0000000032b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000032a1' from public.tenants where slug = 'ib-test-a';
create function pg_temp.tid() returns uuid language sql as $$ select id from public.tenants where slug = 'ib-test-a' $$;
update public.tenants set payroll_data_enabled = true where id = pg_temp.tid();
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000032a1', id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000032a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000032a1'),
  ('50000000-0000-4000-a000-0000000032a1', 'A2', 'Ece', 'Aksoy', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000032a0');
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.stored() returns text language sql security definer as $$
  select private.unseal(s.tenant_id, s.iban) from private.employee_secure s where s.tenant_id = pg_temp.tid()
$$;
create function pg_temp.req() returns uuid language sql security definer as $$
  select id from private.iban_requests where tenant_id = pg_temp.tid() and status = 'pending'
$$;
create function pg_temp.kept() returns int language sql security definer as $$
  select count(*)::int from private.iban_requests where tenant_id = pg_temp.tid() and iban is not null
$$;
grant execute on all functions in schema pg_temp to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000032a1');
select throws_ok($$select public.request_iban_change(pg_temp.tid(), 'TR000000000000000000000000')$$, '22023', null, 'a wrong IBAN is refused');
select lives_ok($$select public.request_iban_change(pg_temp.tid(), 'TR33 0006 1005 1978 6457 8413 26')$$, 'the person asks');
select lives_ok($$select public.request_iban_change(pg_temp.tid(), 'TR330006100519786457841326')$$, 'and asks again');
select is(pg_temp.kept(), 1, 'only the waiting value is kept');
select is(public.my_iban(pg_temp.tid()) -> 'request' ->> 'iban', '1326', 'they see its last digits');
select is((select count(*)::int from public.iban_requests(pg_temp.tid())), 0, 'they cannot list or decide');
select throws_ok($$select public.decide_iban_change(pg_temp.req(), true)$$, '42501', null, 'nor approve their own');

select pg_temp.as_user('00000000-0000-4000-a000-0000000032b0');
select throws_ok($$select public.reveal_iban_request(pg_temp.req())$$, '42501', null, 'another firm cannot open it');
select throws_ok($$select public.request_iban_change(pg_temp.tid(), 'TR330006100519786457841326')$$, '42501', null, 'nor ask here');

select pg_temp.as_user('00000000-0000-4000-a000-0000000032a0');
select is((select masked from public.iban_requests(pg_temp.tid())), 'TR33 **** 1326', 'the payroll editor sees it masked');
select is(public.reveal_iban_request(pg_temp.req()), 'TR330006100519786457841326', 'and opens it');
select throws_ok($$select public.decide_iban_change(pg_temp.req(), false, ' ')$$, '22023', null, 'a refusal needs a reason');
select lives_ok($$select public.decide_iban_change(pg_temp.req(), true)$$, 'approved');
select is(pg_temp.stored(), 'TR330006100519786457841326', 'the card has the new IBAN');
select is(pg_temp.kept(), 0, 'the request keeps no value');
reset role;
select is((select string_agg(distinct e.employee_no, ',') from public.notifications n join public.employees e on e.id = n.employee_id
  where n.tenant_id = pg_temp.tid() and n.kind = 'iban_requested'), 'A2', 'only the payroll editor is asked');
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid() and kind = 'iban_requested'), 1,
  'once, though they asked twice');
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid() and kind = 'iban_decided'), 1, 'the person is told');
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid() and table_name = 'employee_secure'
  and new_data::text like '%TR33%'), 0, 'the value is not in the audit log');

update public.tenants set payroll_data_enabled = false where id = pg_temp.tid();
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000032a1');
select throws_ok($$select public.request_iban_change(pg_temp.tid(), 'TR330006100519786457841326')$$, '42501', null, 'closed with the pay switch');
reset role;

update public.tenants set status = 'anonymized' where id = pg_temp.tid();
select is((select count(*)::int from private.iban_requests r join public.tenants t on t.id = r.tenant_id
  where t.slug = 'ib-test-a'), 0, 'anonymizing the firm removes the requests');

select * from finish();
rollback;
