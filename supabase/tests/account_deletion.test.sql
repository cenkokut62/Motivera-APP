-- A person deletes their sign-in account (doc §13). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000041a0', 'ad-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a1', 'ad-hr@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a2', 'ad-mate@example.invalid'),
  ('00000000-0000-4000-a000-0000000041a3', 'ad-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000041b0', 'ad-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ad-test-a', '00000000-0000-4000-a000-0000000041a0');
select create_tenant_with_owner('Başka Firma', 'ad-test-b', '00000000-0000-4000-a000-0000000041b0');
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ad-test-a' and u.email in ('ad-hr@example.invalid', 'ad-mate@example.invalid', 'ad-staff@example.invalid');
insert into public.organizations (tenant_id, name) values (pg_temp.tid('ad-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ad-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000041a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('ad-test-a');
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('60000000-0000-4000-a000-0000000041a1', '50000000-0000-4000-a000-0000000041a1', 'HR', 'Selin', 'Koç', date '2024-01-01', 'indefinite', '00000000-0000-4000-a000-0000000041a1'),
  ('60000000-0000-4000-a000-0000000041a2', '50000000-0000-4000-a000-0000000041a1', 'MT', 'Kemal', 'Arslan', date '2024-01-01', 'indefinite', '00000000-0000-4000-a000-0000000041a2'),
  ('60000000-0000-4000-a000-0000000041a3', '50000000-0000-4000-a000-0000000041a1', 'ST', 'Burak', 'Yıldız', date '2024-01-01', 'indefinite', '00000000-0000-4000-a000-0000000041a3');
update public.employees set avatar_path = tenant_id || '/' || id || '.webp' where employee_no = 'ST' and tenant_id = pg_temp.tid('ad-test-a');
insert into public.roles (id, tenant_id, name) values ('70000000-0000-4000-a000-0000000041a1', pg_temp.tid('ad-test-a'), 'İK');
insert into public.role_permissions (role_id, tenant_id, permission_key)
select '70000000-0000-4000-a000-0000000041a1'::uuid, pg_temp.tid('ad-test-a'), k
from unnest(array['panel.access', 'employees.view', 'members.invite']) k;
insert into public.role_assignments (tenant_id, user_id, role_id) values
  (pg_temp.tid('ad-test-a'), '00000000-0000-4000-a000-0000000041a1', '70000000-0000-4000-a000-0000000041a1'),
  (pg_temp.tid('ad-test-a'), '00000000-0000-4000-a000-0000000041a3', '70000000-0000-4000-a000-0000000041a1');

-- who may ask
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a0');
select throws_ok($$select public.request_account_deletion()$$, 'P0001', null, 'the owner of a firm cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a3');
select is(public.my_account_deletion(), null, 'nothing is pending at first');
select is(public.request_account_deletion(), now() + interval '7 days', 'seven days to change their mind');
select is(public.my_account_deletion(), now() + interval '7 days', 'the app shows the date');
select is(public.request_account_deletion(), now() + interval '7 days', 'asking again keeps the date');
select throws_ok($$select * from public.due_account_deletions()$$, '42501', null, 'the job is not for people');
select throws_ok($$select public.clear_account_data('00000000-0000-4000-a000-0000000041a3')$$, '42501', null, 'nor is clearing');
select throws_ok($$select * from private.account_deletions$$, '42501', null, 'the table is closed');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a2');
select is(public.my_account_deletion(), null, 'a colleague does not see it');
select is((select count(*)::int from public.notifications where kind = 'account_deletion'), 0, 'and is not told');
select is((select count(*)::int from public.employee_account('60000000-0000-4000-a000-0000000041a3')), 0, 'nor on the card');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a1');
select is((select data ->> 'subject_name' from public.notifications where kind = 'account_deletion'), 'Burak Yıldız', 'account managers are told, once');
select is((select delete_after from public.employee_account('60000000-0000-4000-a000-0000000041a3')), now() + interval '7 days', 'the card shows it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000041b0');
select is((select count(*)::int from public.notifications where kind = 'account_deletion'), 0, 'another firm hears nothing');
reset role;

-- changing their mind
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a3');
select public.cancel_account_deletion();
select is(public.my_account_deletion(), null, 'cancelled');
reset role;
select is((select count(*)::int from public.notifications where kind = 'account_deletion' and tenant_id = pg_temp.tid('ad-test-a')), 0, 'the notices go too');
select is((select string_agg(action, ',' order by id) from public.audit_log where table_name = 'account_deletions' and tenant_id = pg_temp.tid('ad-test-a')),
  'insert,delete', 'both are in the audit log');

-- the job
set local role authenticated;
select public.request_account_deletion();
reset role;
insert into public.notifications (tenant_id, employee_id, kind) values (pg_temp.tid('ad-test-a'), '60000000-0000-4000-a000-0000000041a3', 'test');
select ok(not exists (select 1 from public.due_account_deletions() where user_id = '00000000-0000-4000-a000-0000000041a3'), 'not before the time');
select ok(not public.clear_account_data('00000000-0000-4000-a000-0000000041a3'), 'nothing is cleared before the time');
update private.account_deletions set delete_after = now() where user_id = '00000000-0000-4000-a000-0000000041a3';
insert into private.account_deletions (user_id, delete_after) values ('00000000-0000-4000-a000-0000000041b0', now());
select results_eq($$select email, avatars from public.due_account_deletions() where user_id::text like '00000000-0000-4000-a000-0000000041%'$$,
  $$select 'ad-staff@example.invalid', array[pg_temp.tid('ad-test-a') || '/60000000-0000-4000-a000-0000000041a3.webp']$$,
  'due: with the photo to delete, and never an owner');
select ok(public.clear_account_data('00000000-0000-4000-a000-0000000041a3'), 'the photo path and the notifications go');
select lives_ok($$delete from auth.users where id = '00000000-0000-4000-a000-0000000041a3'$$, 'the account can be deleted');
select results_eq($$select user_id, avatar_path, status::text, last_name from public.employees where id = '60000000-0000-4000-a000-0000000041a3'$$,
  $$values (null::uuid, null::text, 'active', 'Yıldız')$$, 'the card stays with the firm');
select is((select count(*)::int from public.notifications where employee_id = '60000000-0000-4000-a000-0000000041a3')
  + (select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-0000000041a3')
  + (select count(*)::int from public.role_assignments where user_id = '00000000-0000-4000-a000-0000000041a3')
  + (select count(*)::int from private.account_deletions where user_id = '00000000-0000-4000-a000-0000000041a3'), 0, 'nothing else is left');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000041a1');
select is((select has_account from public.employee_account('60000000-0000-4000-a000-0000000041a3')), false, 'the card says there is no account');
reset role;

select * from finish();
rollback;
