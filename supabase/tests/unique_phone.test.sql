-- One mobile number, one person: form check and account phone sync. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-000000000ca0', 'up-owner-a@example.invalid', null),
  ('00000000-0000-4000-a000-000000000cb0', 'up-owner-b@example.invalid', null),
  ('00000000-0000-4000-a000-000000000cc0', 'up-new@example.invalid', '905321119401'),
  ('00000000-0000-4000-a000-000000000cd0', 'up-other@example.invalid', '905321119402');
select create_tenant_signup('00000000-0000-4000-a000-000000000ca0', 'Yıldız Mobilya', 'up-test-a',
  '+905321119411', 'yildiz.example', false, '11-50', 'furniture', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000cb0', 'Kuzey Yapı', 'up-test-b',
  '+905321119412', 'kuzey.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('up-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('up-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('up-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'up-test-a') as tenant_a,
  (select id from public.tenants where slug = 'up-test-b') as tenant_b,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'up-test-a') as pos_a;
grant select on ids to public;

select public.create_employee_account('00000000-0000-4000-a000-000000000ca0', (select tenant_a from ids),
  '00000000-0000-4000-a000-000000000cc0', true,
  jsonb_build_object('position_id', (select pos_a from ids), 'employee_no', 'U-1', 'first_name', 'Selin',
    'last_name', 'Avcı', 'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119401"}');
select public.issue_temp_code('00000000-0000-4000-a000-000000000ca0', (select tenant_a from ids),
  (select id from public.employees where employee_no = 'U-1'), 'h1');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ca0","role":"authenticated","aal":"aal1"}', true);
select ok(public.phone_in_use((select tenant_a from ids), '+905321119401'),
  'a number on another card of the firm is in use');
select ok(not public.phone_in_use((select tenant_a from ids), '+905321119401',
    (select id from public.employees where employee_no = 'U-1')), 'the card''s own number is not');
select ok(public.phone_in_use((select tenant_a from ids), '+905321119402', null, 'someone@example.invalid'),
  'a number another person''s account holds is in use');
select ok(not public.phone_in_use((select tenant_a from ids), '+905321119402', null, 'UP-other@example.invalid'),
  'the same person (same e-mail) may be linked');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000cb0","role":"authenticated","aal":"aal1"}', true);
select ok(not public.phone_in_use((select tenant_a from ids), '+905321119401'),
  'another firm learns nothing');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ca0","role":"authenticated","aal":"aal1"}', true);
update public.employee_personal set mobile_phone = '+905321119409'
  where employee_id = (select id from public.employees where employee_no = 'U-1');
reset role;
select is((select phone::text from auth.users where id = '00000000-0000-4000-a000-000000000cc0'),
  '905321119409', 'a corrected number moves the waiting account''s phone');

set local role authenticated;
select throws_ok($$update public.employee_personal set mobile_phone = '+905321119402'
    where employee_id = (select id from public.employees where employee_no = 'U-1')$$, '23505', null,
  'a number another account holds is refused');
reset role;

select * from finish();
rollback;
