-- Company documents (library): versions, acks, storage policies. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000043a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000043b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'dc-test-a', '00000000-0000-4000-a000-0000000043a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'dc-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'dc-test-b', '00000000-0000-4000-a000-0000000043b0');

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
select '50000000-0000-4000-a000-0000000043a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('dc-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000043a2', (select id from public.departments where tenant_id = pg_temp.tid('dc-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000043a1'),
  ('50000000-0000-4000-a000-0000000043a3', (select id from public.departments where tenant_id = pg_temp.tid('dc-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000043a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('dc-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000043a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('dc-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000043a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000043a1'),
  ('50000000-0000-4000-a000-0000000043a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000043a2'),
  ('50000000-0000-4000-a000-0000000043a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000043a3'),
  ('50000000-0000-4000-a000-0000000043a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000043a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (d1 uuid, p1 text, p2 text, n int, p3 text, src text);
grant all on ctx to public;
insert into ctx default values;
update ctx set p1 = pg_temp.tid('dc-test-a')::text || '/' || gen_random_uuid()::text || '.pdf',
  p2 = pg_temp.tid('dc-test-a')::text || '/' || gen_random_uuid()::text || '.pdf';
insert into storage.objects (bucket_id, name, owner) select 'library', p1, null from ctx;
update ctx set p3 = pg_temp.tid('dc-test-a')::text || '/' || gen_random_uuid()::text || '.pdf',
  src = pg_temp.tid('dc-test-a')::text || '/' || gen_random_uuid()::text || '.json';
insert into storage.objects (bucket_id, name, owner) select 'library', src, null from ctx;
insert into storage.objects (bucket_id, name, owner) select 'library', pg_temp.tid('dc-test-b')::text || '/' || gen_random_uuid()::text || '.pdf', null;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select throws_ok($$select public.add_document(pg_temp.tid('dc-test-a'), 'T', null, null, true, null, (select p1 from ctx), 'a.pdf', 100)$$, '42501', null, 'staff cannot add documents');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select throws_ok($$select public.add_document(pg_temp.tid('dc-test-a'), 'T', null, null, true, null, pg_temp.tid('dc-test-b')::text || '/' || gen_random_uuid()::text || '.pdf', 'a.pdf', 100)$$, '22023', null, 'a path of another firm is refused');
update ctx set d1 = public.add_document(pg_temp.tid('dc-test-a'), 'İş Sağlığı El Kitabı', 'El kitabı', null, true, null, (select p1 from ctx), 'el-kitabi.pdf', 2048);
select ok((select d1 from ctx) is not null, 'a manager adds a document');
reset role;
select is((select count(*)::int from public.notifications where kind = 'document_ack' and data ->> 'document_id' = (select d1::text from ctx)), 4, 'every active person with an account is notified');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dc-test-a')) where acked_at is null and requires_ack), 1, 'the person sees it, unconfirmed');
select is((select count(*)::int from storage.objects where bucket_id = 'library'), 1, 'the person reads the firm files, not another firm''s');
select public.ack_document((select d1 from ctx));
select is((select count(*)::int from public.my_documents(pg_temp.tid('dc-test-a')) where acked_at is not null), 1, 'the confirmation is recorded');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select public.add_document_version((select d1 from ctx), (select p2 from ctx), 'el-kitabi-v2.pdf', 3000, 'Madde 4 güncellendi');
select is((select acked::int from public.list_documents(pg_temp.tid('dc-test-a')) where id = (select d1 from ctx)), 0, 'a new version needs a new confirmation');
select is((select count(*)::int from public.document_report((select d1 from ctx)) where acked_at is null), 4, 'the report lists who has not confirmed');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select throws_ok($$select public.ack_document((select d1 from ctx), 1)$$, '55000', null, 'the version read is no longer current: refused');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dc-test-a')) where acked_at is not null), 0, 'and nothing is recorded');
select public.ack_document((select d1 from ctx), 2);
select is((select count(*)::int from public.my_documents(pg_temp.tid('dc-test-a')) where acked_at is not null), 1, 'the current version is confirmed');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043b0');
select throws_ok($$select public.ack_document((select d1 from ctx), 2)$$, '42501', null, 'another firm cannot confirm it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043b0');
select throws_ok($$select * from public.list_documents(pg_temp.tid('dc-test-a'))$$, '42501', null, 'another firm sees nothing');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');

-- Written in the panel's editor: the PDF is what people read, the editable content stays with the managers.
select throws_ok($$select public.add_document_version((select d1 from ctx), (select p3 from ctx), 'x.pdf', 10, null, '11111111-1111-4111-a111-111111111111/' || gen_random_uuid()::text || '.json')$$, '23514', null, 'content of another firm is refused');
select throws_ok($$select public.add_document_version((select d1 from ctx), (select src from ctx), 'x.pdf', 10, null)$$, '23514', null, 'the editor content cannot be published as the file');
select public.add_document_version((select d1 from ctx), (select p3 from ctx), 'el-kitabi-v3.pdf', 3000, null, (select src from ctx));
select is((select source_path from public.list_documents(pg_temp.tid('dc-test-a')) where id = (select d1 from ctx)), (select src from ctx), 'the list names the content of the current version');
select is((select count(*)::int from storage.objects where bucket_id = 'library' and name = (select src from ctx)), 1, 'a manager opens the content');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from storage.objects where bucket_id = 'library' and name like '%.json'), 0, 'a reader of the document does not');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043b0');
select is((select count(*)::int from storage.objects where bucket_id = 'library' and name = (select src from ctx)), 0, 'nor does another firm');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select public.archive_document((select d1 from ctx));
select throws_ok($$select public.add_document_version((select d1 from ctx), (select p2 from ctx), 'x.pdf', 10, null)$$, '22023', null, 'no version for an archived document');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dc-test-a'))), 0, 'an archived document leaves the library');
select throws_ok($$select public.ack_document((select d1 from ctx))$$, '42501', null, 'an archived document cannot be confirmed');
reset role;

select * from finish();
rollback;
