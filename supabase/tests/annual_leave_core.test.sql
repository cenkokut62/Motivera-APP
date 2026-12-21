-- Annual leave core (F4.1). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000032a0', 'lv-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000032a1', 'lv-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000032a2', 'lv-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000032a3', 'lv-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000032b0', 'lv-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'lv-test-a', '00000000-0000-4000-a000-0000000032a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'lv-test-a' and u.email in ('lv-gm@example.invalid', 'lv-mgr@example.invalid', 'lv-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'lv-test-b', '00000000-0000-4000-a000-0000000032b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('lv-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('lv-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('lv-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000032a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('lv-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000032a2', (select id from public.departments where tenant_id = pg_temp.tid('lv-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000032a1'),
  ('50000000-0000-4000-a000-0000000032a3', (select id from public.departments where tenant_id = pg_temp.tid('lv-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000032a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000032a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000032a1'),
  ('50000000-0000-4000-a000-0000000032a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000032a2'),
  ('50000000-0000-4000-a000-0000000032a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000032a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;




create temp table ctx (run uuid);
grant all on ctx to public;

-- ST: hired 6 years and a day ago; MD: a minor at the first anniversary
update public.employees set hire_date = current_date - interval '6 years 1 day' where id = pg_temp.emp('ST');
update public.employees set hire_date = current_date - interval '1 year 1 day' where id = pg_temp.emp('MD');
insert into public.employee_personal (employee_id, tenant_id, mobile_phone, birth_date)
values (pg_temp.emp('MD'), pg_temp.tid('lv-test-a'), '+905550003200', current_date - interval '17 years')
on conflict (employee_id) do update set birth_date = excluded.birth_date;

select is((select balance from private.employee_leave(pg_temp.emp('ST'))), 90.0, '5 x 14 + 20 days earned in six years');
select is((select balance from private.employee_leave(pg_temp.emp('MD'))), 20.0, 'a minor gets at least 20 days');
select is((select annual_days from private.employee_leave(pg_temp.emp('ST'))), 20.0, 'the next anniversary earns 20');
select ok((select next_accrual_on from private.employee_leave(pg_temp.emp('ST'))) > current_date, 'and it is in the future');

-- the opening balance replaces what came before
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000032a0');
insert into public.leave_entries (tenant_id, employee_id, kind, days, on_date)
values (pg_temp.tid('lv-test-a'), pg_temp.emp('ST'), 'opening', 12, current_date);
insert into public.leave_entries (tenant_id, employee_id, kind, days, note)
values (pg_temp.tid('lv-test-a'), pg_temp.emp('ST'), 'adjust', -2, 'düzeltme');
select is((select balance from public.employee_leave(pg_temp.emp('ST'))), 10.0, 'opening 12, adjusted -2');
select throws_ok($$insert into public.leave_entries (tenant_id, employee_id, kind, days, on_date)
  values (pg_temp.tid('lv-test-a'), pg_temp.emp('ST'), 'opening', 5, current_date)$$, '23505', null, 'only one opening balance');
select throws_ok($$insert into public.leave_entries (tenant_id, employee_id, kind, days)
  values (pg_temp.tid('lv-test-a'), pg_temp.emp('ST'), 'used', -1)$$, '42501', null, 'people cannot write usage');
reset role;

-- the engine writes usage against a run
insert into public.flows (tenant_id, name) values (pg_temp.tid('lv-test-a'), 'İzin');
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select pg_temp.tid('lv-test-a'), id, 'published', 1, '{"start": "son", "nodes": {"son": {"type": "end", "outcome": "approved"}}}'::jsonb, now()
from public.flows where name = 'İzin';
insert into ctx values (null);
update ctx set run = private.flow_start((select id from public.flows where name = 'İzin'), pg_temp.emp('ST'), null, '{}');
insert into public.leave_entries (tenant_id, employee_id, kind, days, run_id)
values (pg_temp.tid('lv-test-a'), pg_temp.emp('ST'), 'used', -3, (select run from ctx));
select is((select balance from private.employee_leave(pg_temp.emp('ST'))), 7.0, 'usage lowers the balance');
select is((select used from private.employee_leave(pg_temp.emp('ST'))), 3.0, 'and is counted as used');

-- who sees it
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000032a3');
select is((select balance from public.employee_leave(pg_temp.emp('ST'))), 7.0, 'a person reads their own leave');
select throws_ok($$select * from public.employee_leave(pg_temp.emp('MD'))$$, '42501', null, 'not a colleague''s');
select pg_temp.as_user('00000000-0000-4000-a000-0000000032b0');
select throws_ok($$select * from public.employee_leave(pg_temp.emp('ST'))$$, '42501', null, 'not another firm''s');
reset role;

select * from finish();
rollback;
