-- Performance: who may write what in which stage, and what each role sees.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000051a0', 'pf-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000051a1', 'pf-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000051a2', 'pf-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000051a3', 'pf-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000051b0', 'pf-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'pf-test-a', '00000000-0000-4000-a000-0000000051a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pf-test-a' and u.email in ('pf-gm@example.invalid', 'pf-mgr@example.invalid', 'pf-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'pf-test-b', '00000000-0000-4000-a000-0000000051b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('pf-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('pf-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('pf-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000051a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('pf-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000051a2', (select id from public.departments where tenant_id = pg_temp.tid('pf-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000051a1'),
  ('50000000-0000-4000-a000-0000000051a3', (select id from public.departments where tenant_id = pg_temp.tid('pf-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000051a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000051a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000051a1'),
  ('50000000-0000-4000-a000-0000000051a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000051a2'),
  ('50000000-0000-4000-a000-0000000051a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000051a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('pf-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);


select set_config('motivera.gm', pg_temp.emp('GM')::text, true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a0');
select throws_ok($$select public.perf_create(current_setting('motivera.tenant')::uuid, 'X', 50, '[{"name":"A","weight":40}]')$$,
  '22023', null, 'weights must total 100');
select set_config('motivera.period', public.perf_create(current_setting('motivera.tenant')::uuid, '2027 ilk yarı', 50,
  '[{"name":"İletişim","weight":100}]')::text, true);
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a3');
select lives_ok($$select public.perf_save_goals(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, '[{"title":"Satış hedefi","weight":100}]')$$, 'the person sets goals');
select throws_ok($$select public.perf_submit(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, 'self', '{}', null)$$, '22023', null, 'no review before its stage');
select set_config('motivera.scores', (select jsonb_object_agg(x ->> 'id', 4) from (
  select jsonb_array_elements(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'goals') x union all select jsonb_array_elements(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'competencies')) z)::text, true);
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a0');
select public.perf_advance(current_setting('motivera.period')::uuid);
select public.perf_set_peers(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, array[pg_temp.emp('GM'), pg_temp.emp('MD'), current_setting('motivera.st')::uuid]);
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a2');
select lives_ok($$select public.perf_submit(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, 'manager', current_setting('motivera.scores')::jsonb, 'İyi')$$, 'the manager reviews');
select throws_ok($$select public.perf_submit(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, 'self', current_setting('motivera.scores')::jsonb, null)$$, '42501', null, 'not as the person');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'peer_ids', jsonb_build_array(current_setting('motivera.gm')::uuid), 'the manager and the person are not peers');
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a1');
select lives_ok($$select public.perf_submit(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, 'peer', current_setting('motivera.scores')::jsonb, 'Uyumlu')$$, 'a colleague reviews');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'manager', 'null'::jsonb, 'the colleague sees no one else''s review');
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a3');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'manager', 'null'::jsonb, 'nor does the person before sharing');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'score', 'null'::jsonb, 'nor the score');
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a0');
select public.perf_advance(current_setting('motivera.period')::uuid);
select is((public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'score')::text::numeric, 4.00, 'the weighted score');
select throws_ok($$select public.perf_calibrate(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid, 3, '')$$, '22023', null, 'calibration needs a reason');
select public.perf_advance(current_setting('motivera.period')::uuid);
select pg_temp.as_user('00000000-0000-4000-a000-0000000051a3');
select is((public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'score')::text::numeric, 4.00, 'shared: the person sees the score');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'peers', 'null'::jsonb, 'one colleague is not an average');
select is(public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid) -> 'manager' ->> 'comment', 'İyi', 'and the manager''s review');
select pg_temp.as_user('00000000-0000-4000-a000-0000000051b0');
select throws_ok($$select public.perf_view(current_setting('motivera.period')::uuid, current_setting('motivera.st')::uuid)$$, '42501', null, 'another firm sees nothing');

select * from finish();
rollback;
