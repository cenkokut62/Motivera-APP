-- Retention: due leavers are listed and anonymised by the owner only.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'rt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'rt-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a2', 'rt-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a3', 'rt-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'rt-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'rt-test-a', '00000000-0000-4000-a000-0000000046a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rt-test-a' and u.email in ('rt-gm@example.invalid', 'rt-mgr@example.invalid', 'rt-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'rt-test-b', '00000000-0000-4000-a000-0000000046b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('rt-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('rt-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('rt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('rt-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000046a2', (select id from public.departments where tenant_id = pg_temp.tid('rt-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a3', (select id from public.departments where tenant_id = pg_temp.tid('rt-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000046a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000046a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a2'),
  ('50000000-0000-4000-a000-0000000046a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000046a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

update public.tenants set employee_retention_years = 1 where slug = 'rt-test-a';
update public.employees set status = 'left', leave_date = date '2025-03-01', leave_reason = '03' where employee_no = 'ST';
select set_config('motivera.tenant', pg_temp.tid('rt-test-a')::text, true),
  set_config('motivera.st', pg_temp.emp('ST')::text, true), set_config('motivera.gm', pg_temp.emp('GM')::text, true);
insert into public.leave_entries (tenant_id, employee_id, kind, days)
select tenant_id, id, 'opening', 3 from public.employees where employee_no = 'ST' and tenant_id = pg_temp.tid('rt-test-a');

insert into private.perf_periods (id, tenant_id, name, goal_weight)
values ('60000000-0000-4000-a000-0000000046a1', pg_temp.tid('rt-test-a'), '2025', 100);
insert into private.perf_participants (period_id, tenant_id, employee_id, manager_employee_id)
values ('60000000-0000-4000-a000-0000000046a1', pg_temp.tid('rt-test-a'), pg_temp.emp('ST'), pg_temp.emp('MD'));
insert into private.perf_reviews (tenant_id, period_id, employee_id, author_employee_id, kind, scores, comment)
values (pg_temp.tid('rt-test-a'), '60000000-0000-4000-a000-0000000046a1', pg_temp.emp('ST'), pg_temp.emp('MD'), 'manager', '{}', 'yorum');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a1');
select throws_ok($$select public.retention_due(current_setting('motivera.tenant')::uuid)$$, '42501', null, 'only the owner lists');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046b0');
select throws_ok($$select public.anonymize_employee(current_setting('motivera.st')::uuid)$$, '42501', null, 'another firm cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
select is((select string_agg(employee_no, ',') from public.retention_due(current_setting('motivera.tenant')::uuid)), 'ST', 'the leaver is due');
select throws_ok($$select public.anonymize_employee(current_setting('motivera.gm')::uuid)$$, '22023', null, 'a working person is not');
select lives_ok($$select public.anonymize_employee(current_setting('motivera.st')::uuid)$$, 'the owner anonymises');
select is((select count(*)::int from public.retention_due(current_setting('motivera.tenant')::uuid)), 0, 'and it leaves the list');
reset role;
select is((select first_name || ' ' || last_name from public.employees where id = current_setting('motivera.st')::uuid), 'Anonim Çalışan', 'no name stays');
select is((select count(*)::int from public.leave_entries where employee_id = current_setting('motivera.st')::uuid)
  + (select count(*)::int from public.employee_personal where employee_id = current_setting('motivera.st')::uuid), 0, 'no records stay');
select is((select count(*)::int from auth.users where id = '00000000-0000-4000-a000-0000000046a3'), 0, 'the account goes');

select is((select count(*)::int from private.perf_participants where employee_id = current_setting('motivera.st')::uuid)
  + (select count(*)::int from private.perf_reviews where employee_id = current_setting('motivera.st')::uuid), 0, 'reviews go too');
-- The cleanup above deletes by the first column of each key: it must be the person, never the firm.
select is((select count(*)::int from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
  where c.contype = 'f' and c.confrelid = 'public.employees'::regclass and a.attname = 'tenant_id'), 0,
  'every key to a card starts with the person');

select * from finish();
rollback;
