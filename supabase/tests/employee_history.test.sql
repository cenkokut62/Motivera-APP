-- Dated history of position, department and organization (doc §4). Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000029a0', 'hi-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000029a1', 'hi-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000029b0', 'hi-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Lojistik', 'hi-test-a', '00000000-0000-4000-a000-0000000029a0');
select create_tenant_with_owner('Başka Firma', 'hi-test-b', '00000000-0000-4000-a000-0000000029b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000029a1' from public.tenants where slug = 'hi-test-a';

create function pg_temp.tid() returns uuid language sql as $$ select id from public.tenants where slug = 'hi-test-a' $$;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.hist(no text) returns text language sql as $$
  select string_agg(department_name || '/' || position_name, ',' order by valid_from)
  from public.employee_history where employee_id = pg_temp.emp(no)
$$;
create function pg_temp.row_id(no text, n int) returns uuid language sql as $$
  select id from public.employee_history where employee_id = pg_temp.emp(no) order by valid_from offset n limit 1
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on all functions in schema pg_temp to public;
create temp table today as select (now() at time zone 'Europe/Istanbul')::date as d;
grant select on today to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, n from public.organizations, unnest(array['Satış', 'Depo']) n where tenant_id = pg_temp.tid() and name = 'Merkez';
insert into public.positions (id, department_id, name)
select p.id::uuid, d.id, p.name from (values
  ('50000000-0000-4000-a000-0000000029a1', 'Satış', 'Uzman'),
  ('50000000-0000-4000-a000-0000000029a2', 'Satış', 'Temsilci'),
  ('50000000-0000-4000-a000-0000000029a3', 'Depo', 'Sorumlu')) p (id, dep, name)
join public.departments d on d.name = p.dep and d.tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000029a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000029a1'),
  ('50000000-0000-4000-a000-0000000029a2', 'A2', 'Selin', 'Koç', date '2025-03-01', 'indefinite', null);

select is((select count(*)::int from public.employee_history where tenant_id = pg_temp.tid()), 2, 'one row per new card');
select is((select valid_from from public.employee_history where employee_id = pg_temp.emp('A1')), date '2025-01-01', 'starts at the hire date');
update public.employees set hire_date = date '2025-02-01' where id = pg_temp.emp('A1');
select is((select valid_from from public.employee_history where employee_id = pg_temp.emp('A1')), date '2025-02-01', 'a corrected hire date moves it');

update public.employees set position_id = '50000000-0000-4000-a000-0000000029a3' where id = pg_temp.emp('A1');
select is(pg_temp.hist('A1'), 'Satış/Uzman,Depo/Sorumlu', 'a new position adds a row');
update public.employees set position_id = '50000000-0000-4000-a000-0000000029a2' where id = pg_temp.emp('A1');
select is(pg_temp.hist('A1'), 'Satış/Uzman,Satış/Temsilci', 'a second change the same day corrects that row');
update public.employees set position_id = '50000000-0000-4000-a000-0000000029a1' where id = pg_temp.emp('A1');
select is(pg_temp.hist('A1'), 'Satış/Uzman', 'moved back the same day: no row');
update public.employees set position_id = '50000000-0000-4000-a000-0000000029a3' where id = pg_temp.emp('A1');

update public.positions set department_id = (select id from public.departments where tenant_id = pg_temp.tid() and name = 'Depo')
where id = '50000000-0000-4000-a000-0000000029a2';
select is(pg_temp.hist('A2'), 'Satış/Temsilci,Depo/Temsilci', 'moving a position records its people');
update public.positions set name = 'Satış Temsilcisi' where id = '50000000-0000-4000-a000-0000000029a2';
select is(pg_temp.hist('A2'), 'Satış/Temsilci,Depo/Temsilci', 'a rename rewrites nothing');
select lives_ok($$delete from public.positions where id = '50000000-0000-4000-a000-0000000029a1'$$, 'a former position can be deleted');
select is(pg_temp.hist('A1'), 'Satış/Uzman,Depo/Sorumlu', 'and its name stays');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a0');
select is((select count(*)::int from public.employee_history where tenant_id = pg_temp.tid()), 4, 'the owner reads them');
select throws_ok($$update public.employee_history set position_name = 'x'$$, '42501', null, 'nobody writes directly');
select lives_ok($$select public.set_history_date(pg_temp.row_id('A1', 1), date '2025-06-01')$$, 'the start date is corrected');
select throws_ok($$select public.set_history_date(pg_temp.row_id('A1', 1), date '2025-02-01')$$, '22023', null, 'not onto the earlier row');
select throws_ok($$select public.set_history_date(pg_temp.row_id('A1', 0), date '2025-07-01')$$, '22023', null, 'not past the later row');
select throws_ok($$select public.set_history_date(pg_temp.row_id('A1', 0), date '2025-01-15')$$, '22023', null, 'not before hiring');
select throws_ok($$select public.set_history_date(pg_temp.row_id('A1', 1), (select d + 1 from today))$$, '22023', null, 'not in the future');
select is((select count(*)::int from public.audit_log where table_name = 'employee_history' and tenant_id = pg_temp.tid()), 1, 'the correction is audited');
-- The export asks for a fresh password sign-in.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000029a0', 'role', 'authenticated',
  'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, true);
select ok((select public.export_tenant_data(pg_temp.tid()) -> 'history' is not null), 'in the data copy');

select pg_temp.as_user('00000000-0000-4000-a000-0000000029a1');
select is((select count(*)::int from public.employee_history), 0, 'no permission, no history');
select throws_ok($$select public.set_history_date(pg_temp.row_id('A1', 1), date '2025-06-02')$$, '42501', null, 'and no correction');
select pg_temp.as_user('00000000-0000-4000-a000-0000000029b0');
select is((select count(*)::int from public.employee_history where tenant_id = pg_temp.tid()), 0, 'another firm reads nothing');
create temp table other as select 1;
reset role;
create temp table rid as select pg_temp.row_id('A1', 1) as id;
grant select on rid to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029b0');
select throws_ok($$select public.set_history_date((select id from rid), date '2025-06-02')$$, '42501', null, 'nor corrects');
reset role;

-- A role limited to one department loses the person, history included, once they move out.
insert into public.roles (tenant_id, name) values (pg_temp.tid(), 'Satış İK');
insert into public.role_permissions (role_id, tenant_id, permission_key)
select id, tenant_id, 'employees.view' from public.roles where tenant_id = pg_temp.tid() and name = 'Satış İK';
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
select pg_temp.tid(), '00000000-0000-4000-a000-0000000029a1', r.id, 'department', d.id
from public.roles r, public.departments d
where r.tenant_id = pg_temp.tid() and r.name = 'Satış İK' and d.tenant_id = pg_temp.tid() and d.name = 'Satış';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000029a4', id, 'Danışman' from public.departments where tenant_id = pg_temp.tid() and name = 'Satış';
update public.employees set position_id = '50000000-0000-4000-a000-0000000029a4' where id = pg_temp.emp('A1');
create temp table a1 as select pg_temp.emp('A1') as id;
grant select on a1 to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a1');
select ok((select count(*) > 0 from public.employee_history where employee_id = (select id from a1)), 'in scope: reads the history');
reset role;
update public.employees set position_id = '50000000-0000-4000-a000-0000000029a3' where id = pg_temp.emp('A1');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000029a1');
select is((select count(*)::int from public.employee_history where employee_id = (select id from a1)), 0, 'moved out of scope: reads nothing');
reset role;

select * from finish();
rollback;
