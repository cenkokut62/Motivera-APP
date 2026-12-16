-- Payroll and bank data (PR 2.2a-1): encrypted under the tenant's Vault key, behind the tenant switch and
-- employees.payroll.*; values never reach statement stats, error messages or the audit log; the key backup
-- restores access and deleting the key shreds the data. Live DB, rolled back.
-- Test values are generated at run time, so no TCKN or IBAN appears in any statement text.
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000fa0', 'pd-owner-a@example.invalid', null, '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000000fb0', 'pd-owner-b@example.invalid', null, '{"full_name":"Murat Koç"}'),
  ('00000000-0000-4000-a000-000000000fc0', 'pd-fin@example.invalid', '905321119401', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000fa0', 'Aydın Lojistik', 'pd-test-a',
  '+905321119411', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000fb0', 'Koç Yapı', 'pd-test-b',
  '+905321119412', 'koc.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);

-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('pd-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('pd-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('pd-test-a');
create temp table ids on commit drop as
select
  (select id from public.tenants where slug = 'pd-test-a') as tenant_a,
  (select e.id from public.employees e join public.tenants t on t.id = e.tenant_id
    where t.slug = 'pd-test-a') as owner_card,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'pd-test-a') as pos_a;
grant select on ids to public;

-- A finance user who sees masked values only (employees.payroll.view, no reveal).
create temp table fin on commit drop as
select public.create_employee_account('00000000-0000-4000-a000-000000000fa0', tenant_a,
  '00000000-0000-4000-a000-000000000fc0', true,
  jsonb_build_object('position_id', pos_a, 'employee_no', '30', 'first_name', 'Deniz', 'last_name', 'Ay',
    'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119401"}') as card
from ids;
insert into public.roles (id, tenant_id, name)
select '00000000-0000-4000-a000-000000000ff0', tenant_a, 'Bordro izleme' from ids;
insert into public.role_permissions (tenant_id, role_id, permission_key)
select tenant_a, '00000000-0000-4000-a000-000000000ff0', k from ids,
  unnest(array['panel.access', 'employees.view', 'employees.payroll.view']) k;
insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
select tenant_a, '00000000-0000-4000-a000-000000000fc0', '00000000-0000-4000-a000-000000000ff0',
  '00000000-0000-4000-a000-000000000fa0' from ids;

-- Random but valid TCKN and IBAN, made here so the values exist only at run time.
create temp table marker on commit drop as
with d as (
  select array[1 + floor(random() * 9)::int] || array(select floor(random() * 10)::int from generate_series(1, 8)) a
), t10 as (
  select a || ((((a[1] + a[3] + a[5] + a[7] + a[9]) * 7 - (a[2] + a[4] + a[6] + a[8])) % 10 + 10) % 10) a from d
), tckn as (
  select array_to_string(a || ((select sum(x) from unnest(a) x) % 10)::int, '') v from t10
), bban as (
  select '000620' || string_agg(floor(random() * 10)::int::text, '') v from generate_series(1, 16)
)
select tckn.v as national_id,
  'TR' || lpad((98 - (bban.v || '292700')::numeric % 97)::text, 2, '0') || bban.v as iban
from tckn, bban;
grant select on marker to public;

-- 1-4: nothing sensitive is reachable outside the private functions
select ok(not exists (select 1 from information_schema.columns
  where table_schema = 'public' and table_name in ('employees', 'employee_personal')
    and column_name in ('national_id', 'iban', 'net', 'gross', 'salary')),
  'list tables have no encrypted field (personnel list cannot load one)');
select ok(not has_table_privilege('authenticated', 'private.employee_secure', 'select')
  and not has_table_privilege('authenticated', 'private.employee_salaries', 'select')
  and not has_table_privilege('authenticated', 'private.tenant_keys', 'select')
  and not has_table_privilege('anon', 'private.employee_secure', 'select'),
  'clients cannot read the encrypted tables or the key map');
select ok(not has_function_privilege('authenticated', 'private.tenant_key(uuid, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'private.export_tenant_keys()', 'execute')
  and not has_function_privilege('authenticated', 'private.salary_at(uuid, date)', 'execute'),
  'clients cannot call the key, export or salary functions');
select ok(private.valid_national_id((select national_id from marker))
  and private.valid_iban((select iban from marker)), 'generated test values are valid');

-- 5-7: switch off by default: no read, no write
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fa0","role":"authenticated","aal":"aal1"}', true);
select is((select enabled from public.employee_payroll((select owner_card from ids))), false,
  'switch off: the card shows the section as closed');
select throws_ok($$select public.set_employee_payroll((select owner_card from ids),
  jsonb_build_object('national_id', (select national_id from marker)))$$, '42501', 'forbidden',
  'switch off: writing is refused');
select lives_ok($$update public.tenants set payroll_data_enabled = true where id = (select tenant_a from ids)$$,
  'settings.edit turns the switch on');

-- 8-10: validation messages never carry the value
select throws_ok($$select public.set_employee_payroll((select owner_card from ids), '{"national_id":"123"}')$$,
  '22023', 'invalid national id', 'bad TCKN: generic message');
select throws_ok($$select public.set_employee_payroll((select owner_card from ids),
  jsonb_build_object('national_id', left((select national_id from marker), 10)
    || ((right((select national_id from marker), 1)::int + 1) % 10)::text))$$,
  '22023', 'invalid national id', 'TCKN with a wrong check digit: generic message');
select throws_ok($$select public.set_employee_payroll((select owner_card from ids), '{"iban":"TR00"}')$$,
  '22023', 'invalid iban', 'bad IBAN: generic message');

-- 11-15: write, mask, reveal (owner holds every key)
select lives_ok($$select public.set_employee_payroll((select owner_card from ids), (select
  jsonb_build_object('national_id', national_id, 'iban', iban) from marker))$$, 'TCKN and IBAN saved');
select is((select national_id_masked from public.employee_payroll((select owner_card from ids))),
  '***-***-**' || right((select national_id from marker), 2), 'TCKN is masked');
select is((select bank_code from public.employee_payroll((select owner_card from ids))), '00062',
  'bank code comes from the IBAN');
select is(public.reveal_employee_payroll((select owner_card from ids), 'national_id') #>> '{}',
  (select national_id from marker), 'reveal opens the TCKN');
select lives_ok($$select public.set_employee_salary((select owner_card from ids), '2026-01-01', 'monthly', 'TRY',
  45000, 60000)$$, 'salary saved from a date');
reset role;

-- 16-18: stored encrypted, audited without values
select ok(position(convert_to((select national_id from marker), 'UTF8') in
  (select national_id from private.employee_secure where employee_id = (select owner_card from ids))) = 0,
  'stored TCKN is ciphertext');
select ok(exists (select 1 from public.audit_log where tenant_id = (select tenant_a from ids)
  and action = 'reveal' and new_data = '{"field":"national_id"}'), 'reveal is audited with the field name');
select ok(not exists (select 1 from public.audit_log a, marker m
  where (coalesce(a.new_data::text, '') || coalesce(a.old_data::text, '')) like '%' || m.national_id || '%'
     or (coalesce(a.new_data::text, '') || coalesce(a.old_data::text, '')) like '%' || m.iban || '%'
     or (coalesce(a.new_data::text, '') || coalesce(a.old_data::text, '')) like '%45000%'),
  'audit log holds no value');

-- 19: salary on a date (flow engine)
select is((select net from private.salary_at((select owner_card from ids), '2026-06-01')), 45000::numeric,
  'salary_at returns the salary in force');

-- 20-22: masked only without reveal; another tenant sees nothing
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fc0","role":"authenticated","aal":"aal1"}', true);
select is((select iban_masked from public.employee_payroll((select owner_card from ids))),
  'TR** **** **** **** **** ' || right((select iban from marker), 4), 'payroll.view sees the masked IBAN');
select throws_ok($$select public.reveal_employee_payroll((select owner_card from ids), 'iban')$$,
  '42501', 'forbidden', 'without payroll.reveal the value stays closed');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fb0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employee_payroll((select owner_card from ids))),
  'another firm gets nothing');
reset role;

-- 23-24: no value or key in statement stats or decryption errors
select ok(not exists (select 1 from extensions.pg_stat_statements s, marker m
  where s.query like '%' || m.national_id || '%' or s.query like '%' || m.iban || '%'
     or s.query like '%' || private.tenant_key((select tenant_a from ids), false) || '%'),
  'pg_stat_statements holds no value and no key');
select throws_ok($$select extensions.pgp_sym_decrypt((select national_id from private.employee_secure
  where employee_id = (select owner_card from ids)), repeat('0', 64))$$, '39000', 'Wrong key or corrupt data',
  'a wrong key fails with a message that carries nothing');

-- 25-28: restore: a database without its key cannot decrypt; the key backup brings it back
create temp table backup on commit drop as select * from private.export_tenant_keys()
  where tenant_id = (select tenant_a from ids);
delete from vault.secrets where id = (select secret_id from private.tenant_keys where tenant_id = (select tenant_a from ids));
select throws_ok($$select private.unseal((select tenant_a from ids), (select national_id from private.employee_secure
  where employee_id = (select owner_card from ids)))$$, 'P0001', 'tenant data key unavailable',
  'without the key the data stays closed (restored without key backup)');
select throws_ok($$select private.seal((select tenant_a from ids), 'x')$$, 'P0001', 'tenant data key unavailable',
  'no new key is made over existing data');
select lives_ok($$select private.import_tenant_key(tenant_id, data_key) from backup$$, 'key backup imported');
select is(private.unseal((select tenant_a from ids), (select national_id from private.employee_secure
  where employee_id = (select owner_card from ids))), (select national_id from marker), 'restored key decrypts');

-- 29-30: switch off keeps data but closes it; deleting the key shreds it
update public.tenants set payroll_data_enabled = false where id = (select tenant_a from ids);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fa0","role":"authenticated","aal":"aal1"}', true);
select ok(exists (select 1 from private.employee_secure where employee_id = (select owner_card from ids))
  and (select enabled from public.employee_payroll((select owner_card from ids))) = false,
  'switch off keeps the data closed');
delete from private.tenant_keys where tenant_id = (select tenant_a from ids);
select ok(not exists (select 1 from vault.secrets where name = 'tenant_data_key:' || (select tenant_a from ids)),
  'deleting the tenant key removes its Vault secret (crypto-shredding)');

select * from finish();
rollback;
