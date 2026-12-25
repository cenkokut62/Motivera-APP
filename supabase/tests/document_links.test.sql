-- Card files linked to certificates and file fields (doc §4). Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000031a0', 'dl-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000031b0', 'dl-other@example.invalid');
select create_tenant_with_owner('Deneme Yapı', 'dl-test-a', '00000000-0000-4000-a000-0000000031a0');
select create_tenant_with_owner('Başka Yapı', 'dl-test-b', '00000000-0000-4000-a000-0000000031b0');
create function pg_temp.tid(s text default 'dl-test-a') returns uuid language sql as $$ select id from public.tenants where slug = s $$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000031a1', id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('50000000-0000-4000-a000-0000000031a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite'),
  ('50000000-0000-4000-a000-0000000031a1', 'A2', 'Selin', 'Koç', date '2025-01-01', 'indefinite');
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
insert into public.employee_certificates (id, employee_id, name) values
  ('70000000-0000-4000-a000-000000003101', pg_temp.emp('A1'), 'Forklift'),
  ('70000000-0000-4000-a000-000000003102', pg_temp.emp('A2'), 'İlk yardım');
insert into public.custom_fields (id, tenant_id, label, kind, listable) values
  ('60000000-0000-4000-a000-000000003101', pg_temp.tid(), 'Adli sicil', 'file', false),
  ('60000000-0000-4000-a000-000000003102', pg_temp.tid(), 'Beden', 'text', false),
  ('60000000-0000-4000-a000-000000003103', pg_temp.tid('dl-test-b'), 'Belge', 'file', false);
select throws_ok($$insert into public.custom_fields (tenant_id, label, kind) values (pg_temp.tid(), 'Listede', 'file')$$,
  '23514', null, 'a file field is not a list column');
select throws_ok($$update public.employees set custom = '{"60000000-0000-4000-a000-000000003101": "x"}' where id = pg_temp.emp('A1')$$,
  '23514', null, 'and holds no value on the card');

create function pg_temp.doc(p_cert uuid, p_field uuid) returns uuid language sql as $$
  insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes, certificate_id, custom_field_id)
  values (pg_temp.tid(), pg_temp.emp('A1'), 'Belge',
    pg_temp.tid() || '/' || pg_temp.emp('A1') || '/' || gen_random_uuid() || '.pdf', 'application/pdf', 10, p_cert, p_field)
  returning id
$$;
select lives_ok($$select pg_temp.doc('70000000-0000-4000-a000-000000003101', null)$$, 'linked to the own certificate');
select lives_ok($$select pg_temp.doc(null, '60000000-0000-4000-a000-000000003101')$$, 'linked to a file field');
select throws_ok($$select pg_temp.doc('70000000-0000-4000-a000-000000003102', null)$$, '23503', null, 'not to another person''s certificate');
select throws_ok($$select pg_temp.doc(null, '60000000-0000-4000-a000-000000003102')$$, '23514', null, 'not to a text field');
select throws_ok($$select pg_temp.doc(null, '60000000-0000-4000-a000-000000003103')$$, '23503', null, 'not to another firm''s field');
delete from public.employee_certificates where id = '70000000-0000-4000-a000-000000003101';
delete from public.custom_fields where id = '60000000-0000-4000-a000-000000003101';
select is((select count(*)::int from public.employee_documents where employee_id = pg_temp.emp('A1')
  and certificate_id is null and custom_field_id is null), 2, 'the files stay when the link''s target goes');

select * from finish();
rollback;
