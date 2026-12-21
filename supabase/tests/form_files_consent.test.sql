-- Form file and consent fields (F2.5b). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000028a0', 'ff-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a1', 'ff-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a2', 'ff-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a3', 'ff-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000028b0', 'ff-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ff-test-a', '00000000-0000-4000-a000-0000000028a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ff-test-a' and u.email in ('ff-gm@example.invalid', 'ff-mgr@example.invalid', 'ff-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ff-test-b', '00000000-0000-4000-a000-0000000028b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ff-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ff-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ff-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000028a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ff-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000028a2', (select id from public.departments where tenant_id = pg_temp.tid('ff-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000028a1'),
  ('50000000-0000-4000-a000-0000000028a3', (select id from public.departments where tenant_id = pg_temp.tid('ff-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000028a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000028a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000028a1'),
  ('50000000-0000-4000-a000-0000000028a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000028a2'),
  ('50000000-0000-4000-a000-0000000028a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000028a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;


create function pg_temp.path(emp text) returns text language sql as $$
  select pg_temp.tid('ff-test-a') || '/' || pg_temp.emp(emp) || '/00000000-0000-4000-a000-0000000028c1.pdf'
$$;
grant execute on function pg_temp.path(text) to public;

create temp table ctx (flow uuid, run uuid);
grant all on ctx to public;
insert into public.flows (tenant_id, name) select pg_temp.tid('ff-test-a'), 'Belgeli talep';
insert into ctx (flow) select id from public.flows where name = 'Belgeli talep';
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select pg_temp.tid('ff-test-a'), (select flow from ctx), 'published', 1,
  '{"start": "ok", "form": {"fields": [
    {"key": "ek", "label": "Ek belge", "type": "file", "required": true},
    {"key": "onay", "label": "Okudum, onaylıyorum", "type": "consent", "required": true}]},
   "nodes": {"ok": {"type": "end", "outcome": "approved"}}}'::jsonb, now();

select is(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))), null,
  'the definition with file and consent fields is valid');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select lives_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('request-files', pg_temp.path('ST'), '00000000-0000-4000-a000-0000000028a3')$$,
  'the requester uploads a file of their own');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('request-files', pg_temp.path('MD'))$$, '42501', null,
  'but not into another person''s folder');
select throws_ok(format($$select public.start_request(%L, %L, '{"ek": "%s", "onay": false}')$$, pg_temp.tid('ff-test-a'), (select flow from ctx), pg_temp.path('ST')),
  '22023', null, 'the consent must be ticked') ;
select throws_ok(format($$select public.start_request(%L, %L, '{"ek": "%s/%s/00000000-0000-4000-a000-0000000028c9.pdf", "onay": true}')$$,
  pg_temp.tid('ff-test-a'), (select flow from ctx), pg_temp.tid('ff-test-a'), pg_temp.emp('ST')), '22023', null, 'a file that was never uploaded is refused');
insert into ctx (run) select public.start_request(pg_temp.tid('ff-test-a'), (select flow from ctx), format('{"ek": "%s", "onay": true}', pg_temp.path('ST'))::jsonb);
select isnt((select run from ctx where run is not null), null, 'the request starts with the file and the consent');
select is((select count(*)::int from storage.objects where bucket_id = 'request-files'), 1, 'the requester reads their file');
select ok(private.request_file_attached(pg_temp.path('ST')), 'an attached file is protected from removal');

-- a colleague who is no approver and holds no permission
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a2');
select is((select count(*)::int from storage.objects where bucket_id = 'request-files'), 0, 'others do not read it');

-- the owner (flows.view) reads it; another firm does not
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select is((select count(*)::int from storage.objects where bucket_id = 'request-files'), 1, 'flows.view reads it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028b0');
select is((select count(*)::int from storage.objects where bucket_id = 'request-files'), 0, 'another firm reads nothing');
reset role;

select * from finish();
rollback;
