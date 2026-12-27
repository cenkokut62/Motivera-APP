-- Chat: polls. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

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
select throws_ok($$ select public.chat_poll_create(pg_temp.c(), pg_temp.m(1), 'Gün?', array['Perşembe', ' ']) $$,
  '22023', null, 'two options at least');
select public.chat_poll_create(pg_temp.c(), pg_temp.m(1), 'Gün?', array['Perşembe', 'Cuma']);
select lives_ok($$ select public.chat_poll_create(pg_temp.c(), pg_temp.m(1), 'Gün?', array['x', 'y']) $$,
  'a retry is quiet');
select is((select options from public.chat_polls_of(pg_temp.c())), array['Perşembe', 'Cuma'], 'and changes nothing');
select public.chat_send(pg_temp.c(), pg_temp.m(2), 'düz mesaj');
select throws_ok($$ select public.chat_poll_create(pg_temp.c(), pg_temp.m(2), 'Gün?', array['x', 'y']) $$,
  '42501', null, 'a message does not become a poll');

select public.chat_vote(pg_temp.m(1), 0);
select public.chat_vote(pg_temp.m(1), 1);
select pg_temp.as_user('a2');
select public.chat_vote(pg_temp.m(1), 1);
select is((select array[counts[1], counts[2], mine] from public.chat_polls_of(pg_temp.c())), array[0, 2, 1],
  'a changed vote counts once');
select public.chat_vote(pg_temp.m(1), null);
select is((select counts[2] from public.chat_polls_of(pg_temp.c())), 1, 'and can be taken back');
select throws_ok($$ select public.chat_vote(pg_temp.m(1), 2) $$, '42501', null, 'no such option');
select throws_ok($$ select public.chat_vote(pg_temp.m(2), 0) $$, '42501', null, 'not a poll');

select pg_temp.as_user('a3');
select throws_ok($$ select public.chat_vote(pg_temp.m(1), 0) $$, '42501', null, 'not a member: no vote');
select throws_ok($$ select * from public.chat_polls_of(pg_temp.c()) $$, '42501', null, 'and no reading');
reset role;
insert into private.chat_members (conversation_id, tenant_id, user_id, joined_at)
select pg_temp.c(), pg_temp.tid('cn-test-a'), '00000000-0000-4000-a000-0000000058a3', clock_timestamp();
set local role authenticated;
select pg_temp.as_user('a3');
select throws_ok($$ select public.chat_vote(pg_temp.m(1), 0) $$, '42501', null, 'joined later: no vote');
select is((select count(*)::int from public.chat_polls_of(pg_temp.c())), 0, 'and the poll is not listed');

select pg_temp.as_user('b0');
select throws_ok($$ select public.chat_vote(pg_temp.m(1), 0) $$, '42501', null, 'another firm cannot vote');
select throws_ok($$ select * from public.chat_polls_of(pg_temp.c()) $$, '42501', null, 'nor read');

select pg_temp.as_user('a1');
select throws_ok($$ select public.chat_edit(pg_temp.m(1), 'Başka soru') $$, '22023', null, 'the question stays');
select public.chat_set_rules(pg_temp.c(), p_send_admins => true);
select pg_temp.as_user('a2');
select throws_ok($$ select public.chat_poll_create(pg_temp.c(), pg_temp.m(3), 'Gün?', array['x', 'y']) $$,
  '22023', null, 'only admins start one where only admins write');
select lives_ok($$ select public.chat_vote(pg_temp.m(1), 0) $$, 'but members vote');
select pg_temp.as_user('a1');
select public.chat_delete(pg_temp.m(1));
reset role;
select is((select count(*)::int from private.chat_poll_votes where message_id = pg_temp.m(1)), 0,
  'deleting the message takes the votes');

select * from finish();
rollback;
