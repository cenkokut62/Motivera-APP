-- Quiet hours of phone notifications (doc §12). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

select is(private.quiet_end('22:00', '08:00', '2026-12-25 23:30+03'), '2026-12-26 08:00+03'::timestamptz, 'before midnight: the next morning');
select is(private.quiet_end('22:00', '08:00', '2026-12-26 05:00+03'), '2026-12-26 08:00+03'::timestamptz, 'after midnight: the same morning');
select is(private.quiet_end('22:00', '08:00', '2026-12-25 22:00+03'), '2026-12-26 08:00+03'::timestamptz, 'the first minute is quiet');
select is(private.quiet_end('22:00', '08:00', '2026-12-26 08:00+03'), null, 'the last one is not');
select is(private.quiet_end('22:00', '08:00', '2026-12-25 14:00+03'), null, 'nothing waits in the day');
select is(private.quiet_end('12:00', '13:00', '2026-12-25 12:30+03'), '2026-12-25 13:00+03'::timestamptz, 'hours inside one day');
select is(private.quiet_end(null, null, '2026-12-25 23:30+03'), null, 'switched off');

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000064a0', 'qh-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000064a1', 'qh-staff@example.invalid');
select create_tenant_with_owner('Deneme Gece', 'qh-test-a', '00000000-0000-4000-a000-0000000064a0');
select create_tenant_with_owner('Deneme Komşu', 'qh-test-b', '00000000-0000-4000-a000-0000000064a1');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000064' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid('qh-test-a'), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Depo' from public.organizations where tenant_id = pg_temp.tid('qh-test-a');
insert into public.positions (department_id, name) select id, 'Uzman' from public.departments where tenant_id = pg_temp.tid('qh-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select id, 'QH', 'Burak', 'Yıldız', '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000064a1'
from public.positions where tenant_id = pg_temp.tid('qh-test-a');
insert into private.push_tokens (token, user_id, platform)
values ('ExponentPushToken[qhtestqhtest1]', '00000000-0000-4000-a000-0000000064a1', 'ios');
create function pg_temp.waits(k text) returns boolean language plpgsql security definer as $$
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select tenant_id, id, k, '{"title": "Deneme", "policy_id": "p-1"}' from public.employees where employee_no = 'QH' and tenant_id = pg_temp.tid('qh-test-a');
  return (select o.next_attempt_at > now() from private.outbox o
    where o.channel = 'push' and o.template = k and o.tenant_id = pg_temp.tid('qh-test-a') order by o.created_at desc limit 1);
end $$;

select results_eq($$select quiet_from, quiet_until from public.tenants where slug = 'qh-test-a'$$,
  $$values ('22:00'::time, '08:00'::time)$$, 'on for every firm');
set local role authenticated;
select pg_temp.as_user('a1');
update public.tenants set quiet_from = '01:00' where slug = 'qh-test-a';
reset role;
select is((select quiet_from from public.tenants where slug = 'qh-test-a'), '22:00'::time, 'another firm cannot change them');
-- Quiet at this moment, whatever the clock says.
set local role authenticated;
select pg_temp.as_user('a0');
select lives_ok($$update public.tenants set quiet_from = (now() at time zone 'Europe/Istanbul')::time - interval '1 hour',
  quiet_until = (now() at time zone 'Europe/Istanbul')::time + interval '1 hour' where slug = 'qh-test-a'$$, 'the owner chooses the hours');
select throws_ok($$update public.tenants set quiet_until = null where slug = 'qh-test-a'$$, '23514', null, 'one end alone is refused');
reset role;
select ok(pg_temp.waits('policy_published'), 'news waits');
select is((select data ->> 'policy_id' from private.outbox where template = 'policy_published' and tenant_id = pg_temp.tid('qh-test-a')), 'p-1',
  'the push of a policy knows which one');
select ok(not pg_temp.waits('approval_requested'), 'an approval does not wait');
select ok(not pg_temp.waits('exception_offered'), 'nor an offer with a deadline');
select ok(not pg_temp.waits('flow_failed'), 'nor a stopped flow');
update public.tenants set quiet_from = null, quiet_until = null where slug = 'qh-test-a';
select ok(not pg_temp.waits('celebration'), 'nothing waits when the firm switched it off');
select ok(not has_function_privilege('authenticated', 'private.quiet_end(time, time, timestamptz)', 'execute'), 'the helper is closed');

select ok('statement_timeout=120s' = any ((select proconfig from pg_proc where oid = 'public.save_reference(text, jsonb, text)'::regprocedure)::text[]),
  'the address list has time to be saved');

select * from finish();
rollback;
