-- Chat: reminders and tasks from messages. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000058a0', 'cn-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a1', 'cn-ik@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a2', 'cn-finans@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a3', 'cn-mobil@example.invalid'),
  ('00000000-0000-4000-a000-0000000058b0', 'cn-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cn-test-a', '00000000-0000-4000-a000-0000000058a0');
select create_tenant_with_owner('Başka Firma', 'cn-test-b', '00000000-0000-4000-a000-0000000058b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.tid('cn-test-a'), u.id from auth.users u
where u.email in ('cn-ik@example.invalid', 'cn-finans@example.invalid', 'cn-mobil@example.invalid');
insert into public.roles (tenant_id, name) values (pg_temp.tid('cn-test-a'), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, unnest(array['panel.access', 'chat.groups']) from public.roles where tenant_id = pg_temp.tid('cn-test-a') and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u::uuid, r.id from public.roles r,
    unnest(array['00000000-0000-4000-a000-0000000058a1', '00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']) u
  where r.tenant_id = pg_temp.tid('cn-test-a') and r.name = 'Ofis';

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cn-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cn-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000058a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('cn-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select '50000000-0000-4000-a000-0000000058a1', v.no, v.first, 'Deneme', date '2025-01-01', 'indefinite',
  ('00000000-0000-4000-a000-0000000058' || v.u)::uuid
from (values ('A1', 'İpek', 'a1'), ('A2', 'Selin', 'a2'), ('A3', 'Burak', 'a3')) v(no, first, u);

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000058' || uid,
    'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;
create temp table c (k text primary key, id uuid);
grant all on c to authenticated;
create function pg_temp.c() returns uuid language sql as $$ select id from c where k = 'group' $$;
create function pg_temp.m(n int) returns uuid language sql as $$ select ('58000000-0000-4000-a000-00000000000' || n)::uuid $$;
grant execute on function pg_temp.c(), pg_temp.m(int) to authenticated;

set local role authenticated;
select pg_temp.as_user('a1');
insert into c select 'group', public.chat_start(pg_temp.tid('cn-test-a'),
  array['00000000-0000-4000-a000-0000000058a2']::uuid[], 'Satış');
select public.chat_send(pg_temp.c(), pg_temp.m(1), 'fiyat listesi');
select public.chat_send(pg_temp.c(), pg_temp.m(2), 'silinecek');

-- Reminders
select throws_ok($$ select public.chat_remind(pg_temp.m(1), now() - interval '1 hour') $$, '22023', null,
  'not in the past');
select public.chat_remind(pg_temp.m(1), now() + interval '1 hour');
select public.chat_remind(pg_temp.m(2), now() + interval '1 hour');
select is((select count(*)::int from public.chat_reminders_of(pg_temp.c())), 2, 'two reminders');
select public.chat_delete(pg_temp.m(2));
select is((select count(*)::int from public.chat_reminders_of(pg_temp.c())), 1, 'deleting the message takes it away');
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_reminders_of(pg_temp.c())), 0, 'reminders are private');

reset role;
select is(private.run_chat_reminders(now()), 0, 'nothing is due yet');
select is(private.run_chat_reminders(now() + interval '2 hours'), 1, 'the due one is sent');
select is(private.run_chat_reminders(now() + interval '2 hours'), 0, 'once');
select is((select data ->> 'message' from public.notifications where kind = 'chat_reminder'
  and tenant_id = pg_temp.tid('cn-test-a')), pg_temp.m(1)::text, 'and points to the message');

-- Tasks
set local role authenticated;
select pg_temp.as_user('a1');
select throws_ok($$ select public.chat_task_create(pg_temp.m(1), 'Listeyi güncelle',
  '00000000-0000-4000-a000-0000000058a3') $$, '22023', null, 'only a member can be given a task');
insert into c select 'task', public.chat_task_create(pg_temp.m(1), '  Listeyi güncelle ',
  '00000000-0000-4000-a000-0000000058a2', current_date + 2);
select is((select count(*)::int from public.chat_my_tasks(pg_temp.tid('cn-test-a'))), 0, 'not the creator''s');
select pg_temp.as_user('a2');
select is((select array[title, conversation_id::text] from public.chat_my_tasks(pg_temp.tid('cn-test-a'))),
  array['Listeyi güncelle', pg_temp.c()::text], 'the assignee has it, with the conversation');
select throws_ok($$ select public.chat_task_close((select id from c where k = 'task'), true) $$, '42501', null,
  'the assignee does not delete');
reset role;
select is((select count(*)::int from public.notifications where kind = 'chat_task'
  and tenant_id = pg_temp.tid('cn-test-a')), 1, 'the assignee is told');

set local role authenticated;
select pg_temp.as_user('b0');
select throws_ok($$ select public.chat_task_close((select id from c where k = 'task')) $$, '42501', null,
  'another firm cannot close it');
select throws_ok($$ select * from public.chat_tasks_of(pg_temp.c()) $$, '42501', null, 'nor read it');
select throws_ok($$ select public.chat_remind(pg_temp.m(1), now() + interval '1 hour') $$, '42501', null,
  'nor set a reminder');

select pg_temp.as_user('a2');
select public.chat_task_close((select id from c where k = 'task'));
select is((select array[done, can_close] from public.chat_tasks_of(pg_temp.c())), array[true, false], 'closed');
select pg_temp.as_user('a1');
select public.chat_delete(pg_temp.m(1));
reset role;
select is((select count(*)::int from private.chat_tasks where tenant_id = pg_temp.tid('cn-test-a')), 1,
  'the task stays when its message is deleted');

-- Kept as long as the firm keeps chat: closed ones leave, open ones wait.
update private.chat_tasks set created_at = now() - interval '2 months' where tenant_id = pg_temp.tid('cn-test-a');
update public.tenants set chat_retention_months = 1 where id = pg_temp.tid('cn-test-a');
insert into private.chat_tasks (tenant_id, conversation_id, created_by, assignee_id, title, created_at)
select tenant_id, conversation_id, created_by, assignee_id, 'Açık kalan', now() - interval '2 months'
from private.chat_tasks where tenant_id = pg_temp.tid('cn-test-a');
select private.chat_cleanup();
select is((select array_agg(title) from private.chat_tasks where tenant_id = pg_temp.tid('cn-test-a')),
  array['Açık kalan'], 'the closed task is cleaned, the open one stays');

-- No push for chat.
insert into private.push_tokens (user_id, token, platform)
values ('00000000-0000-4000-a000-0000000058a2', 'ExponentPushToken[test-chat-tasks]', 'ios');
insert into public.notifications (tenant_id, employee_id, kind, data)
select tenant_id, id, k, '{}' from public.employees, unnest(array['chat_task', 'chat_reminder', 'chat_mention']) k
where user_id = '00000000-0000-4000-a000-0000000058a2';
select is((select count(*)::int from private.outbox where tenant_id = pg_temp.tid('cn-test-a')
  and channel = 'push' and template like 'chat%'), 0, 'chat never queues a push');

set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_set_rules(pg_temp.c(), p_send_admins => true);
select public.chat_send(pg_temp.c(), pg_temp.m(3), 'duyuru');
select pg_temp.as_user('a2');
select throws_ok($$ select public.chat_task_create(pg_temp.m(3), 'x', '00000000-0000-4000-a000-0000000058a2') $$,
  '42501', null, 'only who may write makes a task');
select pg_temp.as_user('a1');
select lives_ok($$ select public.chat_task_create(pg_temp.m(3), 'x', '00000000-0000-4000-a000-0000000058a2') $$,
  'the admin does');

select * from finish();
rollback;
