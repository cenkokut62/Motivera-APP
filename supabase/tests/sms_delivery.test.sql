-- SMS delivery reports on temporary codes. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(7);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-000000000ba0', 'sd-owner-a@example.invalid', null),
  ('00000000-0000-4000-a000-000000000bb0', 'sd-new@example.invalid', '905321119301');
select create_tenant_signup('00000000-0000-4000-a000-000000000ba0', 'Deniz Lojistik', 'sd-test-a',
  '+905321119311', 'deniz.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('sd-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('sd-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('sd-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'sd-test-a') as tenant_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'sd-test-a') as pos_a;
grant select on ids to public;

select public.create_employee_account('00000000-0000-4000-a000-000000000ba0', (select tenant_a from ids),
  '00000000-0000-4000-a000-000000000bb0', true,
  jsonb_build_object('position_id', (select pos_a from ids), 'employee_no', 'S-1', 'first_name', 'Mert',
    'last_name', 'Uçar', 'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119301"}');
select public.mark_temp_code_notified('00000000-0000-4000-a000-000000000bb0', null, '104525848');

create function pg_temp.status() returns text language sql as $$
  select sms_status from private.temp_codes where user_id = '00000000-0000-4000-a000-000000000bb0'
$$;

select is(pg_temp.status(), 'accepted', 'a sent SMS starts as accepted');
select public.record_sms_delivery('999', 'undelivered');
select is(pg_temp.status(), 'accepted', 'a report for another order changes nothing');
select public.record_sms_delivery('104525848', 'undelivered');
select is(pg_temp.status(), 'undelivered', 'the report marks the code undelivered');
select public.record_sms_delivery('104525848', 'delivered');
select is(pg_temp.status(), 'undelivered', 'a later report does not overwrite the final one');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ba0","role":"authenticated","aal":"aal1"}', true);
select is((select sms_status from public.employee_account(
    (select id from public.employees where employee_no = 'S-1'))), 'undelivered',
  'the card reads the SMS status');
select throws_ok($$select public.record_sms_delivery('104525848', 'delivered')$$, '42501', null,
  'members cannot write delivery reports');
reset role;

select public.mark_temp_code_notified('00000000-0000-4000-a000-000000000bb0', 'no_email');
select is(pg_temp.status(), null, 'a notice without SMS clears the status');

select * from finish();
rollback;
