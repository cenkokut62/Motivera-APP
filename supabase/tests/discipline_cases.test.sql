-- The disciplinary process: order of the steps, who may act, penalty only when served. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000034a0', 'dc-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000034a1', 'dc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000034b0', 'dc-other@example.invalid');
select create_tenant_with_owner('Deneme Maden', 'dc-test-a', '00000000-0000-4000-a000-0000000034a0');
select create_tenant_with_owner('Başka Maden', 'dc-test-b', '00000000-0000-4000-a000-0000000034b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000034a1' from public.tenants where slug = 'dc-test-a';
create function pg_temp.d() returns date language sql stable as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'dc-test-a' $$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Saha' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000034a1', id, 'Operatör' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000034a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000034a1'),
  ('50000000-0000-4000-a000-0000000034a1', 'A2', 'Ece', 'Aksoy', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000034a0');
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.cid() returns uuid language sql security definer as $$
  select id from private.discipline_cases where tenant_id = pg_temp.tid() and status <> 'cancelled' order by created_at desc, id limit 1
$$;
create function pg_temp.penalties() returns int language sql security definer as $$
  select count(*)::int from public.employee_discipline where tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.step(s text, v jsonb default '{}') returns void language sql as $$
  select public.discipline_case_step(pg_temp.cid(), s, v)
$$;
grant execute on all functions in schema pg_temp to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a0');
select lives_ok($$select public.open_discipline_case(pg_temp.emp('A1'), pg_temp.d(), 'Baretsiz çalışma tutanağı')$$, 'a case opens');
select throws_ok($$select public.open_discipline_case(pg_temp.emp('A2'), pg_temp.d(), 'x')$$, '42501', null, 'not about oneself');
select is(pg_temp.penalties(), 0, 'an open case is no penalty');
select throws_ok($$select pg_temp.step('decide', '{"text": "x"}')$$, '55000', null, 'no decision before the defence step');
select lives_ok($$select pg_temp.step('request', jsonb_build_object('date', pg_temp.d() + 3))$$, 'defence asked');
select throws_ok($$select pg_temp.step('no_defence')$$, 'P0001', null, 'not given needs the deadline or a refusal');
select lives_ok($$select pg_temp.step('defence', jsonb_build_object('text', 'Bareti unuttum', 'date', pg_temp.d()))$$, 'defence recorded');
select lives_ok($$select pg_temp.step('decide', '{"text": "Yazılı uyarı", "kind": "written_warning"}')$$, 'decided');
select is(pg_temp.penalties(), 0, 'not a penalty before it is served');
select lives_ok($$select pg_temp.step('serve', jsonb_build_object('date', pg_temp.d(), 'method', 'hand'))$$, 'served');
select is(pg_temp.penalties(), 1, 'exactly one penalty');
select throws_ok($$select pg_temp.step('cancel')$$, '55000', null, 'a served case stays');
select is(public.discipline_case_text(pg_temp.cid()) ->> 'defence', 'Bareti unuttum', 'texts open for HR');
select is((select count(*)::int from public.discipline_cases(pg_temp.tid())), 1, 'and it is listed');

select pg_temp.as_user('00000000-0000-4000-a000-0000000034a1');
select is((select count(*)::int from public.discipline_cases(pg_temp.tid())), 0, 'the person concerned sees nothing');
select throws_ok($$select public.discipline_case_text(pg_temp.cid())$$, '42501', null, 'nor opens it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000034b0');
select is((select count(*)::int from public.discipline_cases(pg_temp.tid())), 0, 'another firm sees nothing');
select throws_ok($$select pg_temp.step('cancel')$$, '42501', null, 'nor acts');

-- A decision without a penalty adds no record.
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a0');
select public.open_discipline_case(pg_temp.emp('A1'), pg_temp.d() - 1, 'İkinci tutanak');
reset role;
update private.discipline_cases set created_at = now() + interval '1 second' where tenant_id = pg_temp.tid() and status = 'open';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a0');
select pg_temp.step('request', jsonb_build_object('date', pg_temp.d()));
select pg_temp.step('no_defence', '{"text": "Vermeyeceğini yazılı bildirdi"}');
select pg_temp.step('decide', '{"text": "Ceza gerekmiyor"}');
select lives_ok($$select pg_temp.step('serve', jsonb_build_object('date', pg_temp.d(), 'method', 'hand'))$$, 'served without penalty');
select is(pg_temp.penalties(), 1, 'no record added');

-- The subject holds every key and still cannot touch their own case; a viewer reads but takes no step.
reset role;
insert into private.discipline_cases (tenant_id, employee_id, incident_on, incident, created_at)
values (pg_temp.tid(), pg_temp.emp('A2'), pg_temp.d(), private.seal(pg_temp.tid(), 'Sahibin dosyası'), now() + interval '2 seconds');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a0');
select is((select count(*)::int from public.discipline_cases(pg_temp.tid()) where employee_id = pg_temp.emp('A2')), 0, 'not listed to its subject');
select throws_ok($$select public.discipline_case_text(pg_temp.cid())$$, '42501', null, 'nor opened by them');
select throws_ok($$select pg_temp.step('cancel')$$, '42501', null, 'nor moved by them');
reset role;
delete from private.discipline_cases where employee_id = pg_temp.emp('A2');
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000034a1', pg_temp.tid(), 'Disiplin izleyen');
insert into public.role_permissions (tenant_id, role_id, permission_key) values
  (pg_temp.tid(), '60000000-0000-4000-a000-0000000034a1', 'panel.access'),
  (pg_temp.tid(), '60000000-0000-4000-a000-0000000034a1', 'employees.discipline.view');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000034a1', '60000000-0000-4000-a000-0000000034a1');
update private.discipline_cases set employee_id = pg_temp.emp('A2') where tenant_id = pg_temp.tid();
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000034a1');
select isnt((select count(*)::int from public.discipline_cases(pg_temp.tid())), 0, 'a viewer lists');
select throws_ok($$select pg_temp.step('cancel')$$, '42501', null, 'but takes no step');

reset role;
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid() and table_name = 'discipline_cases'
  and (new_data::text like '%Baret%' or new_data::text like '%uyarı%')), 0, 'no text in the audit log');
update public.tenants set status = 'anonymized' where id = pg_temp.tid();
select is((select count(*)::int from private.discipline_cases c join public.tenants t on t.id = c.tenant_id
  where t.slug = 'dc-test-a'), 0, 'anonymizing the firm removes the cases');

select * from finish();
rollback;
