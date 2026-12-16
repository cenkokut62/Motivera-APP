-- Mobile sign-in helpers: code resend by phone and the sign-in phone update. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-000000000aa0', 'ml-owner-a@example.invalid', null),
  ('00000000-0000-4000-a000-000000000ab0', 'ml-owner-b@example.invalid', null),
  ('00000000-0000-4000-a000-000000000ac0', 'ml-new@example.invalid', '905321119501'),
  ('00000000-0000-4000-a000-000000000ad0', 'ml-other@example.invalid', '905321119502');
select create_tenant_signup('00000000-0000-4000-a000-000000000aa0', 'Ege Tarım', 'ml-test-a',
  '+905321119511', 'ege.example', false, '11-50', 'agriculture', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000ab0', 'Marmara Lojistik', 'ml-test-b',
  '+905321119512', 'marmara.example', false, '1-10', 'logistics', 'owner', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('ml-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('ml-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('ml-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'ml-test-a') as tenant_a,
  (select id from public.tenants where slug = 'ml-test-b') as tenant_b,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'ml-test-a') as pos_a;
grant select on ids to public;

select public.create_employee_account('00000000-0000-4000-a000-000000000aa0', (select tenant_a from ids),
  '00000000-0000-4000-a000-000000000ac0', true,
  jsonb_build_object('position_id', (select pos_a from ids), 'employee_no', 'M-1', 'first_name', 'Burak',
    'last_name', 'Tunç', 'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119501"}');
select public.issue_temp_code('00000000-0000-4000-a000-000000000aa0', (select tenant_a from ids),
  (select id from public.employees where employee_no = 'M-1'), 'h1');
select public.mark_temp_code_notified('00000000-0000-4000-a000-000000000ac0', null, '77');

-- 1-3: resend by phone
select results_eq($$select user_id, phone, tenant_name from public.resend_temp_code('+905321119501', 'h2')$$,
  $$values ('00000000-0000-4000-a000-000000000ac0'::uuid, '905321119501', 'Ege Tarım')$$,
  'a waiting account gets a new code by its phone');
select ok((select code_hash = 'h2' and notified_at is null and sms_status is null from private.temp_codes
  where user_id = '00000000-0000-4000-a000-000000000ac0'), 'the old code and its SMS state are gone');
select is_empty($$select * from public.resend_temp_code('+905321119599', 'h3')$$,
  'an unknown phone gets nothing');

-- 4: an account with a password gets no code
select public.finish_temp_code('00000000-0000-4000-a000-000000000ac0');
select is_empty($$select * from public.resend_temp_code('+905321119501', 'h4')$$,
  'an account with a password gets no code');

-- 5-9: sign-in phone of an account with a password follows the card only on request
update public.employee_personal set mobile_phone = '+905321119509'
  where employee_id = (select id from public.employees where employee_no = 'M-1');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000aa0","role":"authenticated","aal":"aal1"}', true);
select is((select login_phone_differs from public.employee_account(
    (select id from public.employees where employee_no = 'M-1'))), true, 'the card shows the mismatch');
reset role;
select is(public.set_login_phone('00000000-0000-4000-a000-000000000ab0', (select tenant_a from ids),
    (select id from public.employees where employee_no = 'M-1')), 'not_found', 'another firm cannot move it');
select is(public.set_login_phone('00000000-0000-4000-a000-000000000aa0', (select tenant_a from ids),
    (select id from public.employees where employee_no = 'M-1')), 'ok', 'HR moves it');
select is((select phone::text from auth.users where id = '00000000-0000-4000-a000-000000000ac0'),
  '905321119509', 'the account now signs in with the card''s number');
update public.employee_personal set mobile_phone = '+905321119502'
  where employee_id = (select id from public.employees where employee_no = 'M-1');
select is(public.set_login_phone('00000000-0000-4000-a000-000000000aa0', (select tenant_a from ids),
    (select id from public.employees where employee_no = 'M-1')), 'taken', 'a number another account holds is refused');

select * from finish();
rollback;
