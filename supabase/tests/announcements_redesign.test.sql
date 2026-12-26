-- Announcement publisher, pin, files, links, reach and report columns.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000044a0', 'ar-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a1', 'ar-hr@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a2', 'ar-sales@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a3', 'ar-depo@example.invalid'),
  ('00000000-0000-4000-a000-0000000044b0', 'ar-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ar-test-a', '00000000-0000-4000-a000-0000000044a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ar-test-a' and u.email in ('ar-hr@example.invalid', 'ar-sales@example.invalid', 'ar-depo@example.invalid');
select create_tenant_with_owner('Başka Firma', 'ar-test-b', '00000000-0000-4000-a000-0000000044b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ar-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ar-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, d from public.organizations, unnest(array['İnsan Kaynakları', 'Satış', 'Depo']) d
where tenant_id = pg_temp.tid('ar-test-a');
insert into public.positions (id, department_id, name)
select p.id::uuid, d.id, p.name
from (values ('50000000-0000-4000-a000-0000000044a1', 'İnsan Kaynakları', 'İK Uzmanı'),
    ('50000000-0000-4000-a000-0000000044a2', 'Satış', 'Satış Uzmanı'),
    ('50000000-0000-4000-a000-0000000044a3', 'Depo', 'Depo Sorumlusu')) p(id, dep, name)
join public.departments d on d.name = p.dep and d.tenant_id = pg_temp.tid('ar-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000044a1', 'HR', 'Elif', 'Demir', date '2023-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a1'),
  ('50000000-0000-4000-a000-0000000044a2', 'SA', 'Burak', 'Yıldız', date '2023-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a2'),
  ('50000000-0000-4000-a000-0000000044a3', 'DE', 'Selin', 'Koç', date '2023-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a3');
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000044a1', pg_temp.tid('ar-test-a'), 'İK');
insert into public.role_permissions (tenant_id, role_id, permission_key)
select pg_temp.tid('ar-test-a'), '60000000-0000-4000-a000-0000000044a1', k from unnest(array['panel.access', 'announcements.manage']) k;
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid('ar-test-a'), '00000000-0000-4000-a000-0000000044a1', '60000000-0000-4000-a000-0000000044a1');

-- One document for everyone, one only for Depo's Selin, and a training.
insert into public.trainings (id, tenant_id, name) values ('70000000-0000-4000-a000-0000000044a1', pg_temp.tid('ar-test-a'), 'İş güvenliği');
insert into public.company_documents (id, tenant_id, title, category, audience) values
  ('70000000-0000-4000-a000-0000000044d1', pg_temp.tid('ar-test-a'), 'Herkese el kitabı', 'other', 'all'),
  ('70000000-0000-4000-a000-0000000044d2', pg_temp.tid('ar-test-a'), 'Depo talimatı', 'other', 'employees');
insert into public.document_targets (tenant_id, document_id, employee_id)
values (pg_temp.tid('ar-test-a'), '70000000-0000-4000-a000-0000000044d2', pg_temp.emp('DE'));

create temp table ctx (a uuid, b uuid);
grant all on ctx to public;
insert into ctx default values;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a1');
update ctx set a = public.save_announcement(pg_temp.tid('ar-test-a'), null, 'Yeni el kitabı', 'Metin', 'all', null, null, true);
update ctx set b = public.save_announcement(pg_temp.tid('ar-test-a'), null, 'İkinci', 'Metin', 'all', null, null, false);
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'announcement-files', pg_temp.tid('ar-test-a') || '/' || a || '/' || f, '{"size": 1200}'::jsonb
from ctx, unnest(array['bir.pdf', 'iki.pdf']) f;
set local role authenticated;

select lives_ok($$select public.set_announcement_extras((select a from ctx), 'person',
  (select jsonb_agg(jsonb_build_object('path', pg_temp.tid('ar-test-a') || '/' || a || '/' || f, 'name', f) order by f)
    from ctx, unnest(array['bir.pdf', 'iki.pdf']) f),
  '[{"kind": "document", "id": "70000000-0000-4000-a000-0000000044d1"},
    {"kind": "document", "id": "70000000-0000-4000-a000-0000000044d2"},
    {"kind": "training", "id": "70000000-0000-4000-a000-0000000044a1"}]')$$, 'publisher, two files and three links are saved');
select throws_ok($$select public.set_announcement_extras((select a from ctx), null, null,
  '[{"kind": "document", "id": "70000000-0000-4000-a000-000000000000"}]')$$, '22023', null, 'an unknown record cannot be linked');
select throws_ok($$select public.set_announcement_extras((select a from ctx), null,
  jsonb_build_array(jsonb_build_object('path', 'x/y/z.pdf', 'name', 'z')), null)$$, '22023', null, 'a file of another place is refused');
select is(jsonb_array_length(public.announcement_link_options(pg_temp.tid('ar-test-a'))), 3, 'options list the two documents and the training');

select is(public.announcement_reach(pg_temp.tid('ar-test-a'), 'all'), 3, 'reach: everyone');
select is(public.announcement_reach(pg_temp.tid('ar-test-a'), 'departments',
  array(select id from public.departments where name = 'Satış' and tenant_id = pg_temp.tid('ar-test-a'))), 1, 'reach: one department');
select is(public.announcement_reach(pg_temp.tid('ar-test-a'), 'employees', array[pg_temp.emp('SA'), pg_temp.emp('DE')]), 2, 'reach: chosen people');

select public.publish_announcement((select a from ctx));
select public.publish_announcement((select b from ctx));
select lives_ok($$select public.pin_announcement((select a from ctx), true)$$, 'a published one can be pinned');
select throws_ok($$select public.set_announcement_extras((select a from ctx), 'none', null, null)$$, '22023', null,
  'files and publisher are fixed once published');
select is((select id from public.list_announcements(pg_temp.tid('ar-test-a')) limit 1), (select a from ctx), 'pinned first for the manager');
select is((select count(*)::int from public.announcement_report((select a from ctx)) where department is not null), 3, 'the report names departments');
select is(jsonb_array_length(public.announcement_details((select a from ctx), true) -> 'links'), 3, 'the manager sees every link');

-- A recipient without access to the targeted document.
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a2');
select is((select id from public.my_announcements(pg_temp.tid('ar-test-a')) where pinned), (select a from ctx), 'pinned for the reader');
select is((select jsonb_agg(l ->> 'title') from jsonb_array_elements(public.announcement_details((select a from ctx)) -> 'links') l),
  '["Herkese el kitabı", "İş güvenliği"]'::jsonb, 'a link the reader may not open is not sent');
select is(public.announcement_details((select a from ctx)) -> 'publisher',
  '{"name": "Elif Demir", "job": "İK Uzmanı", "department": "İnsan Kaynakları"}'::jsonb, 'the publisher is shown');
select is(jsonb_array_length(public.announcement_details((select a from ctx)) -> 'files'), 2, 'both files');
select throws_ok($$select public.announcement_details((select a from ctx), true)$$, '42501', null, 'a reader is not a manager');
select throws_ok($$select public.pin_announcement((select a from ctx), false)$$, '42501', null, 'a reader cannot pin');

-- Another firm.
select pg_temp.as_user('00000000-0000-4000-a000-0000000044b0');
select throws_ok($$select public.announcement_details((select a from ctx))$$, '42501', null, 'another firm cannot read');
select is((select count(*)::int from public.announcement_files) + (select count(*)::int from public.announcement_links), 0,
  'another firm sees no rows');
select throws_ok($$select public.set_announcement_extras((select a from ctx), null, '[]', null)$$, '42501', null, 'nor write');
reset role;

-- The daily clean-up keeps referenced files.
update storage.objects set created_at = now() - interval '2 days'
where bucket_id = 'announcement-files' and split_part(name, '/', 1) = pg_temp.tid('ar-test-a')::text;
select is((select count(*)::int from public.anonymized_tenant_files() f
  where f::text like '%' || pg_temp.tid('ar-test-a') || '%'), 0, 'referenced files are not purged');

-- The old single-file call still works on a draft.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a1');
update ctx set b = public.save_announcement(pg_temp.tid('ar-test-a'), null, 'Eski', 'Metin', 'all', null, null, false);
reset role;
insert into storage.objects (bucket_id, name) select 'announcement-files', pg_temp.tid('ar-test-a') || '/' || b || '/eski.pdf' from ctx;
set local role authenticated;
select public.set_announcement_file((select b from ctx), pg_temp.tid('ar-test-a') || '/' || (select b from ctx) || '/eski.pdf', 'eski.pdf');
select is((select name from public.announcement_file((select b from ctx))), 'eski.pdf', 'old attach and read still work');

-- An anonymised publisher is not named.
reset role;
update public.employees set anonymized_at = now() where id = pg_temp.emp('HR');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000044a2');
select is(public.announcement_details((select a from ctx)) -> 'publisher', 'null'::jsonb, 'an anonymised publisher disappears');
reset role;

select * from finish();
rollback;
