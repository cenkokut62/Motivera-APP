-- Automatic messages on a new support ticket: who manages them, what the firm gets. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000059a0', 'sm-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000059c0', 'sm-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000059c1', 'sm-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000059c2', 'sm-hq-manage@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'sm-test', '00000000-0000-4000-a000-0000000059a0');
create function pg_temp.tid() returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'sm-test'
$$;
insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type)
  select pg_temp.tid(), '00000000-0000-4000-a000-0000000059a0', 'SM1', 'Selin', 'Aydın', '2025-03-01', 'indefinite'
  where not exists (select 1 from public.employees where tenant_id = pg_temp.tid());
update public.employees set first_name = 'Selin' where tenant_id = pg_temp.tid();
insert into public.hq_staff (user_id) select id from auth.users where email like 'sm-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000059c1', 'Mesaj izleme deneme'), ('20000000-0000-4000-a000-0000000059c2', 'Mesaj yönetme deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000059c1', 'hq.support.view'), ('20000000-0000-4000-a000-0000000059c2', 'hq.support.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000059c1', '20000000-0000-4000-a000-0000000059c1'),
  ('00000000-0000-4000-a000-0000000059c2', '20000000-0000-4000-a000-0000000059c2');
create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000059' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.autos(n int) returns text[] language sql as $$
  select array_agg(body order by created_at) from public.support_messages_of(('59000000-0000-4000-a000-00000000000' || n)::uuid, false)
  where event = 'auto'
$$;
delete from public.support_auto_messages;
set local role authenticated;

select pg_temp.as_user('c2', 'aal2');
select lives_ok($$insert into public.support_auto_messages (body, position) values
  ('İkinci: {{konu}} / {{firma}}', 2), ('Merhaba {{ad}}, numaranız {{numara}}', 1)$$, 'the support team writes messages');
select lives_ok($$insert into public.support_auto_messages (body, position, enabled) values ('Kapalı', 3, false)$$, 'one is switched off');
select throws_ok($$insert into public.support_auto_messages (body) values ('  ')$$, '23514', null, 'an empty one is refused');
select pg_temp.as_user('c2');
select is_empty($$select 1 from public.support_auto_messages$$, 'not without the second factor');
select pg_temp.as_user('c1', 'aal2');
select is((select count(*)::int from public.support_auto_messages), 3, 'the view permission reads them');
select throws_ok($$insert into public.support_auto_messages (body) values ('x')$$, '42501', null, 'but adds none');
select is_empty($$update public.support_auto_messages set body = 'x' returning 1$$, 'changes none');
select is_empty($$delete from public.support_auto_messages returning 1$$, 'and deletes none');
select pg_temp.as_user('c0', 'aal2');
select is_empty($$select 1 from public.support_auto_messages$$, 'other HQ people read none');

select pg_temp.as_user('a0');
select is_empty($$select 1 from public.support_auto_messages$$, 'nor does a firm');
select throws_ok($$insert into public.support_auto_messages (body) values ('x')$$, '42501', null, 'which adds none either');
select public.support_open('59000000-0000-4000-a000-000000000001', pg_temp.tid(), 'question', 'normal', 'İzin {{ad}}', 'Bakiye nerede?');
select is(pg_temp.autos(1), array['Merhaba Selin, numaranız ' || (select number from public.support_list(pg_temp.tid())),
  'İkinci: İzin {{ad}} / Deneme Gıda'], 'a new ticket gets the enabled ones in order, filled in');
select results_eq($$select status, unread, last ->> 'body' from public.support_list(pg_temp.tid())$$,
  $$values ('open', 0, 'Bakiye nerede?')$$, 'and still waits for the team');
select is((select count(*)::int from public.support_messages_of('59000000-0000-4000-a000-000000000001', false) where event = 'auto' and hq and author_name is null), 2,
  'they carry no name');
select public.support_send('59000000-0000-4000-a000-000000000001', false, gen_random_uuid(), 'Bir de bu var');
select is(array_length(pg_temp.autos(1), 1), 2, 'a later message brings no new ones');

select pg_temp.as_user('c2', 'aal2');
delete from public.support_auto_messages;
select pg_temp.as_user('a0');
select public.support_open('59000000-0000-4000-a000-000000000002', pg_temp.tid(), 'question', 'normal', 'Başka soru', 'x');
select is(pg_temp.autos(2), null, 'without messages nothing is sent');
reset role;
select isnt_empty($$select 1 from public.audit_log where table_name = 'support_auto_messages' and tenant_id is null
  and actor_user_id = '00000000-0000-4000-a000-0000000059c2'$$, 'changes are on record for HQ');

select * from finish();
rollback;
