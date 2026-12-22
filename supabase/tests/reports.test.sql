-- Reports. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rp-test-a', '00000000-0000-4000-a000-0000000048a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rp-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'rp-test-b', '00000000-0000-4000-a000-0000000048b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('rp-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('rp-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('rp-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000048a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('rp-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000048a2', (select id from public.departments where tenant_id = pg_temp.tid('rp-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a3', (select id from public.departments where tenant_id = pg_temp.tid('rp-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000048a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('rp-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000048a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('rp-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000048a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a2'),
  ('50000000-0000-4000-a000-0000000048a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000048a3'),
  ('50000000-0000-4000-a000-0000000048a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (n int);
grant all on ctx to public;
insert into ctx default values;
-- the manager of the department gets a role with the report permissions
insert into public.roles (tenant_id, name) values (pg_temp.tid('rp-test-a'), 'İK');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select r.id, r.tenant_id, k from public.roles r, unnest(array['employees.view', 'employees.leave.view', 'documents.manage']) k
  where r.tenant_id = pg_temp.tid('rp-test-a') and r.name = 'İK';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000048a1', id from public.roles where tenant_id = pg_temp.tid('rp-test-a') and name = 'İK';
insert into public.company_documents (id, tenant_id, title, requires_ack)
  values ('00000000-0000-4000-a000-0000000048d1', pg_temp.tid('rp-test-a'), 'El Kitabı', true);
insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes)
  values ('00000000-0000-4000-a000-0000000048d1', pg_temp.tid('rp-test-a'), 1, pg_temp.tid('rp-test-a')::text || '/' || gen_random_uuid()::text || '.pdf', 'a.pdf', 10);
insert into public.document_acks (document_id, tenant_id, version, employee_id)
  values ('00000000-0000-4000-a000-0000000048d1', pg_temp.tid('rp-test-a'), 1, pg_temp.emp('ST'));

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a3');
select is((select count(*)::int from public.employee_report(pg_temp.tid('rp-test-a'))), 0, 'staff without the permission gets no rows');
select is((select count(*)::int from public.leave_report(pg_temp.tid('rp-test-a'))), 0, 'and no leave rows');
select throws_ok($$select * from public.document_ack_report(pg_temp.tid('rp-test-a'))$$, '42501', null, 'and no confirmation report');
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a1');
select is((select count(*)::int from public.employee_report(pg_temp.tid('rp-test-a'))), 4, 'a holder sees every person');
select is((select department from public.employee_report(pg_temp.tid('rp-test-a')) where employee_no = 'PR'), 'Üretim', 'with their department');
select is((select count(*)::int from public.leave_report(pg_temp.tid('rp-test-a'))), 4, 'leave report lists active people');
select is((select count(*)::int from public.document_ack_report(pg_temp.tid('rp-test-a')) where acked_at is null), 3, 'the confirmation report shows who is missing');
select pg_temp.as_user('00000000-0000-4000-a000-0000000048b0');
select is((select count(*)::int from public.employee_report(pg_temp.tid('rp-test-a'))), 0, 'another firm sees nothing');
reset role;

select * from finish();
rollback;
