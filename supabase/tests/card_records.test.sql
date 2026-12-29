-- Personnel card reads: delegation state and unacknowledged documents. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000031a0', 'cr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a1', 'cr-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a2', 'cr-deputy@example.invalid'),
  ('00000000-0000-4000-a000-0000000031b0', 'cr-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cr-test-a', '00000000-0000-4000-a000-0000000031a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cr-test-a' and u.email in ('cr-staff@example.invalid', 'cr-deputy@example.invalid');
select create_tenant_with_owner('Başka Firma', 'cr-test-b', '00000000-0000-4000-a000-0000000031b0');

create function pg_temp.tid() returns uuid language sql as $$
  select id from public.tenants where slug = 'cr-test-a'
$$;
grant execute on function pg_temp.tid() to public;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
grant execute on function pg_temp.emp(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000031a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000031a1', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000031a1'),
  ('50000000-0000-4000-a000-0000000031a1', 'DP', 'Can', 'Öztürk', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000031a2');
update public.employees set deputy_employee_id = pg_temp.emp('DP') where id = pg_temp.emp('ST');
insert into private.approval_delegations (employee_id, tenant_id) values (pg_temp.emp('ST'), pg_temp.tid());
insert into public.company_documents (tenant_id, title, requires_ack)
values (pg_temp.tid(), 'Çalışma kuralları', true), (pg_temp.tid(), 'Bilgi notu', false);

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a0');
select is((select deputy_name from public.card_delegation(pg_temp.emp('ST'))), 'Can Öztürk', 'delegation shows the deputy');
select is_empty($$ select * from public.card_delegation(pg_temp.emp('DP')) $$, 'no delegation, no row');
select is((select string_agg(title, ',') from public.card_pending_documents(pg_temp.emp('ST'))), 'Çalışma kuralları',
  'only documents that ask and are unanswered');

select pg_temp.as_user('00000000-0000-4000-a000-0000000031a2');
select is_empty($$ select * from public.card_delegation(pg_temp.emp('ST')) $$, 'no permission: no delegation state');
select is_empty($$ select * from public.card_pending_documents(pg_temp.emp('ST')) $$, 'no permission: no documents');

select pg_temp.as_user('00000000-0000-4000-a000-0000000031b0');
select is_empty($$ select * from public.card_delegation(pg_temp.emp('ST')) $$, 'another firm reads no delegation');
select is_empty($$ select * from public.card_pending_documents(pg_temp.emp('ST')) $$, 'another firm reads no documents');
reset role;
select ok(not has_function_privilege('anon', 'public.card_delegation(uuid)', 'execute'), 'anon cannot call');

select * from finish();
rollback;
