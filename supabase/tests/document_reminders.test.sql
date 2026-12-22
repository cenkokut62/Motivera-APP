-- Company documents: expiry and unconfirmed reminders. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000044a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000044b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'dr-test-a', '00000000-0000-4000-a000-0000000044a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'dr-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'dr-test-b', '00000000-0000-4000-a000-0000000044b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('dr-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('dr-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('dr-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000044a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('dr-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000044a2', (select id from public.departments where tenant_id = pg_temp.tid('dr-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000044a1'),
  ('50000000-0000-4000-a000-0000000044a3', (select id from public.departments where tenant_id = pg_temp.tid('dr-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000044a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('dr-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000044a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('dr-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000044a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000044a1'),
  ('50000000-0000-4000-a000-0000000044a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000044a2'),
  ('50000000-0000-4000-a000-0000000044a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a3'),
  ('50000000-0000-4000-a000-0000000044a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000044a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (d1 uuid, d2 uuid, n int);
grant all on ctx to public;
insert into ctx default values;
-- the manager role: a role with documents.manage assigned to the person with card MD
insert into public.roles (tenant_id, name) values (pg_temp.tid('dr-test-a'), 'Evrak yöneticisi');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'documents.manage' from public.roles where tenant_id = pg_temp.tid('dr-test-a') and name = 'Evrak yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000044a2', id from public.roles where tenant_id = pg_temp.tid('dr-test-a') and name = 'Evrak yöneticisi';
insert into public.company_documents (id, tenant_id, title, requires_ack, valid_until)
  values ('00000000-0000-4000-a000-0000000044d1', pg_temp.tid('dr-test-a'), 'Yangın Prosedürü', true, current_date + 10);
insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes, created_at)
  values ('00000000-0000-4000-a000-0000000044d1', pg_temp.tid('dr-test-a'), 1, pg_temp.tid('dr-test-a')::text || '/' || gen_random_uuid()::text || '.pdf', 'y.pdf', 10, now() - interval '4 days');
update ctx set d1 = '00000000-0000-4000-a000-0000000044d1';

select is(private.run_document_reminders() >= 2, true, 'the run does work');
select is((select count(*)::int from public.notifications where kind = 'document_expiring' and data ->> 'document_id' = (select d1::text from ctx)), 1, 'one manager is told about the coming expiry');
select is((select employee_id from public.notifications where kind = 'document_expiring' and data ->> 'document_id' = (select d1::text from ctx)), pg_temp.emp('MD'), 'and it is the person holding the permission');
select is((select count(*)::int from public.notifications where kind = 'document_reminder' and data ->> 'document_id' = (select d1::text from ctx)), 4, 'everyone unconfirmed gets a reminder');
select private.run_document_reminders();
select is((select count(*)::int from public.notifications where kind = 'document_expiring' and data ->> 'document_id' = (select d1::text from ctx)), 1, 'the expiry notice is not repeated the same day');
select is((select count(*)::int from public.notifications where kind = 'document_reminder' and data ->> 'document_id' = (select d1::text from ctx)), 4, 'nor the reminder within a week');
update public.company_documents set valid_until = current_date - 1 where id = (select d1 from ctx);
select private.run_document_reminders();
select is((select count(*)::int from public.notifications where kind = 'document_expiring' and data ->> 'document_id' = (select d1::text from ctx)), 2, 'a second notice when it has expired');
update public.company_documents set last_reminded_at = now() - interval '8 days', reminder_count = 3 where id = (select d1 from ctx);
select private.run_document_reminders();
select is((select count(*)::int from public.notifications where kind = 'document_reminder' and data ->> 'document_id' = (select d1::text from ctx)), 4, 'at most three reminders per version');

select * from finish();
rollback;
