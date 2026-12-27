-- Chat: reply threads. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(21);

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
select public.chat_send(pg_temp.c(), pg_temp.m(1), 'hedefler');
select pg_temp.as_user('a2');
select public.chat_mark_read(pg_temp.c(), clock_timestamp());
select public.chat_send(pg_temp.c(), pg_temp.m(2), 'konuşalım', null, '[]', null, false, false, pg_temp.m(1));

select is((select array_agg(body order by created_at) from public.chat_messages_of(pg_temp.c()) where event is null),
  array['hedefler'], 'a reply stays out of the conversation');
select is((select array_agg(body order by created_at) from public.chat_thread_of(pg_temp.m(1))),
  array['hedefler', 'konuşalım'], 'the thread has the first message and the reply');
select is(public.chat_root(pg_temp.m(2)), pg_temp.m(1), 'a reply knows its thread');
select is(public.chat_root(pg_temp.m(1)), null::uuid, 'the first message is in the conversation');
select throws_ok($$ select public.chat_send(pg_temp.c(), pg_temp.m(3), 'iç içe', null, '[]', null, false, false,
  pg_temp.m(2)) $$, '42501', 'forbidden', 'no thread inside a thread');

select pg_temp.as_user('a1');
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 1, 'the author follows the thread');
select is((select array[replies, unread] from public.chat_threads_of(pg_temp.c(), '-infinity')), array[1, 1],
  'one reply, not seen');
select is((select last ->> 'body' from public.chat_list(pg_temp.tid('cn-test-a'))), 'hedefler',
  'the list previews the conversation, not the thread');
select public.chat_mark_read(pg_temp.c(), clock_timestamp());
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 1,
  'reading the conversation does not read the thread');
select public.chat_thread_read(pg_temp.m(1));
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 0, 'opening the thread does');

-- Added later: the thread started before they came
select public.chat_add(pg_temp.c(), array['00000000-0000-4000-a000-0000000058a3']::uuid[]);
select pg_temp.as_user('a3');
select throws_ok($$ select * from public.chat_thread_of(pg_temp.m(1)) $$, '42501', 'forbidden',
  'no thread from before joining');
select public.chat_send(pg_temp.c(), pg_temp.m(4), 'yeni mesaj');

-- A reply that mentions the late joiner: still out of their reach
select pg_temp.as_user('a2');
select public.chat_send(pg_temp.c(), pg_temp.m(5), 'gizli yanıt', null, '[]',
  array['00000000-0000-4000-a000-0000000058a3']::uuid[], false, false, pg_temp.m(1));
select public.chat_pin(pg_temp.m(5), true);
select pg_temp.as_user('a3');
select is((select count(*)::int from public.chat_search(pg_temp.tid('cn-test-a'), 'gizli')), 0, 'not in search');
select is((select count(*)::int from public.chat_mentions(pg_temp.tid('cn-test-a'))), 0, 'not in mentions');
select is((select count(*)::int from public.chat_pins(pg_temp.c())), 0, 'not in pins');
select throws_ok($$ select public.chat_react(pg_temp.m(5), 'done') $$, '42501', 'forbidden', 'nor reacted to');
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 0, 'nor counted');

-- Who follows: a mention makes a follower, a plain member is not one
select pg_temp.as_user('a1');
select public.chat_thread_read(pg_temp.m(1));
select public.chat_mark_read(pg_temp.c(), clock_timestamp());
select public.chat_send(pg_temp.c(), pg_temp.m(6), 'ikinci konu');
select public.chat_send(pg_temp.c(), pg_temp.m(7), 'bak', null, '[]',
  array['00000000-0000-4000-a000-0000000058a3']::uuid[], false, false, pg_temp.m(6));
select pg_temp.as_user('a3');
select public.chat_mark_read(pg_temp.c(), clock_timestamp());
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 1, 'a mentioned person follows');
select pg_temp.as_user('a2');
select public.chat_mark_read(pg_temp.c(), clock_timestamp());
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a'))), 0, 'who does not follow counts nothing');

-- Not a member, another firm
select pg_temp.as_user('b0');
select throws_ok($$ select * from public.chat_thread_of(pg_temp.m(1)) $$, '42501', null, 'another firm cannot read');
select throws_ok($$ select public.chat_root(pg_temp.m(2)) $$, '42501', null, 'nor ask where a message is');
select throws_ok($$ select public.chat_thread_read(pg_temp.m(1)) $$, '42501', null, 'nor mark it');

select * from finish();
rollback;
