-- Chat: scheduled messages, pins, unread and search filters. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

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
  array['00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']::uuid[], 'Satış');

-- Scheduled
select public.chat_schedule(pg_temp.c(), pg_temp.m(1), 'Yarın toplantı var', now() + interval '1 hour');
select pg_temp.as_user('a2');
select public.chat_schedule(pg_temp.c(), pg_temp.m(2), 'Ben de geliyorum', now() + interval '1 hour');
select is((select count(*)::int from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))), 1, 'only my own');
select public.chat_unschedule(pg_temp.m(1));
select pg_temp.as_user('a1');
select is((select count(*)::int from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))), 1, 'nobody else cancels it');
select throws_ok($$ select public.chat_schedule(pg_temp.c(), pg_temp.m(3), 'x', now() - interval '1 minute') $$,
  '22023', null, 'not in the past');
select throws_ok($$ select private.run_chat_scheduled() $$, '42501', null, 'the job is not callable');
reset role;
-- a2's row fails: the group becomes admins only. a1's still goes.
update private.chat_conversations set send_admins_only = true where id = pg_temp.c();
select is(private.run_chat_scheduled(now() + interval '2 hours'), 1, 'one is sent');
select is((select author_id from private.chat_messages where id = pg_temp.m(1)),
  '00000000-0000-4000-a000-0000000058a1'::uuid, 'as its writer');
select ok((select failed is not null from private.chat_scheduled where id = pg_temp.m(2)), 'the other says why');
update private.chat_conversations set send_admins_only = false where id = pg_temp.c();
set local role authenticated;
select pg_temp.as_user('a3');
select public.chat_schedule(pg_temp.c(), pg_temp.m(4), 'Ayrılmadan', now() + interval '1 hour');
select public.chat_remove(pg_temp.c(), '00000000-0000-4000-a000-0000000058a3');
reset role;
select is((select count(*)::int from private.chat_scheduled where id = pg_temp.m(4)), 0, 'leaving drops them');

-- Pin and unread
set local role authenticated;
select pg_temp.as_user('a2');
select public.chat_pin_chat(pg_temp.c(), true);
select ok((select pinned from public.chat_list(pg_temp.tid('cn-test-a')) where id = pg_temp.c()), 'pinned for me');
select pg_temp.as_user('a1');
select ok((select not pinned from public.chat_list(pg_temp.tid('cn-test-a')) where id = pg_temp.c()), 'not for others');
select pg_temp.as_user('a2');
select public.chat_mark_read(pg_temp.c(), now() + interval '1 day');
reset role;
create temp table seen on commit drop as select last_read_at from private.chat_members
  where conversation_id = pg_temp.c() and user_id = '00000000-0000-4000-a000-0000000058a2';
set local role authenticated;
select public.chat_mark_unread(pg_temp.m(1));
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a')) where id = pg_temp.c()), 1, 'unread again');
reset role;
select is((select m.last_read_at from private.chat_members m where m.conversation_id = pg_temp.c()
  and m.user_id = '00000000-0000-4000-a000-0000000058a2'), (select last_read_at from seen), 'receipts do not move');
set local role authenticated;
select public.chat_mark_read(pg_temp.c(), now() + interval '1 day');
select is((select unread from public.chat_list(pg_temp.tid('cn-test-a')) where id = pg_temp.c()), 0, 'reading clears it');

-- A file-only message is found by its name and reads as it.
reset role;
insert into private.chat_messages (id, conversation_id, tenant_id, author_id, body)
values (pg_temp.m(6), pg_temp.c(), pg_temp.tid('cn-test-a'), '00000000-0000-4000-a000-0000000058a1', '');
insert into private.chat_files (path, tenant_id, message_id, file_name, mime, size)
values ('t/puantaj', pg_temp.tid('cn-test-a'), pg_temp.m(6), 'Puantaj.pdf', 'application/pdf', 10);
set local role authenticated;
select is((select body from public.chat_search(pg_temp.tid('cn-test-a'), 'puantaj')), 'Puantaj.pdf', 'by file name');

-- A late cancel says so; an old failure is dropped.
select pg_temp.as_user('a1');
select ok(not public.chat_unschedule(pg_temp.m(1)), 'already sent');
reset role;
select private.run_chat_scheduled(now() + interval '40 days');
select is((select count(*)::int from private.chat_scheduled where id = pg_temp.m(2)), 0, 'old failures go');
set local role authenticated;
select pg_temp.as_user('a2');

-- Search
select is((select count(*)::int from public.chat_search(pg_temp.tid('cn-test-a'), '',
  '00000000-0000-4000-a000-0000000058a1')), 2, 'by writer');
select is((select count(*)::int from public.chat_search(pg_temp.tid('cn-test-a'), 'toplantı', null, null, true)), 0,
  'with a file only');
select pg_temp.as_user('a3');
select is((select count(*)::int from public.chat_search(pg_temp.tid('cn-test-a'), 'toplantı')), 0,
  'someone who left finds nothing');
select pg_temp.as_user('b0');
select throws_ok($$ select public.chat_schedule(pg_temp.c(), pg_temp.m(5), 'x', now() + interval '1 hour') $$,
  '42501', null, 'another firm cannot schedule');

select * from finish();
rollback;
