-- Documents redesign: report departments, version note, manual reminder, 30-day figures. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'dt-test-a', '00000000-0000-4000-a000-0000000045a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'dt-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'dt-test-b', '00000000-0000-4000-a000-0000000045b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('dt-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('dt-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('dt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('dt-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000045a2', (select id from public.departments where tenant_id = pg_temp.tid('dt-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a3', (select id from public.departments where tenant_id = pg_temp.tid('dt-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('dt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('dt-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000045a3'),
  ('50000000-0000-4000-a000-0000000045a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (p1 text, p2 text, d1 uuid);
grant all on ctx to public;
insert into ctx select pg_temp.tid('dt-test-a')::text || '/' || gen_random_uuid()::text || '.pdf',
  pg_temp.tid('dt-test-a')::text || '/' || gen_random_uuid()::text || '.pdf';
insert into storage.objects (bucket_id, name, owner) select 'library', p1, null from ctx;
insert into storage.objects (bucket_id, name, owner) select 'library', p2, null from ctx;
create function pg_temp.reminded() returns text language sql as $$
  select coalesce(string_agg(e.employee_no, ',' order by e.employee_no), '') from public.notifications n
  join public.employees e on e.id = n.employee_id
  where n.kind = 'document_reminder' and n.data ->> 'document_id' = (select d1::text from ctx)
$$;
grant execute on function pg_temp.reminded() to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
update ctx set d1 = public.add_document(pg_temp.tid('dt-test-a'), 'El Kitabı', null, null, true, null, (select p1 from ctx), 'a.pdf', 100);
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select public.ack_document((select d1 from ctx), 1);
reset role;
-- Version 1 and its one confirmation are 40 days old; everybody had a card by then.
update public.document_versions set created_at = now() - interval '40 days' where document_id = (select d1 from ctx);
update public.document_acks set acked_at = now() - interval '39 days' where document_id = (select d1 from ctx);
update public.employees set created_at = now() - interval '90 days' where tenant_id = pg_temp.tid('dt-test-a');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select is((select acked || '/' || expected || ' ' || acked_before || '/' || expected_before || ' ' || added from public.document_stats(pg_temp.tid('dt-test-a'))), '1/4 1/4 1', 'figures now and 30 days ago');
select public.add_document_version((select d1 from ctx), (select p2 from ctx), 'b.pdf', 100, 'Toplanma alanı değişti');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select is((select note from public.my_documents(pg_temp.tid('dt-test-a')) where id = (select d1 from ctx)), 'Toplanma alanı değişti', 'the reader gets the version note');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select is((select acked || '/' || expected || ' ' || acked_before || '/' || expected_before from public.document_stats(pg_temp.tid('dt-test-a'))), '0/4 1/4', 'a new version starts again; the old figure stands');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select public.ack_document((select d1 from ctx), 2);
select throws_ok($$select public.remind_document((select d1 from ctx))$$, '42501', null, 'staff cannot remind');
select throws_ok($$select * from public.document_stats(pg_temp.tid('dt-test-a'))$$, '42501', null, 'nor read the figures');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045b0');
select throws_ok($$select public.remind_document((select d1 from ctx))$$, '42501', null, 'another firm cannot remind');
select throws_ok($$select * from public.document_report((select d1 from ctx))$$, '42501', null, 'nor read the report');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select is((select department from public.document_report((select d1 from ctx)) where full_name = 'Ayşe Kaya'), 'Üretim', 'the report carries the department');
select is(public.remind_document((select d1 from ctx)), 3, 'three people have not confirmed');
reset role;
select is(pg_temp.reminded(), 'GM,MD,PR', 'only they are reminded');
select is((select reminder_count::int from public.company_documents where id = (select d1 from ctx)), 0, 'the daily job keeps its three reminders');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select throws_ok($$select public.remind_document((select d1 from ctx))$$, '22023', null, 'once a day');
select public.archive_document((select d1 from ctx));
select throws_ok($$select public.remind_document((select d1 from ctx))$$, '22023', null, 'an archived document is refused');
reset role;

select * from finish();
rollback;
