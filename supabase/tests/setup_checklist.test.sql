-- Setup checklist (U3): steps follow the firm's data, other firms and outsiders cannot read them,
-- only the owner hides the list. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000016a0', 'sc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000016a1', 'sc-member-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000016b0', 'sc-owner-b@example.invalid');
select create_tenant_with_owner('Kuzey Tekstil', 'sc-test-a', '00000000-0000-4000-a000-0000000016a0');
select create_tenant_with_owner('Güney Metal', 'sc-test-b', '00000000-0000-4000-a000-0000000016b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000016a1' from public.tenants where slug = 'sc-test-a';

create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.done(slug text) returns text language sql as $$
  select string_agg(step, ',' order by step) from public.setup_steps(pg_temp.tid(slug))
  where done and step <> 'hire_date'
$$;
grant execute on function pg_temp.done(text) to public;

set local role authenticated;

-- 1: a new firm has nothing done (the owner's own card and Firma Sahibi do not count)
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a0');
select is(pg_temp.done('sc-test-a'), null, 'a new firm starts with no step done');
select is((select count(*) from public.setup_steps(pg_temp.tid('sc-test-a'))), 9::bigint, 'nine steps');

-- 3: every step turns done from the firm's own data
reset role;
insert into public.organizations (tenant_id, name) values (pg_temp.tid('sc-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select o.id, 'Satış' from public.organizations o where o.tenant_id = pg_temp.tid('sc-test-a');
insert into public.positions (department_id, name)
select d.id, 'Satış Uzmanı' from public.departments d where d.tenant_id = pg_temp.tid('sc-test-a');
insert into public.roles (tenant_id, name) values (pg_temp.tid('sc-test-a'), 'İnsan Kaynakları');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
select p.id, '2', 'Ayşe', 'Demir', current_date, 'indefinite'
from public.positions p where p.tenant_id = pg_temp.tid('sc-test-a');
insert into public.work_calendars (tenant_id, name) values (pg_temp.tid('sc-test-a'), 'Merkez');
insert into public.tenant_legal_texts (tenant_id, kind, version, body)
values (pg_temp.tid('sc-test-a'), 'privacy_notice', 1, repeat('Kişisel verileriniz işlenir. ', 4));
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a0');
-- Two statements: a version made inside a statement is not visible to the same statement.
select set_config('sc.policy', public.create_policy_from_template(pg_temp.tid('sc-test-a'), 'advance', null)::text, true);
select public.publish_policy_version((select v.id from public.policy_versions v
  where v.policy_id = current_setting('sc.policy')::uuid));
update public.tenant_profiles set legal_name = 'Deneme Gıda A.Ş.' where tenant_id = pg_temp.tid('sc-test-a');
select is(pg_temp.done('sc-test-a'), 'calendar,employees,legal_texts,organization,policies,profile,roles',
  'every step is done from the data');

-- Signup writes the owner's card with the signup day, unverified.
reset role;
insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date,
  hire_date_verified, contract_type)
values (pg_temp.tid('sc-test-a'), '00000000-0000-4000-a000-0000000016a0', '1', 'Deniz', 'Kaya', current_date,
  false, 'indefinite');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a0');
select is((select done from public.setup_steps(pg_temp.tid('sc-test-a')) where step = 'hire_date'), false,
  'the owner''s signup date still waits to be confirmed');
reset role;
update public.employees set hire_date_verified = true where tenant_id = pg_temp.tid('sc-test-a') and employee_no = '1';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a0');
select is((select done from public.setup_steps(pg_temp.tid('sc-test-a')) where step = 'hire_date'), true, 'confirmed');

-- 4: the other firm is untouched
select pg_temp.as_user('00000000-0000-4000-a000-0000000016b0');
select is(pg_temp.done('sc-test-b'), null, 'another firm keeps its own progress');

-- 5-6: no reading another firm, nor without panel.access
select throws_ok($$select * from public.setup_steps(pg_temp.tid('sc-test-a'))$$, '42501', null,
  'another firm''s owner cannot read the steps');
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a1');
select throws_ok($$select * from public.setup_steps(pg_temp.tid('sc-test-a'))$$, '42501', null,
  'a member without panel.access cannot read the steps');

-- 7-9: only the owner hides the list, and shows it again
select throws_ok($$select public.set_setup_hidden(pg_temp.tid('sc-test-a'), true)$$, '42501', null,
  'a member cannot hide the list');
select pg_temp.as_user('00000000-0000-4000-a000-0000000016a0');
select public.set_setup_hidden(pg_temp.tid('sc-test-a'), true);
select isnt((select setup_hidden_at from public.tenants where slug = 'sc-test-a'), null, 'the owner hides it');
select public.set_setup_hidden(pg_temp.tid('sc-test-a'), false);
select is((select setup_hidden_at from public.tenants where slug = 'sc-test-a'), null, 'and shows it again');

select * from finish();
rollback;
