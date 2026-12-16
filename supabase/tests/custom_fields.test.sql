-- Custom fields (PR 2.2b-2): definitions per tenant, values checked against them, pruned on change.
begin;

create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000da0', 'cf-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000db0', 'cf-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000dc0', 'cf-member-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'cf-test-a', '00000000-0000-4000-a000-000000000da0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'cf-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'cf-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'cf-test-b', '00000000-0000-4000-a000-000000000db0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'cf-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'cf-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000dc0' from public.tenants where slug = 'cf-test-a';
create temp table ta as select id from public.tenants where slug = 'cf-test-a';
create temp table e (no text primary key, id uuid);
create temp table f (name text primary key, id uuid);
grant all on ta, e, f to public;

-- Owner B: a department and a card of its own.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000db0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select id, 'Örme' from public.organizations where name = 'Trakya Tekstil';
insert into public.positions (department_id, name) select id, 'Örme Ustası' from public.departments where name = 'Örme';
insert into e select 'B-001', public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Örme Ustası'),
    'employee_no', 'B-001', 'first_name', 'Kemal', 'last_name', 'Aydın', 'hire_date', '2022-01-10',
    'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', '+905321140009'));
select is((select count(*)::int from public.custom_fields), 0, 'tenant B sees no custom field yet');
reset role;
create temp table bd as select id from public.departments where name = 'Örme';
grant select on bd to public;
set local role authenticated;

-- Owner A: Satış with two cards, four fields.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where name = 'Ege Lojistik';
insert into public.positions (department_id, name) select id, 'Satış Uzmanı' from public.departments where name = 'Satış';
with ins as (
  insert into public.custom_fields (tenant_id, label, kind, options, personal, position)
  select (select id from ta), x.label, x.kind, x.options, x.personal, x.pos
  from (values
    ('Servis güzergâhı', 'select', array['Bornova', 'Karşıyaka', 'Buca'], false, 1),
    ('Beden', 'multi', array['S', 'M', 'L', 'XL'], true, 2),
    ('Hedef grubu', 'number', null::text[], false, 3),
    ('Mentor', 'person', null::text[], false, 4)
  ) x (label, kind, options, personal, pos)
  returning label, id
)
insert into f select label, id from ins;

insert into e select 'S-001', public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Satış Uzmanı'),
    'employee_no', 'S-001', 'first_name', 'Elif', 'last_name', 'Demir', 'hire_date', '2024-03-01',
    'contract_type', 'indefinite',
    'custom', jsonb_build_object((select id from f where name = 'Servis güzergâhı'), 'Buca',
      (select id from f where name = 'Hedef grubu'), 3, (select id from f where name = 'Mentor'), '')),
  jsonb_build_object('mobile_phone', '+905321140001',
    'custom', jsonb_build_object((select id from f where name = 'Beden'), array['M', 'L'])));
insert into e select 'S-002', public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Satış Uzmanı'),
    'employee_no', 'S-002', 'first_name', 'Burak', 'last_name', 'Şahin', 'hire_date', '2024-04-01',
    'contract_type', 'indefinite',
    'custom', jsonb_build_object((select id from f where name = 'Mentor'), (select id from e where no = 'S-001'))),
  jsonb_build_object('mobile_phone', '+905321140002'));

select is((select custom from public.employees where employee_no = 'S-001'),
  jsonb_build_object((select id from f where name = 'Servis güzergâhı')::text, 'Buca',
    (select id from f where name = 'Hedef grubu')::text, 3),
  'work values are stored and the empty one is dropped');
select is((select p.custom from public.employee_personal p join e on e.id = p.employee_id where e.no = 'S-001'),
  jsonb_build_object((select id from f where name = 'Beden')::text, jsonb_build_array('M', 'L')),
  'personal values are stored with personal data');

select throws_ok($$update public.employees set custom = jsonb_build_object(
  (select id from f where name = 'Servis güzergâhı'), 'Alsancak') where employee_no = 'S-002'$$,
  '23514', 'invalid custom value', 'a value outside the choices is refused');
select throws_ok($$update public.employees set custom = jsonb_build_object(
  (select id from f where name = 'Beden'), jsonb_build_array('M')) where employee_no = 'S-002'$$,
  '23514', 'unknown custom field', 'a personal field cannot be written into work data');
select throws_ok($$update public.employees set custom = jsonb_build_object(
  (select id from f where name = 'Mentor'), (select id from e where no = 'B-001')) where employee_no = 'S-002'$$,
  '23514', 'invalid custom value', 'a person field accepts only the tenant''s own cards');
select throws_ok($$update public.employees set custom = jsonb_build_object(
  (select id from f where name = 'Hedef grubu'), 'üç') where employee_no = 'S-002'$$,
  '23514', 'invalid custom value', 'a number field takes numbers only');
select throws_ok($$insert into public.custom_fields (tenant_id, label, kind, department_id)
  select id, 'Sızma', 'text', (select id from bd) from ta$$,
  '23503', null, 'a field cannot point at another tenant''s department');

-- Dropping a choice and deleting a field take the values off the cards.
update public.custom_fields set options = array['Bornova', 'Karşıyaka'] where label = 'Servis güzergâhı';
update public.custom_fields set options = array['S', 'M'] where label = 'Beden';
delete from public.custom_fields where label = 'Hedef grubu';
reset role;
select is((select custom from public.employees where employee_no = 'S-001'), '{}'::jsonb,
  'dropped choice and deleted field leave no value');
select is((select p.custom from public.employee_personal p join e on e.id = p.employee_id where e.no = 'S-001'),
  jsonb_build_object((select id from f where name = 'Beden')::text, jsonb_build_array('M')),
  'a multi value keeps the choices that remain');

-- Another tenant and a plain member.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000db0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.custom_fields), 0, 'other tenant reads no field');
select throws_ok($$insert into public.custom_fields (tenant_id, label, kind) select id, 'Sızma', 'text' from ta$$,
  '42501', null, 'other tenant cannot add a field');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000dc0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.custom_fields), 3, 'a member reads the tenant''s fields');
select throws_ok($$insert into public.custom_fields (tenant_id, label, kind) select id, 'Yemek kartı', 'text' from ta$$,
  '42501', null, 'without employees.fields.manage no field is added');

select * from finish();
rollback;
