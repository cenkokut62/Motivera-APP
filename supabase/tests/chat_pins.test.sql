-- Chat: pins, saves, "Okudum" and forwarding. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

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
    unnest(array['00000000-0000-4000-a000-0000000058a1', '00000000-0000-4000-a000-0000000058a2']) u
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
select public.chat_send(pg_temp.c(), pg_temp.m(1), 'önemli duyuru', null, '[]', '{}', true);
select public.chat_send(pg_temp.c(), pg_temp.m(n), 'mesaj ' || n) from generate_series(2, 5) n;

-- Pins: at most three, the oldest comes down
select public.chat_pin(pg_temp.m(n), true) from generate_series(2, 5) n;
select is((select array_agg(body) from public.chat_pins(pg_temp.c())), array['mesaj 5', 'mesaj 4', 'mesaj 3'], 'three pins, newest first');
select public.chat_pin(pg_temp.m(5), false);
select is((select count(*)::int from public.chat_pins(pg_temp.c())), 2, 'unpinned');

-- Saves are private
select public.chat_save(pg_temp.m(2), true);
select public.chat_save(pg_temp.m(2), true);
select is((select array_agg(body) from public.chat_saved(pg_temp.tid('cn-test-a'))), array['mesaj 2'], 'saved once');
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_saved(pg_temp.tid('cn-test-a'))), 0, 'only for the one who saved');

-- Okudum
select is((select array[ack_count, ack_total] from public.chat_marks_of(pg_temp.c(), '-infinity') where message_id = pg_temp.m(1)),
  array[0, 1], 'one person to acknowledge');
select public.chat_ack(pg_temp.m(1));
select public.chat_ack(pg_temp.m(1));
select ok((select acked and ack_count = 1 and ack_users = array['00000000-0000-4000-a000-0000000058a2']::uuid[] from public.chat_marks_of(pg_temp.c(), '-infinity') where message_id = pg_temp.m(1)), 'acknowledged once');
select throws_ok($$select public.chat_ack(pg_temp.m(2))$$, '42501', null, 'only important messages');
select pg_temp.as_user('a1');
select throws_ok($$select public.chat_ack(pg_temp.m(1))$$, '42501', null, 'not the author');
select public.chat_edit(pg_temp.m(1), 'değişen duyuru');
select is((select ack_count from public.chat_marks_of(pg_temp.c(), '-infinity') where message_id = pg_temp.m(1)), 0, 'an edit asks again');

-- Forwarding: a name in the text tells nobody
select public.chat_send(pg_temp.c(), pg_temp.m(6), '@Selin Deneme bak', null, '[]', '{}', false, true);
select ok((select forwarded from public.chat_marks_of(pg_temp.c(), '-infinity') where message_id = pg_temp.m(6)), 'marked forwarded');
reset role;
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid('cn-test-a') and kind = 'chat_mention'), 0, 'and notifies nobody');
set local role authenticated;

-- Deleting clears everything
select public.chat_pin(pg_temp.m(2), true);
select public.chat_delete(pg_temp.m(2));
select is((select count(*)::int from public.chat_saved(pg_temp.tid('cn-test-a')))
  + (select count(*)::int from public.chat_pins(pg_temp.c()) where id = pg_temp.m(2)), 0, 'a deleted message is neither saved nor pinned');
select throws_ok($$select public.chat_save(pg_temp.m(2), true)$$, '42501', null, 'nor can it be saved again');

-- Admins-only writing: members read, save and acknowledge but do not pin
select public.chat_set_rules(pg_temp.c(), true);
select pg_temp.as_user('a2');
select throws_ok($$select public.chat_pin(pg_temp.m(3), true)$$, '42501', null, 'a member cannot pin there');
select lives_ok($$select public.chat_save(pg_temp.m(3), true)$$, 'but saves');

-- Outsiders
select pg_temp.as_user('a0');
select throws_ok($$select public.chat_pin(pg_temp.m(3), true)$$, '42501', null, 'the owner outside the group cannot pin');
select throws_ok($$select public.chat_save(pg_temp.m(3), true)$$, '42501', null, 'nor save');
select throws_ok($$select public.chat_ack(pg_temp.m(1))$$, '42501', null, 'nor acknowledge');
select throws_ok($$select * from public.chat_marks_of(pg_temp.c(), '-infinity')$$, '42501', null, 'nor see marks');
select throws_ok($$select * from public.chat_pins(pg_temp.c())$$, '42501', null, 'nor pins');
select pg_temp.as_user('b0');
select throws_ok($$select * from public.chat_saved(pg_temp.tid('cn-test-a'))$$, '42501', null, 'another firm has no saved list');
select throws_ok($$select public.chat_save(pg_temp.m(3), true)$$, '42501', null, 'and cannot save');

-- A late joiner sees nothing from before
reset role;
update private.chat_members set joined_at = now() + interval '1 hour' where user_id = '00000000-0000-4000-a000-0000000058a2';
set local role authenticated;
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_pins(pg_temp.c())) + (select count(*)::int from public.chat_saved(pg_temp.tid('cn-test-a')))
  + (select count(*)::int from public.chat_marks_of(pg_temp.c(), '-infinity')), 0, 'no pins, saves or marks');
select throws_ok($$select public.chat_ack(pg_temp.m(1))$$, '42501', null, 'and no acknowledging');

select * from finish();
rollback;
