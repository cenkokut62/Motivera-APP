-- Written defence: who is told, who sees and uploads which file. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000035a0', 'dd-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000035a1', 'dd-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000035b0', 'dd-other@example.invalid');
select create_tenant_with_owner('Deneme Maden', 'dd-test-a', '00000000-0000-4000-a000-0000000035a0');
select create_tenant_with_owner('Başka Maden', 'dd-test-b', '00000000-0000-4000-a000-0000000035b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000035a1' from public.tenants where slug = 'dd-test-a';
create function pg_temp.d() returns date language sql stable as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'dd-test-a' $$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Saha' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000035a1', id, 'Operatör' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000035a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000035a1'),
  ('50000000-0000-4000-a000-0000000035a1', 'A2', 'Ece', 'Aksoy', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000035a0');
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.cid() returns uuid language sql security definer as $$
  select id from private.discipline_cases where tenant_id = pg_temp.tid() and status <> 'cancelled' order by created_at desc, id limit 1
$$;
create function pg_temp.penalties() returns int language sql security definer as $$
  select count(*)::int from public.employee_discipline where tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.step(s text, v jsonb default '{}') returns void language sql as $$
  select public.discipline_case_step(pg_temp.cid(), s, v)
$$;
grant execute on all functions in schema pg_temp to public;

-- A third person in the firm, who may read documents but has nothing to do with discipline.
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000035a2', 'dd-docs@example.invalid');
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid(), '00000000-0000-4000-a000-0000000035a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
values ('50000000-0000-4000-a000-0000000035a1', 'A3', 'Can', 'Kurt', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000035a2');
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000035a1', pg_temp.tid(), 'Evrak');
insert into public.role_permissions (role_id, tenant_id, permission_key)
values ('60000000-0000-4000-a000-0000000035a1', pg_temp.tid(), 'employees.documents.view');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000035a2', '60000000-0000-4000-a000-0000000035a1');

create function pg_temp.path(n text) returns text language sql security definer as $$
  select pg_temp.tid() || '/' || pg_temp.emp('A1') || '/' || pg_temp.cid() || '/00000000-0000-4000-a000-00000000000' || n || '.pdf'
$$;
create function pg_temp.upload(n text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('discipline', pg_temp.path(n), (select auth.uid())::text, '{"mimetype": "application/pdf", "size": 10}')
$$;
create function pg_temp.files() returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'discipline'
$$;
create function pg_temp.told() returns int language sql security definer as $$
  select count(*)::int from public.notifications where tenant_id = pg_temp.tid() and kind = 'defence_requested'
$$;
grant execute on all functions in schema pg_temp to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
select public.open_discipline_case(pg_temp.emp('A1'), pg_temp.d(), 'Baretsiz çalışma tutanağı');
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a1');
select is((select count(*)::int from public.my_discipline_cases()), 0, 'not shared before the request');
select throws_ok($$select pg_temp.upload('1')$$, '42501', null, 'no upload before the request');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
select lives_ok($$select pg_temp.upload('1')$$, 'HR uploads the notice');
select lives_ok($$select pg_temp.step('request', jsonb_build_object('date', pg_temp.d() + 3, 'files', jsonb_build_array(pg_temp.path('1'))))$$, 'asked with the notice');
select is(pg_temp.told(), 1, 'one notification');
select is((select count(*)::int from public.notifications where kind = 'defence_requested'), 0, 'HR is not the one told');
select throws_ok($$select public.my_discipline_case(pg_temp.cid())$$, '42501', null, 'HR has no own-case access');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035a1');
select is((select count(*)::int from public.notifications where kind = 'defence_requested'), 1, 'the person is told');
select is((select status from public.my_discipline_cases()), 'waiting', 'and sees the case');
select is(public.my_discipline_case(pg_temp.cid()) ->> 'incident', 'Baretsiz çalışma tutanağı', 'with the record');
select is(pg_temp.files(), 1, 'and the notice');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035a2');
select is(pg_temp.files(), 0, 'documents.view does not open these files');
select throws_ok($$select pg_temp.upload('3')$$, '42501', null, 'a colleague cannot upload');
select throws_ok($$select public.submit_defence(pg_temp.cid(), array[pg_temp.path('1')])$$, '42501', null, 'nor answer');
select pg_temp.as_user('00000000-0000-4000-a000-0000000035b0');
select is(pg_temp.files(), 0, 'another firm sees no file');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035a1');
select throws_ok($$select public.submit_defence(pg_temp.cid(), array[]::text[])$$, 'P0001', null, 'a signed paper is required');
select throws_ok($$select public.submit_defence(pg_temp.cid(), array[pg_temp.path('1')])$$, 'P0001', null, 'not somebody else''s upload');
select pg_temp.upload('2');
select lives_ok($$select public.submit_defence(pg_temp.cid(), array[pg_temp.path('2')], 'Ektedir')$$, 'answered');
select is((select status from public.my_discipline_cases()), 'received', 'received');
select throws_ok($$select public.submit_defence(pg_temp.cid(), array[pg_temp.path('2')])$$, '55000', null, 'only once');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
select pg_temp.step('original');
select isnt((select original_received_on from public.discipline_cases(pg_temp.tid())), null, 'paper marked as received');
select pg_temp.step('decide', '{"text": "Yazılı uyarı", "kind": "written_warning"}');
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a1');
select is((select status from public.my_discipline_cases()), 'received', 'the decision stays unknown until served');

select * from finish();
rollback;
