-- Mobile password reset code (PR 2.4c). Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-0000000009a0', 'pr-owner@example.invalid', null),
  ('00000000-0000-4000-a000-0000000009b0', 'pr-staff@example.invalid', '905321119701'),
  ('00000000-0000-4000-a000-0000000009c0', 'pr-new@example.invalid', '905321119702');
select create_tenant_signup('00000000-0000-4000-a000-0000000009a0', 'Akdeniz Turizm', 'pr-test-a',
  '+905321119711', 'akdeniz.example', false, '11-50', 'tourism', 'hr', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('pr-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('pr-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('pr-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'pr-test-a') as tenant_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'pr-test-a') as pos_a;
grant select on ids to public;
create function pg_temp.card(no text, uid uuid, phone text) returns uuid language sql as $$
  select public.create_employee_account('00000000-0000-4000-a000-0000000009a0', (select tenant_a from ids),
    uid, true, jsonb_build_object('position_id', (select pos_a from ids), 'employee_no', no,
      'first_name', 'Ece', 'last_name', 'Yılmaz', 'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
    jsonb_build_object('mobile_phone', phone))
$$;
select pg_temp.card('R-1', '00000000-0000-4000-a000-0000000009b0', '+905321119701');
select pg_temp.card('R-2', '00000000-0000-4000-a000-0000000009c0', '+905321119702');
-- R-1 has set a password; R-2 still waits for it.
select public.finish_temp_code('00000000-0000-4000-a000-0000000009b0');

-- 1-3: reset for an account with a password
select results_eq($$select user_id, tenant_name from public.reset_code_by_phone('+905321119701', 'r1')$$,
  $$values ('00000000-0000-4000-a000-0000000009b0'::uuid, 'Akdeniz Turizm')$$,
  'an account with a password gets a reset code');
select ok((select kind = 'reset' and expires_at <= now() + interval '30 minutes' from private.temp_codes
  where user_id = '00000000-0000-4000-a000-0000000009b0'), 'it is a short reset code');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000009a0","role":"authenticated"}', true);
select results_eq($$select password_set, code_expires_at from public.employee_account(
    (select id from public.employees where employee_no = 'R-1'))$$,
  $$values (true, null::timestamptz)$$, 'the card still shows the password as set');

-- 4-5: the reset code signs in like the first-login code, and finishing removes it
select is(public.verify_temp_code(null, '+905321119701', 'r1', 'tk-r1'), 'ok', 'the reset code works');
select public.finish_temp_code('00000000-0000-4000-a000-0000000009b0');
select is_empty($$select 1 from private.temp_codes where user_id = '00000000-0000-4000-a000-0000000009b0'$$,
  'setting the password removes it');

-- 6-8: pending accounts and unknown numbers get no reset code
select is_empty($$select * from public.reset_code_by_phone('+905321119702', 'r2')$$,
  'an account still waiting for its first password gets none');
select is((select kind from private.temp_codes where user_id = '00000000-0000-4000-a000-0000000009c0'), 'first',
  'its first-login code is untouched');
select is_empty($$select * from public.reset_code_by_phone('+905321119799', 'r3')$$, 'an unknown number gets none');

-- 9-10: a reset row is never a first-login row
select public.reset_code_by_phone('+905321119701', 'r4');
select is_empty($$select * from public.resend_temp_code('+905321119701', 'x')$$,
  'resend does not touch a reset code');
select results_eq($$select count(*)::int from public.unnotified_accounts('00000000-0000-4000-a000-0000000009a0',
    (select tenant_a from ids))$$, $$values (1)$$, 'bulk notices see only the first-login card');

select * from finish();
rollback;
