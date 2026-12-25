-- Personnel documents (D1). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000026a0', 'dc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a1', 'dc-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a2', 'dc-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000026a3', 'dc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000026b0', 'dc-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'dc-test-a', '00000000-0000-4000-a000-0000000026a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'dc-test-a' and u.email in ('dc-gm@example.invalid', 'dc-mgr@example.invalid', 'dc-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'dc-test-b', '00000000-0000-4000-a000-0000000026b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('dc-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('dc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('dc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000026a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('dc-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000026a2', (select id from public.departments where tenant_id = pg_temp.tid('dc-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000026a1'),
  ('50000000-0000-4000-a000-0000000026a3', (select id from public.departments where tenant_id = pg_temp.tid('dc-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000026a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000026a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000026a1'),
  ('50000000-0000-4000-a000-0000000026a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000026a2'),
  ('50000000-0000-4000-a000-0000000026a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000026a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create function pg_temp.path(emp text, n int) returns text language sql as $$
  select pg_temp.tid('dc-test-a') || '/' || pg_temp.emp(emp) || '/00000000-0000-4000-a000-0000000026c' || n || '.pdf'
$$;
grant execute on function pg_temp.path(text, int) to public;
create function pg_temp.doc(emp text, n int, mime text default 'application/pdf') returns void language sql as $$
  insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes)
  values (pg_temp.tid('dc-test-a'), pg_temp.emp(emp), 'Kimlik', pg_temp.path(emp, n), mime, 1000)
$$;
grant execute on function pg_temp.doc(text, int, text) to public;

select is(private.document_employee('../x.pdf'), null, 'odd paths belong to no employee');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
select lives_ok($$select pg_temp.doc('ST', 1)$$, 'the owner adds a document for a person');
select lives_ok($$select pg_temp.doc('MD', 2)$$, 'and for another');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('documents', pg_temp.path('ST', 1), '00000000-0000-4000-a000-0000000026a0')$$, 'the owner uploads a file');
select throws_ok($$select pg_temp.doc('ST', 3, 'text/html')$$, '23514', null, 'only PDF and images');
select throws_ok($$insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes)
  values (pg_temp.tid('dc-test-a'), pg_temp.emp('ST'), 'Kimlik', pg_temp.path('MD', 4), 'application/pdf', 1000)$$, '23514', null, 'the path must be the person''s own');

-- the employee reads only their own
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a3');
select is((select count(*)::int from public.employee_documents), 1, 'staff sees only their own document');
select is((select count(*)::int from storage.objects where bucket_id = 'documents'), 1, 'and their own file');
select throws_ok($$select pg_temp.doc('ST', 5)$$, '42501', null, 'staff cannot add one');
select lives_ok($$delete from public.employee_documents$$, 'a delete by staff is allowed to run');
reset role;
select is((select count(*)::int from public.employee_documents where tenant_id = pg_temp.tid('dc-test-a')), 2, 'but removes nothing');

-- another firm
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000026b0');
select ok(not exists (select 1 from public.employee_documents) and not exists (select 1 from storage.objects where bucket_id = 'documents'),
  'another firm reads nothing');

-- the owner deletes
select pg_temp.as_user('00000000-0000-4000-a000-0000000026a0');
delete from public.employee_documents where file_path = pg_temp.path('MD', 2);
select is((select count(*)::int from public.employee_documents), 1, 'the owner deletes a document');
reset role;

select * from finish();
rollback;
