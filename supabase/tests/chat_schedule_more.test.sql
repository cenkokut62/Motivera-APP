-- Chat: scheduled files, quotes and edits. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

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

-- A file of mine, and one of somebody else's, both old enough for the file job.
reset role;
insert into storage.objects (bucket_id, name, owner_id, created_at, metadata)
select 'chat-files', pg_temp.tid('cn-test-a') || '/' || pg_temp.c() || '/' || v.n, v.o, now() - interval '2 days',
  '{"mimetype":"application/pdf","size":10}'
from (values ('mine.pdf', '00000000-0000-4000-a000-0000000058a1'),
  ('theirs.pdf', '00000000-0000-4000-a000-0000000058a2')) v(n, o);
create function pg_temp.f(n text) returns jsonb language sql security definer as $$
  select jsonb_build_array(jsonb_build_object('path', pg_temp.tid('cn-test-a') || '/' || pg_temp.c() || '/' || n, 'name', n))
$$;
create function pg_temp.swept() returns boolean language sql security definer as $$
  select exists (select 1 from public.anonymized_tenant_files() where name like '%/' || pg_temp.c() || '/mine.pdf')
$$;
grant execute on function pg_temp.f(text), pg_temp.swept() to authenticated;
set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_send(pg_temp.c(), pg_temp.m(1), 'Plan hazır mı?');

select throws_ok($$ select public.chat_schedule(pg_temp.c(), pg_temp.m(2), 'x', now() + interval '1 hour',
  p_files => pg_temp.f('theirs.pdf')) $$, '22023', null, 'another person''s file is refused');
select public.chat_schedule(pg_temp.c(), pg_temp.m(2), '', now() + interval '1 hour', p_reply_to => pg_temp.m(1),
  p_files => pg_temp.f('mine.pdf'));
select is((select body from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))), '', 'files alone can wait');
reset role;
select ok(not pg_temp.swept(), 'the file job leaves a waiting file');
update private.chat_scheduled set failed = 'Mesaj gönderilemedi' where id = pg_temp.m(2);
set local role authenticated;
select pg_temp.as_user('a2');
select is(public.chat_reschedule(pg_temp.m(2), 'benim', now() + interval '2 hours'), false, 'nobody else edits it');
select pg_temp.as_user('a1');
select is(public.chat_reschedule(pg_temp.m(2), 'Ektedir', now() + interval '2 hours'), true, 'its writer does');
select ok((select failed is null and body = 'Ektedir' from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))),
  'and it waits again');
reset role;
select is(private.run_chat_scheduled(now() + interval '3 hours'), 1, 'sent');
select is((select reply_to from private.chat_messages where id = pg_temp.m(2)), pg_temp.m(1), 'with its quote');
select is((select count(*)::int from private.chat_files where message_id = pg_temp.m(2)), 1, 'and its file');
set local role authenticated;
select pg_temp.as_user('a1');
select is(public.chat_reschedule(pg_temp.m(2), 'geç', now() + interval '1 hour'), false, 'a sent one cannot be edited');

-- "@herkes" stays meant when only the time changes; who is meant is what the panel says.
select public.chat_schedule(pg_temp.c(), pg_temp.m(4), '@herkes yarın', now() + interval '1 hour',
  array['00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']::uuid[]);
select public.chat_reschedule(pg_temp.m(4), '@herkes yarın', now() + interval '2 hours',
  array['00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']::uuid[]);
select is((select cardinality(mentions) from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))), 2, 'both stay');
select public.chat_reschedule(pg_temp.m(4), 'yarın', now() + interval '2 hours');
select is((select cardinality(mentions) from public.chat_scheduled_of(pg_temp.tid('cn-test-a'))), 0, 'and can go');
select public.chat_unschedule(pg_temp.m(4));

-- Cancelled: the file is the job's again.
select public.chat_schedule(pg_temp.c(), pg_temp.m(3), '', now() + interval '1 hour', p_files => pg_temp.f('mine.pdf'));
select public.chat_unschedule(pg_temp.m(3));
reset role;
delete from private.chat_files where message_id = pg_temp.m(2);
select ok(pg_temp.swept(), 'a cancelled file is swept');

select * from finish();
rollback;
