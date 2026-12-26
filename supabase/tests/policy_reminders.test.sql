-- Policy confirmation reminders and review date. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000062a0', 'pr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000062a1', 'pr-ayse@example.invalid'),
  ('00000000-0000-4000-a000-0000000062a2', 'pr-emre@example.invalid'),
  ('00000000-0000-4000-a000-0000000062b0', 'pr-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pr-test-a', '00000000-0000-4000-a000-0000000062a0');
select create_tenant_with_owner('Başka Firma', 'pr-test-b', '00000000-0000-4000-a000-0000000062b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pr-test-a' and u.email in ('pr-ayse@example.invalid', 'pr-emre@example.invalid');
create function pg_temp.tid(slug text) returns uuid language sql as $$ select id from public.tenants where tenants.slug = $1 $$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (id, tenant_id, name) values
  ('50000000-0000-4000-a000-0000000062a1', pg_temp.tid('pr-test-a'), 'İstanbul Fabrika');
insert into public.departments (id, organization_id, name) values
  ('51000000-0000-4000-a000-0000000062a1', '50000000-0000-4000-a000-0000000062a1', 'Üretim');
insert into public.positions (id, department_id, name) values
  ('52000000-0000-4000-a000-0000000062a1', '51000000-0000-4000-a000-0000000062a1', 'Operatör');
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('5a000000-0000-4000-a000-0000000062a1', '52000000-0000-4000-a000-0000000062a1', '101', 'Ayşe', 'Demir', current_date - 100, 'indefinite', '00000000-0000-4000-a000-0000000062a1'),
  ('5a000000-0000-4000-a000-0000000062a2', '52000000-0000-4000-a000-0000000062a1', '102', 'Emre', 'Kaya', current_date - 100, 'indefinite', '00000000-0000-4000-a000-0000000062a2');

insert into public.roles (id, tenant_id, name) values
  ('54000000-0000-4000-a000-0000000062a1', pg_temp.tid('pr-test-a'), 'Yönetmelik sorumlusu');
insert into public.role_permissions (role_id, tenant_id, permission_key) values
  ('54000000-0000-4000-a000-0000000062a1', pg_temp.tid('pr-test-a'), 'policies.manage');
insert into public.role_assignments (tenant_id, user_id, role_id) values
  (pg_temp.tid('pr-test-a'), '00000000-0000-4000-a000-0000000062a2', '54000000-0000-4000-a000-0000000062a1');
insert into public.policies (id, tenant_id, name, require_ack) values
  ('6f000000-0000-4000-a000-0000000062a1', pg_temp.tid('pr-test-a'), 'Avans', true);
insert into public.policy_versions (id, tenant_id, policy_id, status, version, body, published_at) values
  ('6e000000-0000-4000-a000-0000000062a1', pg_temp.tid('pr-test-a'), '6f000000-0000-4000-a000-0000000062a1', 'published', 1, 'Metin', now() - interval '4 days');
create function pg_temp.reminders(emp text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where employee_id = emp::uuid and kind = 'policy_reminder'
$$;
grant execute on function pg_temp.reminders(text) to public;
create function pg_temp.counted() returns smallint language sql security definer as $$
  select reminder_count from private.policy_reminder_state where policy_id = '6f000000-0000-4000-a000-0000000062a1'
$$;
grant execute on function pg_temp.counted() to public;
create function pg_temp.age() returns void language sql as $$
  update public.notifications set created_at = now() - interval '4 days' where kind = 'policy_reminder';
  update private.policy_reminder_state set last_reminded_at = now() - interval '4 days';
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000062b0');
select throws_ok($$ select public.remind_policy('6f000000-0000-4000-a000-0000000062a1') $$, '42501', 'forbidden',
  'another firm cannot remind');
select throws_ok($$ select * from public.policy_ack_report('6f000000-0000-4000-a000-0000000062a1') $$, '42501', 'forbidden',
  'another firm cannot read the report');
update public.policies set review_date = current_date where id = '6f000000-0000-4000-a000-0000000062a1';
select pg_temp.as_user('00000000-0000-4000-a000-0000000062a1');
select throws_ok($$ select public.remind_policy('6f000000-0000-4000-a000-0000000062a1') $$, '42501', 'forbidden',
  'an employee cannot remind');

select pg_temp.as_user('00000000-0000-4000-a000-0000000062a0');
select is((select review_date from public.policies where id = '6f000000-0000-4000-a000-0000000062a1'), null,
  'another firm did not set the review date');
select is(public.remind_policy('6f000000-0000-4000-a000-0000000062a1', array['5a000000-0000-4000-a000-0000000062a1']::uuid[]), 1,
  'one person is reminded');
select is(public.remind_policy('6f000000-0000-4000-a000-0000000062a1'), 1, 'the rest, not the one reminded today');
select is((select department || '/' || job from public.policy_ack_report('6f000000-0000-4000-a000-0000000062a1')
  where full_name = 'Ayşe Demir'), 'Üretim/Operatör', 'the report names department and job');
select ok((select has_account from public.policy_ack_report('6f000000-0000-4000-a000-0000000062a1')
  where full_name = 'Ayşe Demir'), 'and whether there is an account to remind');
select isnt((select reminded_at from public.policy_ack_report('6f000000-0000-4000-a000-0000000062a1')
  where full_name = 'Ayşe Demir'), null, 'and when the person was reminded');
select throws_ok($$ select * from private.policy_reminder_state $$, '42501', null, 'the counters are not readable');
select lives_ok($$ update public.policies set ack_auto_remind = true, review_date = current_date + 10
  where id = '6f000000-0000-4000-a000-0000000062a1' $$, 'a manager sets the automatic reminder and the date');

select pg_temp.as_user('00000000-0000-4000-a000-0000000062a1');
select public.ack_policy('6f000000-0000-4000-a000-0000000062a1', 1);
reset role;
select is((select count(*) from public.notifications where employee_id = '5a000000-0000-4000-a000-0000000062a1'
  and kind = 'policy_reminder' and read_at is null), 0::bigint, 'confirming reads the reminder');

update public.notifications set created_at = now() - interval '4 days' where kind = 'policy_reminder';
select private.run_policy_reminders();
select is(pg_temp.reminders('5a000000-0000-4000-a000-0000000062a2'), 2::bigint, 'the daily run reminds the unconfirmed');
select is(pg_temp.reminders('5a000000-0000-4000-a000-0000000062a1'), 1::bigint, 'not the one who confirmed');
select is(pg_temp.counted(), 1::smallint, 'and counts it');
update public.notifications set created_at = now() - interval '4 days' where kind = 'policy_reminder';
select private.run_policy_reminders();
select is(pg_temp.reminders('5a000000-0000-4000-a000-0000000062a2'), 2::bigint, 'not again within three days');
select is((select count(*) from public.notifications where kind = 'policy_review'
  and employee_id = '5a000000-0000-4000-a000-0000000062a2'), 1::bigint, 'the manager is told of the review date once');
select pg_temp.age(); select private.run_policy_reminders();
select pg_temp.age(); select private.run_policy_reminders();
select pg_temp.age(); select private.run_policy_reminders();
select is(pg_temp.reminders('5a000000-0000-4000-a000-0000000062a2'), 4::bigint, 'one by hand and three automatic, no more');

update public.policy_versions set status = 'archived', version = 1 where id = '6e000000-0000-4000-a000-0000000062a1';
insert into public.policy_versions (tenant_id, policy_id, body) values
  (pg_temp.tid('pr-test-a'), '6f000000-0000-4000-a000-0000000062a1', 'Yeni');
update public.policy_versions set status = 'published', version = 2, published_at = now()
  where policy_id = '6f000000-0000-4000-a000-0000000062a1' and status = 'draft';
select is(pg_temp.counted(), 0::smallint, 'a new version starts again');
select ok(private.push_topic('policy_reminder') = 'documents', 'the reminder follows the documents push topic');

select * from finish();
rollback;
