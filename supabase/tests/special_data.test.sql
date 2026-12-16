-- Special-category data (PR 2.2a-2): the tenant switch and the employee's consent are both required,
-- values are encrypted, every opening is audited without values, withdrawal deletes them,
-- the employee manages consent on their own card only. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000ea0', 'sd-owner-a@example.invalid', null, '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000000eb0', 'sd-owner-b@example.invalid', null, '{"full_name":"Murat Koç"}'),
  ('00000000-0000-4000-a000-000000000ec0', 'sd-emp@example.invalid', '905321119501', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000ea0', 'Aydın Lojistik', 'sd-test-a',
  '+905321119511', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000eb0', 'Koç Yapı', 'sd-test-b',
  '+905321119512', 'koc.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);

-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('sd-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('sd-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('sd-test-a');
create temp table ids on commit drop as
select
  (select id from public.tenants where slug = 'sd-test-a') as tenant_a,
  (select id from public.tenants where slug = 'sd-test-b') as tenant_b,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'sd-test-a') as pos_a;
grant select on ids to public;

-- An employee with a mobile account (no panel role).
create temp table emp on commit drop as
select public.create_employee_account('00000000-0000-4000-a000-000000000ea0', tenant_a,
  '00000000-0000-4000-a000-000000000ec0', true,
  jsonb_build_object('position_id', pos_a, 'employee_no', '41', 'first_name', 'Deniz', 'last_name', 'Ay',
    'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119501"}') as card
from ids;
grant select on emp to public;

-- 1-2: nothing reachable outside the functions
select ok(not has_table_privilege('authenticated', 'private.employee_special', 'select')
  and not has_table_privilege('anon', 'private.employee_special', 'select'),
  'clients cannot read the encrypted table');
select ok(not has_table_privilege('authenticated', 'public.employee_consents', 'insert')
  and not has_table_privilege('authenticated', 'public.employee_consents', 'update'),
  'consents are written only through the functions');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);

-- 3-5: switch off, then on without consent
select is((select enabled from public.employee_special((select card from emp))), false,
  'switch off: section closed');
select lives_ok($$update public.tenants set special_data_enabled = true where id = (select tenant_a from ids)$$,
  'settings.edit turns the switch on');
select throws_ok($$select public.set_employee_special((select card from emp), '{"blood_group":"A Rh+"}')$$,
  '42501', 'forbidden', 'no consent: writing is refused');

-- 6-8: the employee consents on mobile (own card only)
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ec0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.give_special_consent((select tenant_b from ids), 'v1')$$,
  '42501', 'forbidden', 'no card in another firm: consent refused');
select lives_ok($$select public.give_special_consent((select tenant_a from ids), 'v1')$$,
  'employee gives consent on own card');
select is((select count(*)::int from public.employee_consents), 1, 'employee sees only own consent');

-- 9-13: HR writes and reads
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.set_employee_special((select card from emp), '{"blood_group":"Z"}')$$,
  '22023', 'invalid special data', 'bad value: generic message');
select throws_ok($$select public.set_employee_special((select card from emp), '{"disability_rate":"140"}')$$,
  '22023', 'invalid special data', 'rate above 100 refused');
select lives_ok($$select public.set_employee_special((select card from emp),
  '{"disability":"present","disability_rate":"40","blood_group":"AB Rh-","health_check_date":"2026-06-01"}')$$,
  'values saved');
select results_eq($$select disability, disability_rate, blood_group, health_check_date
  from public.employee_special((select card from emp))$$,
  $$values ('present'::text, 40, 'AB Rh-'::text, '2026-06-01'::date)$$, 'values read back');
select is((select consent ->> 'source' from public.employee_special((select card from emp))), 'mobile',
  'consent source shown');

-- 14: another firm sees nothing
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000eb0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employee_special((select card from emp)))
  and not exists (select 1 from public.employee_consents), 'another firm gets nothing');

reset role;

-- 15-17: at rest and in the audit log
select ok(position(convert_to('AB Rh-', 'UTF8') in
  (select blood_group from private.employee_special where employee_id = (select card from emp))) = 0,
  'stored blood group is ciphertext');
select ok(exists (select 1 from public.audit_log where tenant_id = (select tenant_a from ids)
  and action = 'reveal' and table_name = 'employee_special'), 'opening is audited');
select ok(not exists (select 1 from public.audit_log where tenant_id = (select tenant_a from ids)
  and (new_data::text like '%AB Rh%' or new_data::text like '%2026-06-01%')), 'audit log holds no value');

-- 18-20: withdrawal on mobile deletes the values and closes the section
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ec0","role":"authenticated","aal":"aal1"}', true);
select lives_ok($$select public.withdraw_special_consent((select tenant_a from ids))$$, 'employee withdraws');
reset role;
select ok(not exists (select 1 from private.employee_special where employee_id = (select card from emp)),
  'withdrawal deletes the values');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
select ok((select consent is null from public.employee_special((select card from emp))),
  'after withdrawal the card shows no consent');

select * from finish();
rollback;
