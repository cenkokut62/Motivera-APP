-- Chat: leave status, mentions and the online topic. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000057a0', 'cp-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000057a1', 'cp-ik@example.invalid'),
  ('00000000-0000-4000-a000-0000000057a2', 'cp-finans@example.invalid'),
  ('00000000-0000-4000-a000-0000000057a3', 'cp-mobil@example.invalid'),
  ('00000000-0000-4000-a000-0000000057b0', 'cp-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cp-test-a', '00000000-0000-4000-a000-0000000057a0');
select create_tenant_with_owner('Başka Firma', 'cp-test-b', '00000000-0000-4000-a000-0000000057b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.tid('cp-test-a'), u.id from auth.users u
where u.email in ('cp-ik@example.invalid', 'cp-finans@example.invalid', 'cp-mobil@example.invalid');
insert into public.roles (tenant_id, name) values (pg_temp.tid('cp-test-a'), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, unnest(array['panel.access', 'chat.groups']) from public.roles where tenant_id = pg_temp.tid('cp-test-a') and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u::uuid, r.id from public.roles r,
    unnest(array['00000000-0000-4000-a000-0000000057a1', '00000000-0000-4000-a000-0000000057a2']) u
  where r.tenant_id = pg_temp.tid('cp-test-a') and r.name = 'Ofis';

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cp-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cp-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000057a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('cp-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select '50000000-0000-4000-a000-0000000057a1', v.no, v.first, 'Deneme', date '2025-01-01', 'indefinite',
  ('00000000-0000-4000-a000-0000000057' || v.u)::uuid
from (values ('A1', 'İpek', 'a1'), ('A2', 'Selin', 'a2'), ('A3', 'Burak', 'a3')) v(no, first, u);

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000057' || uid,
    'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;
create temp table c (k text primary key, id uuid);
grant all on c to authenticated;

set local role authenticated;
select pg_temp.as_user('a0');
insert into c select 'policy', public.create_policy_from_template(pg_temp.tid('cp-test-a'), 'annual_leave', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select id from c where k = 'policy')));
insert into c select 'flow', public.create_flow_from_template(pg_temp.tid('cp-test-a'), 'annual_leave', null);
reset role;

-- The Friday after today, and a request as the flow engine leaves it.
create temp table d as select current_date + ((12 - extract(isodow from current_date)::int) % 7) as fri;
grant select on d to authenticated;
create function pg_temp.leave(no text, f date, t date, how text default 'Tam gün', out_ text default 'approved')
returns void language sql as $$
  insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, outcome, context)
  select v.tenant_id, v.id, e.id, case when out_ is null then 'waiting' else 'completed' end, out_,
    jsonb_build_object('input', jsonb_build_object('tarih', jsonb_build_object('from', f, 'to', t), 'sure', how))
  from public.flow_versions v, public.employees e
  where v.flow_id = (select id from c where k = 'flow') and e.tenant_id = v.tenant_id and e.employee_no = no
$$;
select pg_temp.leave('A2', current_date - 1, (select fri from d));
select pg_temp.leave('A1', current_date, current_date, 'Yarım gün');
select pg_temp.leave('A1', current_date, current_date, 'Tam gün', null);
select pg_temp.leave('A1', current_date, current_date, 'Tam gün', 'rejected');
select pg_temp.leave('A3', current_date, current_date);

set local role authenticated;
select pg_temp.as_user('a1');
select is((select count(*)::int from public.chat_leave(pg_temp.tid('cp-test-a'))), 0, 'off until the firm switches it on');
reset role;
update public.tenants set chat_leave_status = true where id = pg_temp.tid('cp-test-a');
set local role authenticated;
select pg_temp.as_user('a1');
select is((select array_agg(user_id) from public.chat_leave(pg_temp.tid('cp-test-a'))),
  array['00000000-0000-4000-a000-0000000057a2']::uuid[],
  'full-day approved leave only; half day, waiting, rejected and people without panel access are left out');
select ok((select back_on > (select fri from d) and extract(isodow from back_on) < 6 and back_on - (select fri from d) >= 3
  from public.chat_leave(pg_temp.tid('cp-test-a'))), 'back on a working day after the weekend');
create temp table first_back as select back_on from public.chat_leave(pg_temp.tid('cp-test-a'));
reset role;
grant select on first_back to authenticated;
reset role;
select pg_temp.leave('A2', (select back_on from first_back), (select back_on from first_back));
set local role authenticated;
select pg_temp.as_user('a1');
select ok((select back_on > (select back_on from first_back) from public.chat_leave(pg_temp.tid('cp-test-a'))),
  'a second leave that follows moves the date');
