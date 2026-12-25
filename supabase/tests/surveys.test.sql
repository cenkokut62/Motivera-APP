-- Surveys: one answer each, nothing but the count before closing or under five answers.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000050a0', 'sv-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000050a1', 'sv-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000050a2', 'sv-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000050a3', 'sv-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000050b0', 'sv-owner-b@example.invalid');
select create_tenant_with_owner('Saklama Deneme', 'sv-test-a', '00000000-0000-4000-a000-0000000050a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'sv-test-a' and u.email in ('sv-gm@example.invalid', 'sv-mgr@example.invalid', 'sv-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'sv-test-b', '00000000-0000-4000-a000-0000000050b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('sv-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('sv-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('sv-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000050a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('sv-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000050a2', (select id from public.departments where tenant_id = pg_temp.tid('sv-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000050a1'),
  ('50000000-0000-4000-a000-0000000050a3', (select id from public.departments where tenant_id = pg_temp.tid('sv-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000050a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000050a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000050a1'),
  ('50000000-0000-4000-a000-0000000050a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000050a2'),
  ('50000000-0000-4000-a000-0000000050a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000050a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select set_config('motivera.tenant', pg_temp.tid('sv-test-a')::text, true), set_config('motivera.st', pg_temp.emp('ST')::text, true);


set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000050a0');
select lives_ok($$select public.open_survey(current_setting('motivera.tenant')::uuid, 'Tavsiye anketi')$$, 'the owner opens');
select set_config('motivera.survey', (select id::text from public.survey_list(current_setting('motivera.tenant')::uuid)), true);
select pg_temp.as_user('00000000-0000-4000-a000-0000000050a3');
select is((select count(*)::int from public.my_surveys(current_setting('motivera.tenant')::uuid)), 1, 'the person is asked');
select lives_ok($$select public.answer_survey(current_setting('motivera.survey')::uuid, 10, 'İyi')$$, 'and answers');
select throws_ok($$select public.answer_survey(current_setting('motivera.survey')::uuid, 1, null)$$, '42501', null, 'only once');
select throws_ok($$select * from public.survey_list(current_setting('motivera.tenant')::uuid)$$, '42501', null, 'cannot see results');
select pg_temp.as_user('00000000-0000-4000-a000-0000000050b0');
select throws_ok($$select public.close_survey(current_setting('motivera.survey')::uuid)$$, '42501', null, 'another firm cannot close');
select pg_temp.as_user('00000000-0000-4000-a000-0000000050a0');
select public.close_survey(current_setting('motivera.survey')::uuid);
select is((select summary from public.survey_list(current_setting('motivera.tenant')::uuid)), '{"responses": 1}'::jsonb, 'one answer shows nothing');
reset role;
-- Seven more answers: three in a department of their own would be worked out by subtraction.
insert into private.survey_answers (survey_id, tenant_id, score)
select current_setting('motivera.survey')::uuid, current_setting('motivera.tenant')::uuid, g from generate_series(3, 9) g;
select is((private.survey_summary(current_setting('motivera.survey')::uuid) ->> 'promoters')::int, 2, 'eight answers open the totals');
select is((select count(*)::int from information_schema.triggers where event_object_schema = 'private'
  and event_object_table in ('survey_answers', 'survey_participants')), 0, 'nothing records who or when');

insert into public.organizations (id, tenant_id, name)
values ('30000000-0000-4000-a000-0000000050d0', current_setting('motivera.tenant')::uuid, 'Anket org');
insert into public.departments (id, organization_id, name)
values ('30000000-0000-4000-a000-0000000050d1', '30000000-0000-4000-a000-0000000050d0', 'Satış');
update private.survey_answers set department_id = '30000000-0000-4000-a000-0000000050d1'
where id in (select id from private.survey_answers where survey_id = current_setting('motivera.survey')::uuid limit 5);
select is(private.survey_summary(current_setting('motivera.survey')::uuid) -> 'departments', 'null'::jsonb,
  'five of eight: the other three would be worked out, so no breakdown');
insert into private.survey_answers (survey_id, tenant_id, score)
select current_setting('motivera.survey')::uuid, current_setting('motivera.tenant')::uuid, 5 from generate_series(1, 2);
select is(private.survey_summary(current_setting('motivera.survey')::uuid) #>> '{departments,0,name}', 'Satış',
  'five hidden: the breakdown shows');

select * from finish();
rollback;
