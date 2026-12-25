-- Push preferences (doc §12): groups a person switches off, and what always arrives. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000044a0', 'pp-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000044a1', 'pp-staff@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pp-test-a', '00000000-0000-4000-a000-0000000044a0');
create function pg_temp.tid() returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'pp-test-a'
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000044' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid(), '00000000-0000-4000-a000-0000000044a1');
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (department_id, name) select id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select id, 'ST', 'Burak', 'Yıldız', '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000044a1'
from public.positions where tenant_id = pg_temp.tid();
insert into private.push_tokens (token, user_id, platform)
values ('ExponentPushToken[pptestpptest1]', '00000000-0000-4000-a000-0000000044a1', 'ios');
create function pg_temp.tell(k text) returns int language sql security definer as $$
  insert into public.notifications (tenant_id, employee_id, kind)
  select tenant_id, id, k from public.employees where employee_no = 'ST' and tenant_id = pg_temp.tid();
  select count(*)::int from private.outbox where channel = 'push' and template = k and tenant_id = pg_temp.tid();
$$;

select ok(not has_table_privilege('authenticated', 'private.push_mutes', 'select'), 'the table is closed to clients');
set local role authenticated;
select pg_temp.as_user('a1');
select is((select string_agg(topic, ',') from public.my_push_topics() where enabled),
  'requests,announcements,celebrations,documents,tasks', 'everything starts on');
select lives_ok($$select public.set_push_topic('announcements', false)$$, 'a person switches a group off');
select lives_ok($$select public.set_push_topic('announcements', false)$$, 'twice is fine');
select throws_ok($$select public.set_push_topic('approvals', false)$$, '23514', null, 'approvals cannot be switched off');
select is((select string_agg(topic, ',') from public.my_push_topics() where not enabled), 'announcements', 'the choice is kept');
select pg_temp.as_user('a0');
select is((select count(*)::int from public.my_push_topics() where not enabled), 0, 'it is only theirs');
reset role;

select is(pg_temp.tell('announcement'), 0, 'a muted group sends no push');
select is((select count(*)::int from public.notifications where kind = 'announcement' and tenant_id = pg_temp.tid()), 1,
  'the in-app notification still arrives');
select is(pg_temp.tell('approval_requested') + pg_temp.tell('checklist_task'), 2, 'approvals and other groups still push');
set local role authenticated;
select pg_temp.as_user('a1');
select public.set_push_topic('announcements', true);
reset role;
select is(pg_temp.tell('announcement'), 1, 'switched on again, it pushes');

-- A kind added later without a decision here is always sent: this list must be looked at then.
-- chat_mention and quota_over are listed but never pushed: queue_push leaves them out.
select is((select string_agg(k, ',' order by k) from (
    select (regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g'))[1] k from pg_constraint
    where conname = 'notifications_kind_check') x where private.push_topic(k) is null),
  'account_deletion,approval_escalated,approval_reminder,approval_requested,chat_mention,flow_failed,iban_requested,owner_changed,owner_declined,owner_offer,quota_over,report_ready,support_session,test',
  'kinds that cannot be switched off');

select * from finish();
rollback;