select pg_temp.as_user('a3');
select throws_ok($$select * from public.chat_leave(pg_temp.tid('cp-test-a'))$$, '42501', null, 'needs panel access');
select pg_temp.as_user('b0');
select throws_ok($$select * from public.chat_leave(pg_temp.tid('cp-test-a'))$$, '42501', null, 'not for another firm');

-- Mentions
select pg_temp.as_user('a1');
insert into c select 'group', public.chat_start(pg_temp.tid('cp-test-a'),
  array['00000000-0000-4000-a000-0000000057a2']::uuid[], 'Satış');
select public.chat_send((select id from c where k = 'group'), '57000000-0000-4000-a000-000000000001', 'bak', null, '[]',
  array['00000000-0000-4000-a000-0000000057a2']::uuid[]);
select public.chat_send((select id from c where k = 'group'), '57000000-0000-4000-a000-000000000002', 'bahissiz');
select pg_temp.as_user('a2');
select is((select array_agg(body) from public.chat_mentions(pg_temp.tid('cp-test-a'))), array['bak'], 'only what mentions me');
select pg_temp.as_user('a1');
select is((select count(*)::int from public.chat_mentions(pg_temp.tid('cp-test-a'))), 0, 'not what I wrote myself');
select public.chat_delete('57000000-0000-4000-a000-000000000001');
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_mentions(pg_temp.tid('cp-test-a'))), 0, 'a deleted message drops out');
select pg_temp.as_user('a1');
select public.chat_send((select id from c where k = 'group'), '57000000-0000-4000-a000-000000000003', 'yine', null, '[]',
  array['00000000-0000-4000-a000-0000000057a2']::uuid[]);
reset role;
update private.chat_members set joined_at = now() + interval '1 hour'
where user_id = '00000000-0000-4000-a000-0000000057a2';
set local role authenticated;
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_mentions(pg_temp.tid('cp-test-a'))), 0, 'nothing from before joining');
select pg_temp.as_user('b0');
select throws_ok($$select * from public.chat_mentions(pg_temp.tid('cp-test-a'))$$, '42501', null, 'mentions closed to another firm');

-- The online topic
select pg_temp.as_user('a1');
select ok(private.can_join_online_topic('tenant:' || pg_temp.tid('cp-test-a') || ':online'), 'a panel user joins');
select pg_temp.as_user('a3');
select ok(not private.can_join_online_topic('tenant:' || pg_temp.tid('cp-test-a') || ':online'), 'not without panel access');
select pg_temp.as_user('b0');
select ok(not private.can_join_online_topic('tenant:' || pg_temp.tid('cp-test-a') || ':online'), 'not another firm');
reset role;
-- The policies themselves, as Realtime asks them.
create function pg_temp.say(kind text) returns void language sql as $$
  insert into realtime.messages (topic, extension, private) values (realtime.topic(), kind, true)
$$;
grant execute on function pg_temp.say(text) to public;
select set_config('realtime.topic', 'tenant:' || pg_temp.tid('cp-test-a') || ':online', true);
set local role authenticated;
select pg_temp.as_user('a1');
select lives_ok($$select pg_temp.say('presence')$$, 'a panel user says they are online');
select throws_ok($$select pg_temp.say('broadcast')$$, '42501', null, 'but cannot broadcast there');
select pg_temp.as_user('a3');
select throws_ok($$select pg_temp.say('presence')$$, '42501', null, 'nor without panel access');
select pg_temp.as_user('b0');
select throws_ok($$select pg_temp.say('presence')$$, '42501', null, 'nor from another firm');

-- The switch
create function pg_temp.flip() returns integer language sql as $$
  with done as (update public.tenants set chat_leave_status = false where id = pg_temp.tid('cp-test-a') returning 1)
  select count(*)::int from done
$$;
grant execute on function pg_temp.flip() to public;
select pg_temp.as_user('a1');
select is(pg_temp.flip(), 0, 'not without settings.edit');
select pg_temp.as_user('b0');
select is(pg_temp.flip(), 0, 'not another firm');
select pg_temp.as_user('a0');
select is(pg_temp.flip(), 1, 'the owner switches it');
reset role;
select ok(not has_column_privilege('anon', 'public.tenants', 'chat_leave_status', 'update'), 'anon cannot switch it');

select * from finish();
rollback;
