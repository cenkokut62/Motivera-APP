-- Leaving: permission, rules on the card, the daily switch. Runs on the live DB inside one transaction and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000ca0', 'off-owner-a@example.invalid', '{"full_name":"Selin Koç"}'),
  ('00000000-0000-4000-a000-000000000cb0', 'off-owner-b@example.invalid', '{"full_name":"Tarık Ak"}'),
  ('00000000-0000-4000-a000-000000000cc0', 'off-hr-a@example.invalid', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000ca0', 'Koç Gıda A.Ş.', 'off-test-a',
  '+905321119011', 'kocgida.example', false, '51-200', 'food', 'owner', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000cb0', 'Tarık Ticaret', 'off-test-b',
  '+905321119012', 'tarik.example', false, '1-10', 'retail', 'other', null, '2026-12-taslak', false);

insert into public.organizations (tenant_id, name) select id, 'Merkez' from public.tenants where slug = 'off-test-a';
insert into public.departments (organization_id, name)
select o.id, 'Depo' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug = 'off-test-a';
insert into public.positions (department_id, name)
select d.id, 'Depo Görevlisi' from public.departments d join public.tenants t on t.id = d.tenant_id
where t.slug = 'off-test-a' and d.name = 'Depo';
insert into public.employees (tenant_id, position_id, employee_no, first_name, last_name, hire_date, contract_type)
select p.tenant_id, p.id, n, 'Kişi', n, current_date - 400, 'indefinite'
from public.positions p join public.tenants t on t.id = p.tenant_id, unnest(array['50', '51']) n
where t.slug = 'off-test-a' and p.name = 'Depo Görevlisi';

select ok((select count(*) = 0 from public.role_permissions a
    where a.permission_key = 'employees.edit' and not exists (select 1 from public.role_permissions b
      where b.role_id = a.role_id and b.permission_key = 'employees.offboard')),
  'every role that edits cards may offboard');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ca0","role":"authenticated","aal":"aal1"}', true);

select throws_ok($$update public.employees set status = 'leaving' where employee_no = '50'$$,
  '22023', 'Ayrılış tarihi ve SGK çıkış kodu gerekli.', 'a leave needs its date and code');
select throws_ok(
  $$update public.employees set status = 'left', leave_date = current_date + 30, leave_reason = '03'
    where employee_no = '50'$$,
  '22023', 'İleri tarihli ayrılışta durum “Ayrılış sürecinde” olur.', 'no early "left"');
select throws_ok(
  $$update public.employees set status = 'leaving', leave_date = current_date + 30, leave_reason = '03'
    where employee_no = '1' and tenant_id = (select id from public.tenants where slug = 'off-test-a')$$,
  'P0001', null, 'the owner is refused already when the leave is planned');
select lives_ok(
  $$update public.employees set status = 'leaving', leave_date = current_date + 30, leave_reason = '03'
    where employee_no in ('50', '51')$$, 'owner plans two leaves');

-- Someone who may edit cards but not end employment.
reset role;
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000cc0' from public.tenants where slug = 'off-test-a';
insert into public.roles (tenant_id, name) select id, 'Kart düzenler' from public.tenants where slug = 'off-test-a';
insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, k from public.roles r, unnest(array['employees.view', 'employees.edit']) k
where r.name = 'Kart düzenler';
insert into public.role_assignments (tenant_id, user_id, role_id)
select r.tenant_id, '00000000-0000-4000-a000-000000000cc0', r.id from public.roles r where r.name = 'Kart düzenler';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000cc0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$update public.employees set status = 'active' where employee_no = '50'$$,
  '42501', 'İşten ayırma yetkiniz yok.', 'calling a leave off needs the permission');
select lives_ok($$update public.employees set first_name = 'Ali' where employee_no = '50'$$,
  'other fields stay editable');

-- The daily switch: only the day that has passed.
reset role;
select set_config('request.jwt.claims', '', true);
update public.employees set leave_date = current_date - 3 where employee_no = '50'
  and tenant_id = (select id from public.tenants where slug = 'off-test-a');
select private.run_leavers();
select results_eq(
  $$select e.employee_no, e.status from public.employees e join public.tenants t on t.id = e.tenant_id
    where t.slug = 'off-test-a' and e.employee_no in ('50', '51') order by 1$$,
  $$values ('50', 'left'), ('51', 'leaving')$$, 'yesterday or before closes, later stays');
select ok(exists (select 1 from cron.job where jobname = 'leavers'), 'the switch is scheduled');

select * from finish();
rollback;
