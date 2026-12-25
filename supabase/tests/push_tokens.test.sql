-- Push tokens and queue (F3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000031a0', 'pt-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a1', 'pt-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a2', 'pt-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a3', 'pt-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000031b0', 'pt-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pt-test-a', '00000000-0000-4000-a000-0000000031a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pt-test-a' and u.email in ('pt-gm@example.invalid', 'pt-mgr@example.invalid', 'pt-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'pt-test-b', '00000000-0000-4000-a000-0000000031b0');
-- The result must not depend on the hour the test runs at (quiet_hours.test.sql covers the wait).
update public.tenants set quiet_from = null, quiet_until = null where slug like 'pt-test-%';

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('pt-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('pt-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('pt-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000031a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('pt-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000031a2', (select id from public.departments where tenant_id = pg_temp.tid('pt-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000031a1'),
  ('50000000-0000-4000-a000-0000000031a3', (select id from public.departments where tenant_id = pg_temp.tid('pt-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000031a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000031a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000031a1'),
  ('50000000-0000-4000-a000-0000000031a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000031a2'),
  ('50000000-0000-4000-a000-0000000031a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000031a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;




set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a3');
select lives_ok($$select public.register_push_token('ExponentPushToken[abcdefghij123]', 'ios')$$, 'a person registers a device');
select throws_ok($$select public.register_push_token('not-a-token', 'ios')$$, '23514', null, 'a malformed token is refused');
reset role;
select is((select count(*)::int from private.push_tokens where token = 'ExponentPushToken[abcdefghij123]'), 1, 'one token stored');

-- someone else cannot remove it
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a2');
select public.remove_push_token('ExponentPushToken[abcdefghij123]');
reset role;
select is((select count(*)::int from private.push_tokens where token = 'ExponentPushToken[abcdefghij123]'), 1, 'another person cannot remove the token');

-- a notification for the person with a token queues a push; for one without, nothing
insert into public.notifications (tenant_id, employee_id, kind, data) values
  (pg_temp.tid('pt-test-a'), pg_temp.emp('ST'), 'approval_decided', '{"decision": "approved"}'),
  (pg_temp.tid('pt-test-a'), pg_temp.emp('MD'), 'approval_decided', '{}');
select is((select count(*)::int from private.outbox where channel = 'push' and tenant_id = pg_temp.tid('pt-test-a')), 1, 'only the person with a token gets a push');

select is((select tokens[1] from public.claim_push(100) where tenant_slug = 'pt-test-a'), 'ExponentPushToken[abcdefghij123]', 'the sender gets the token');
select is((select count(*)::int from public.claim_push(100) where tenant_slug = 'pt-test-a'), 0, 'a leased push is not handed out twice');

-- what a tapped push opens travels with it, and nothing else of the notification does
insert into public.notifications (tenant_id, employee_id, kind, data) values
  (pg_temp.tid('pt-test-a'), pg_temp.emp('ST'), 'checklist_comment', '{"title": "Yeni yorum", "run_id": "r-1", "task_id": "t-1"}'),
  (pg_temp.tid('pt-test-a'), pg_temp.emp('ST'), 'announcement', '{"title": "Toplantı", "announcement_id": "a-1"}');
create temp table pushed as select kind, data - 'tenant_id' as data, data ->> 'tenant_id' as tenant from public.claim_push(100) where tenant_slug = 'pt-test-a';
select is((select data from pushed where kind = 'checklist_comment'), '{"title": "Yeni yorum", "task_id": "t-1"}'::jsonb, 'a comment push carries the task');
select is((select data from pushed where kind = 'announcement'), '{"title": "Toplantı", "announcement_id": "a-1"}'::jsonb, 'an announcement push carries the announcement');
select is((select count(*)::int from pushed where tenant = pg_temp.tid('pt-test-a')::text), 2, 'every push carries the permanent id of the firm');

insert into public.notifications (tenant_id, employee_id, kind, data) values
  (pg_temp.tid('pt-test-a'), pg_temp.emp('ST'), 'flow_message', '{"heading": "Belge", "text": "Gizli", "own": true}');
select is((select data - 'tenant_id' from public.claim_push(100) where tenant_slug = 'pt-test-a'), '{"own": true}'::jsonb,
  'a message push says whose request it is about, not what the message says');

select public.drop_push_token('ExponentPushToken[abcdefghij123]');
select is((select count(*)::int from private.push_tokens where token = 'ExponentPushToken[abcdefghij123]'), 0, 'a dead token is dropped');

set local role authenticated;
select throws_ok($$select * from public.claim_push(1)$$, '42501', null, 'signed-in users cannot claim pushes');
reset role;

select * from finish();
rollback;
