-- Discipline records: readable dates for flows, sealed note opened only through an audited function.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000ea0', 'dc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000eb0', 'dc-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000ec0', 'dc-member-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'dc-test-a', '00000000-0000-4000-a000-000000000ea0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'dc-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'dc-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'dc-test-b', '00000000-0000-4000-a000-000000000eb0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'dc-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'dc-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000ec0' from public.tenants where slug = 'dc-test-a';
create temp table e (id uuid);
create temp table r (name text primary key, id uuid);
grant all on e, r to public;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select id, 'Depo' from public.organizations where name = 'Ege Lojistik';
insert into public.positions (department_id, name) select id, 'Depo Sorumlusu' from public.departments where name = 'Depo';
insert into e select public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Depo Sorumlusu'),
    'employee_no', 'D-001', 'first_name', 'Hakan', 'last_name', 'Yılmaz', 'hire_date', '2021-06-01',
    'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', '+905321150001'));

insert into r select 'warning', public.save_discipline_record((select id from e), null, 'written_warning',
  current_date - 40, current_date + 320, 'Forklift kullanım talimatına uymama, 3 Kasım tutanağı.');
insert into r select 'old', public.save_discipline_record((select id from e), null, 'verbal_warning',
  current_date - 500, null, null);

select is((select count(*)::int from public.employee_discipline), 2, 'owner reads the records');
select is((select has_note from public.employee_discipline where id = (select id from r where name = 'warning')),
  true, 'the record says it has a note');
select throws_ok($$select note from public.employee_discipline$$, '42501', null,
  'the sealed note column cannot be selected');
select is(public.discipline_note((select id from r where name = 'warning')),
  'Forklift kullanım talimatına uymama, 3 Kasım tutanağı.', 'discipline_note opens the description');
select throws_ok($$insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on)
  select tenant_id, id, 'reprimand', current_date from public.employees where employee_no = 'D-001'$$,
  '42501', null, 'records are written only through the functions');
select throws_ok($$select public.save_discipline_record((select id from e), null, 'reprimand',
  current_date - 5, current_date - 10, null)$$, '23514', null, 'an end before the decision is refused');
select throws_ok($$select public.save_discipline_record((select id from e), null, 'reprimand',
  current_date + 1, null, null)$$, 'P0001', 'Karar tarihi bugünden sonra olamaz.',
  'a decision date in the future is refused');

select public.save_discipline_record((select id from e), (select id from r where name = 'old'), 'reprimand',
  current_date - 500, current_date - 135, null);
select is((select kind from public.employee_discipline where id = (select id from r where name = 'old')),
  'reprimand', 'a record can be changed');
select public.delete_discipline_record((select id from r where name = 'old'));
select is((select count(*)::int from public.employee_discipline), 1, 'a record can be deleted');

reset role;
select is((select count(*)::int from public.audit_log
  where table_name = 'employee_discipline' and new_data::text like '%Forklift%'), 0,
  'the audit log holds no description text');

-- Another tenant and a member without the permission.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000eb0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.employee_discipline), 0, 'other tenant reads nothing');
select throws_ok($$select public.discipline_note((select id from r where name = 'warning'))$$, '42501', null,
  'other tenant cannot open a description');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ec0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.save_discipline_record((select id from e), null, 'other', current_date, null, null)$$,
  '42501', null, 'without employees.discipline.edit nothing is added');

select * from finish();
rollback;
