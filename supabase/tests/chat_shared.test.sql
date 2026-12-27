-- Chat: files, links and the member record. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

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

-- a3 joins after the first message.
set local role authenticated;
select pg_temp.as_user('a1');
insert into c select 'group', public.chat_start(pg_temp.tid('cn-test-a'),
  array['00000000-0000-4000-a000-0000000058a2']::uuid[], 'Satış');
reset role;
insert into private.chat_messages (id, conversation_id, tenant_id, author_id, body, created_at)
select pg_temp.m(n), pg_temp.c(), pg_temp.tid('cn-test-a'), '00000000-0000-4000-a000-0000000058a1',
  'Bakın https://motivera.app/yardim', now() - make_interval(hours => 3 - n) from generate_series(1, 2) n;
insert into private.chat_files (path, tenant_id, message_id, file_name, mime, size)
select 't/' || n, pg_temp.tid('cn-test-a'), pg_temp.m(n), 'dosya' || n || '.pdf', 'application/pdf', 10
from generate_series(1, 2) n;
update private.chat_members set joined_at = now() - interval '5 hours' where conversation_id = pg_temp.c();
set local role authenticated;
select public.chat_add(pg_temp.c(), array['00000000-0000-4000-a000-0000000058a3']::uuid[]);
reset role;
update private.chat_members set joined_at = now() - interval '90 minutes'
where conversation_id = pg_temp.c() and user_id = '00000000-0000-4000-a000-0000000058a3';
set local role authenticated;

select is((select count(*)::int from public.chat_files_of(pg_temp.c())), 2, 'a member sees the files');
select is((select count(*)::int from public.chat_links_of(pg_temp.c())), 2, 'and the links');
select ok((select bool_and(m ->> 'employee_id' is not null) from public.chat_list(pg_temp.tid('cn-test-a')) l,
  jsonb_array_elements(l.members) m where l.id = pg_temp.c()), 'members carry their record');
select pg_temp.as_user('a3');
select is((select name from public.chat_files_of(pg_temp.c())), 'dosya2.pdf', 'nothing from before joining');
reset role;
update private.chat_messages set thread_id = pg_temp.m(1) where id = pg_temp.m(2);
set local role authenticated;
select pg_temp.as_user('a1');
select is((select thread_id from public.chat_files_of(pg_temp.c()) where name = 'dosya2.pdf'), pg_temp.m(1),
  'a file in a reply names its thread');
reset role;
update private.chat_messages set deleted_at = now(), body = null where id = pg_temp.m(2);
set local role authenticated;
select pg_temp.as_user('a3');
select is((select count(*)::int from public.chat_links_of(pg_temp.c())), 0, 'deleted and earlier ones are gone');
select pg_temp.as_user('b0');
select throws_ok($$ select public.chat_files_of(pg_temp.c()) $$, '42501', null, 'another firm cannot read files');
select throws_ok($$ select public.chat_links_of(pg_temp.c()) $$, '42501', null, 'nor links');

select * from finish();
rollback;
