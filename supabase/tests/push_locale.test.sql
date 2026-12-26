-- A claimed push carries its reader's language. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(3);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000072a0', 'pl-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000072a1', 'pl-staff@example.invalid');
select create_tenant_with_owner('Dil Bildirimi', 'pl-test-a', '00000000-0000-4000-a000-0000000072a0');
create function pg_temp.tid() returns uuid language sql as $$ select id from public.tenants where slug = 'pl-test-a' $$;
create function pg_temp.oid() returns uuid language sql as $$ select id from public.organizations where tenant_id = pg_temp.tid() limit 1 $$;
update public.user_profiles set locale = 'de' where user_id = '00000000-0000-4000-a000-0000000072a0';
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '00000000-0000-4000-a000-0000000072d0', id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (tenant_id, organization_id, id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  (pg_temp.tid(), pg_temp.oid(), '00000000-0000-4000-a000-0000000072e0', '00000000-0000-4000-a000-0000000072d0', 'P1', 'Elif', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000072a0'),
  (pg_temp.tid(), pg_temp.oid(), '00000000-0000-4000-a000-0000000072e1', '00000000-0000-4000-a000-0000000072d0', 'P2', 'Can', 'Er', current_date, 'indefinite', '00000000-0000-4000-a000-0000000072a1');
insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, next_attempt_at)
select pg_temp.tid(), 'pl-' || n, 'push', 'test',
  jsonb_build_object('employee_id', '00000000-0000-4000-a000-0000000072e' || n), now() - interval '10 years'
from generate_series(0, 1) n;

create temp table claimed as select * from public.claim_push(100);
select is((select data ->> 'locale' from claimed where data ->> 'tenant_id' = pg_temp.tid()::text and data ->> 'locale' is not null),
  'de', 'the chosen language goes with the push');
select is((select count(*)::int from claimed where data ->> 'tenant_id' = pg_temp.tid()::text and data ->> 'locale' is null),
  1, 'no choice means Turkish');
set local role authenticated;
select throws_ok($$select public.claim_push(1)$$, '42501', null, 'signed-in users cannot claim pushes');
reset role;

select * from finish();
rollback;
