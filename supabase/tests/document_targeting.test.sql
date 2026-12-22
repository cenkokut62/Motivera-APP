-- Company documents: targeting by department, location and person. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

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








create temp table ctx (d1 uuid, p1 text, p2 text, n int);
grant all on ctx to public;
insert into ctx default values;
alter table ctx add l1 uuid, add dep uuid, add other uuid;
update ctx set p1 = pg_temp.tid('dt-test-a')::text || '/' || gen_random_uuid()::text || '.pdf',
  p2 = pg_temp.tid('dt-test-a')::text || '/' || gen_random_uuid()::text || '.pdf';
insert into storage.objects (bucket_id, name, owner) select 'library', p1, null from ctx;
insert into storage.objects (bucket_id, name, owner) select 'library', pg_temp.tid('dt-test-b')::text || '/' || gen_random_uuid()::text || '.pdf', null;


insert into public.locations (organization_id, tenant_id, name)
select id, tenant_id, 'Bursa' from public.organizations where tenant_id = pg_temp.tid('dt-test-a');
update ctx set l1 = (select id from public.locations where tenant_id = pg_temp.tid('dt-test-a') and name = 'Bursa'),
  dep = (select id from public.departments where tenant_id = pg_temp.tid('dt-test-a') and name = 'Üretim');
update public.employees set location_id = (select l1 from ctx) where id = pg_temp.emp('ST');
insert into public.organizations (tenant_id, name) values (pg_temp.tid('dt-test-b'), 'B');
insert into public.departments (organization_id, name) select id, 'B bölümü' from public.organizations where tenant_id = pg_temp.tid('dt-test-b');
update ctx set other = (select id from public.departments where tenant_id = pg_temp.tid('dt-test-b') limit 1);
create function pg_temp.told() returns text language sql as $$
  select coalesce(string_agg(e.employee_no, ',' order by e.employee_no), '') from public.notifications n
  join public.employees e on e.id = n.employee_id
  where n.kind = 'document_ack' and n.read_at is null and n.data ->> 'document_id' = (select d1::text from ctx)
$$;
grant execute on function pg_temp.told() to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select throws_ok($$select public.add_document(pg_temp.tid('dt-test-a'), 'T', null, null, true, null, (select p1 from ctx), 'a.pdf', 100, 'departments', '{}')$$, '22023', null, 'an empty choice is refused');
select throws_ok($$select public.add_document(pg_temp.tid('dt-test-a'), 'T', null, null, true, null, (select p1 from ctx), 'a.pdf', 100, 'departments', array[(select dep from ctx), (select other from ctx)])$$, '22023', null, 'a department of another firm is refused');
update ctx set d1 = public.add_document(pg_temp.tid('dt-test-a'), 'Makine Talimatı', null, null, true, null, (select p1 from ctx), 'm.pdf', 100, 'departments', array[(select dep from ctx)]);
select is((select people::text || ' ' || audience || ' ' || (target_ids = array[(select dep from ctx)])::text from public.list_documents(pg_temp.tid('dt-test-a')) where id = (select d1 from ctx)), '1 departments true', 'the manager list shows the audience and counts only it');
reset role;
select is(pg_temp.told(), 'PR', 'only the chosen department is notified');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dt-test-a'))), 0, 'someone outside the audience does not see it');
select is((select count(*)::int from storage.objects where bucket_id = 'library'), 0, 'and cannot open the file');
select throws_ok($$select public.ack_document((select d1 from ctx))$$, '42501', null, 'nor confirm it');
select is((public.overview(pg_temp.tid('dt-test-a')) -> 'me' ->> 'documents')::int, 0, 'it is not waiting on their overview');
select is((select count(*)::int from public.document_targets), 0, 'staff cannot read the targets');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a4');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dt-test-a'))) + (select count(*)::int from storage.objects where bucket_id = 'library'), 2, 'the audience sees it and opens the file');

select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select public.update_document((select d1 from ctx), 'Makine Talimatı 2', null, null, true, null);
select is((select audience from public.list_documents(pg_temp.tid('dt-test-a')) where id = (select d1 from ctx)), 'departments', 'an old panel tab keeps the audience');
select public.update_document((select d1 from ctx), 'Makine Talimatı', null, null, true, null, 'locations', array[(select l1 from ctx)]);
reset role;
select is(pg_temp.told(), 'ST', 'a new audience: the new person is told, the old notice is cleared');
set local role authenticated;
select is((select string_agg(full_name, ',') from public.document_report((select d1 from ctx))), 'Burak Yıldız', 'the report lists the audience only');
select is((select string_agg(full_name, ',') from public.document_ack_report(pg_temp.tid('dt-test-a'))), 'Burak Yıldız', 'so does the CSV report');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select public.ack_document((select d1 from ctx));
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select public.update_document((select d1 from ctx), 'Makine Talimatı', null, null, true, null, 'employees', array[pg_temp.emp('ST'), pg_temp.emp('MD')]);
select is((select acked || '/' || people from public.list_documents(pg_temp.tid('dt-test-a')) where id = (select d1 from ctx)), '1/2', 'a confirmation survives a wider audience');
reset role;
select is(pg_temp.told(), 'MD', 'the person who confirmed is not asked again');
update public.document_versions set created_at = now() - interval '4 days' where document_id = (select d1 from ctx);
select private.run_document_reminders();
select is((select string_agg(e.employee_no, ',') from public.notifications n join public.employees e on e.id = n.employee_id where n.kind = 'document_reminder' and n.data ->> 'document_id' = (select d1::text from ctx)), 'MD', 'only the audience is reminded');
delete from public.document_targets where document_id = (select d1 from ctx);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dt-test-a'))), 0, 'without targets nobody but managers sees it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select public.update_document((select d1 from ctx), 'Makine Talimatı', null, null, false, null, 'all', null);
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a4');
select is((select count(*)::int from public.my_documents(pg_temp.tid('dt-test-a'))), 1, 'back to the whole firm');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045b0');
select is((select count(*)::int from storage.objects where bucket_id = 'library' and name like pg_temp.tid('dt-test-a')::text || '%') + (select count(*)::int from public.document_targets), 0, 'another firm reads neither files nor targets');
reset role;

select * from finish();
rollback;
