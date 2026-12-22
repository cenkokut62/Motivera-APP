-- Audit log: names and rows for the firm's own screen. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000050a0', 'ap-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000050a1', 'ap-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000050b0', 'ap-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000050c0', 'ap-hq@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ap-test-a', '00000000-0000-4000-a000-0000000050a0');
select create_tenant_with_owner('Başka Firma', 'ap-test-b', '00000000-0000-4000-a000-0000000050b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
insert into public.tenant_members (tenant_id, user_id)
values (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000050a1');
insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type)
values (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000050a0', '1', 'Kemal', 'Arslan', current_date, 'indefinite');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000050c0');
insert into public.audit_log (tenant_id, actor_user_id, action, table_name) values
  (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000050a0', 'update', 'tenants'),
  (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000050a0', 'update', 'roles'),
  (pg_temp.tid('ap-test-a'), '00000000-0000-4000-a000-0000000050c0', 'update', 'tenants'),
  (pg_temp.tid('ap-test-a'), null, 'update', 'checklist_tasks'),
  (pg_temp.tid('ap-test-b'), '00000000-0000-4000-a000-0000000050b0', 'update', 'tenants');

set local role anon;
select throws_ok($$select * from public.audit_people(null)$$, '42501', null, 'not without a session');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000050a1');
select throws_ok($$select * from public.audit_people(pg_temp.tid('ap-test-a'))$$, '42501', null, 'a member without audit.view cannot');
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid('ap-test-a')), 0, 'and reads no rows');
select pg_temp.as_user('00000000-0000-4000-a000-0000000050b0');
select throws_ok($$select * from public.audit_people(pg_temp.tid('ap-test-a'))$$, '42501', null, 'another firm cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000050a0');
select is((select count(*)::int from public.audit_people(pg_temp.tid('ap-test-a'))), 2, 'each person once, the system not listed');
select ok((select name = 'Kemal Arslan' and not hq from public.audit_people(pg_temp.tid('ap-test-a'))
  where user_id = '00000000-0000-4000-a000-0000000050a0'), 'the owner by the name on the card');
select ok((select name is null and hq from public.audit_people(pg_temp.tid('ap-test-a'))
  where user_id = '00000000-0000-4000-a000-0000000050c0'), 'Motivera staff without a name');
select ok((select count(*) > 0 from public.audit_log where tenant_id = pg_temp.tid('ap-test-a')), 'the owner reads the rows');
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid('ap-test-b')), 0, 'but none of another firm');

-- HQ with hq.tenants.view sees its colleagues by name
reset role;
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000050c0', 'Denetim izleme');
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000050c0', 'hq.tenants.view');
insert into public.hq_role_assignments (user_id, role_id)
values ('00000000-0000-4000-a000-0000000050c0', '20000000-0000-4000-a000-0000000050c0');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000050c0","role":"authenticated","aal":"aal2"}', true);
select ok((select name is not null and hq from public.audit_people(pg_temp.tid('ap-test-a'))
  where user_id = '00000000-0000-4000-a000-0000000050c0'), 'HQ sees the name of Motivera staff');

select * from finish();
rollback;
