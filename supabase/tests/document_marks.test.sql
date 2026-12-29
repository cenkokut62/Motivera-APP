-- The "important document" mark: who may set it, and who reads it. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000062a0', 'dm-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000062a1', 'dm-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000062b0', 'dm-other@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'dm-test-a', '00000000-0000-4000-a000-0000000062a0');
select create_tenant_with_owner('Batı Gıda', 'dm-test-b', '00000000-0000-4000-a000-0000000062b0');
create function pg_temp.tid(s text default 'a') returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'dm-test-' || s
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000062' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000062a1', id, 'Satış Uzmanı' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
values ('50000000-0000-4000-a000-0000000062a1', 'ST', 'Burak', 'Yıldız', '2022-01-02', 'indefinite', '00000000-0000-4000-a000-0000000062a1');
insert into public.employee_personal (employee_id, mobile_phone)
select id, '+905320000062' from public.employees where tenant_id = pg_temp.tid() and employee_no = 'ST';
insert into public.policies (id, tenant_id, name) values ('70000000-0000-4000-a000-0000000062a1', pg_temp.tid(), 'Avans');
-- A panel user who may not see discipline cases.
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000062a2', 'dm-clerk@example.invalid');
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid(), '00000000-0000-4000-a000-0000000062a2');
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000062a1', pg_temp.tid(), 'Evrak');
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid(), '60000000-0000-4000-a000-0000000062a1', 'panel.access');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000062a2', '60000000-0000-4000-a000-0000000062a1');
insert into private.discipline_cases (id, tenant_id, employee_id, incident_on, incident)
select '80000000-0000-4000-a000-0000000062a1', e.tenant_id, e.id, '2026-12-01', '\x00'
from public.employees e where e.tenant_id = pg_temp.tid() and e.employee_no = 'ST';

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select public.set_document_mark('policies', '70000000-0000-4000-a000-0000000062a1', true)$$,
  'P0001', 'Bu modülde önemli evrak işareti kapalı.', 'off until the firm turns it on');
insert into public.tenant_document_styles (tenant_id, important) values (pg_temp.tid(), true);
select lives_ok($$select public.set_document_mark('policies', '70000000-0000-4000-a000-0000000062a1', true)$$,
  'the manager marks');
select is((select count(*)::int from public.document_marks), 1, 'and reads it');
select pg_temp.as_user('b0');
select throws_ok($$select public.set_document_mark('policies', '70000000-0000-4000-a000-0000000062a1', false)$$,
  '42501', 'forbidden', 'another firm cannot');
select is((select count(*)::int from public.document_marks), 0, 'nor read it');
select pg_temp.as_user('a1');
select throws_ok($$select public.set_document_mark('policies', '70000000-0000-4000-a000-0000000062a1', false)$$,
  '42501', 'forbidden', 'an employee cannot');
select is((select label from public.my_document_marks(pg_temp.tid())), 'ÖNEMLİ', 'but sees the badge');
select is((select count(*)::int from public.my_document_marks(pg_temp.tid('b'))), 0, 'only of their own firm');

select pg_temp.as_user('a0');
reset role;
update public.tenant_document_styles set important_modules = '{documents,policies,discipline}' where tenant_id = pg_temp.tid();
set local role authenticated;
select lives_ok($$select public.set_document_mark('discipline', '80000000-0000-4000-a000-0000000062a1', true)$$,
  'a case is marked');
select pg_temp.as_user('a2');
select is((select string_agg(module, ',') from public.document_marks), 'policies',
  'panel access without the discipline permission does not see the case mark');
select pg_temp.as_user('a0');
select public.set_document_mark('policies', '70000000-0000-4000-a000-0000000062a1', false);
select is((select count(*)::int from public.document_marks where module = 'policies'), 0, 'unmarking removes it');

select * from finish();
rollback;
