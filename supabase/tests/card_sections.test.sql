-- Card sections (PR 2.2b-1): tenant lists, new card columns, languages and certificates.
-- Another tenant's rows are neither read nor written; scoped roles reach only cards in scope.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000ea0', 'cs-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000eb0', 'cs-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000ec0', 'cs-manager-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'cs-test-a', '00000000-0000-4000-a000-000000000ea0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'cs-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'cs-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'cs-test-b', '00000000-0000-4000-a000-000000000eb0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'cs-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'cs-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000ec0' from public.tenants where slug = 'cs-test-a';

create temp table e (no text primary key, id uuid);
grant all on e to public;
-- Tenant A's id, readable after switching to owner B (who cannot see A's tenant row).
create temp table ta as select id from public.tenants where slug = 'cs-test-a';
grant select on ta to public;

-- Owner A: Satış (Satış Müdürü <- Satış Uzmanı) and Depo (Depo Sorumlusu).
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select o.id, x.name from public.organizations o, (values ('Satış'), ('Depo')) x (name)
where o.name = 'Ege Lojistik';
insert into public.positions (department_id, name)
select id, case name when 'Satış' then 'Satış Müdürü' else 'Depo Sorumlusu' end
from public.departments where name in ('Satış', 'Depo');
insert into public.positions (department_id, parent_position_id, name)
select d.id, p.id, 'Satış Uzmanı' from public.departments d, public.positions p
where d.name = 'Satış' and p.name = 'Satış Müdürü';
insert into public.salary_bands (tenant_id, name) select id, 'B3' from public.tenants where slug = 'cs-test-a';
insert into public.cost_centers (tenant_id, name)
select id, '770.01 Satış' from public.tenants where slug = 'cs-test-a';

insert into e
select x.no, public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = x.pos),
    'employee_no', x.no, 'first_name', x.first, 'last_name', x.last, 'hire_date', '2024-03-01',
    'contract_type', 'indefinite', 'driving_licences', array['B'], 'education_level', 'bachelor',
    'salary_band_id', (select id from public.salary_bands where name = 'B3'),
    'cost_center_id', (select id from public.cost_centers where name = '770.01 Satış')),
  jsonb_build_object('mobile_phone', x.phone, 'sgk_no', '12345678901', 'retired', false,
    'emergency_name', 'Zeynep Kaya', 'emergency_relation', 'spouse', 'emergency_phone', '+905301234567'))
from (values
  ('S-001', 'Satış Müdürü', 'Mehmet', 'Kaya', '+905321130001'),
  ('S-002', 'Satış Uzmanı', 'Elif', 'Demir', '+905321130002'),
  ('D-001', 'Depo Sorumlusu', 'Hakan', 'Çelik', '+905321130003')
) x (no, pos, first, last, phone);

select results_eq($$select e.driving_licences, e.education_level, b.name, c.name, p.sgk_no, p.retired,
  p.emergency_relation from public.employees e join public.employee_personal p on p.employee_id = e.id
  join public.salary_bands b on b.id = e.salary_band_id join public.cost_centers c on c.id = e.cost_center_id
  where e.employee_no = 'S-002'$$,
  $$values (array['B']::text[], 'bachelor'::text, 'B3'::text, '770.01 Satış'::text, '12345678901'::text,
    false, 'spouse'::text)$$,
  'create_employee stores the new card columns');
select throws_ok($$update public.employees set driving_licences = array['B', 'X']
  where id = (select id from e where no = 'S-002')$$, '23514', null, 'unknown licence class is refused');

insert into public.employee_languages (employee_id, language, level)
select id, 'en', 'B2' from e where no in ('S-002', 'D-001');
insert into public.employee_certificates (employee_id, name, issuer, expires_on)
select id, 'Forklift operatörlüğü', 'MEB', '2027-06-30' from e where no = 'D-001';
select is((select tenant_id from public.employee_languages limit 1),
  (select id from public.tenants where slug = 'cs-test-a'), 'language row takes the card''s tenant');

-- Owner B sees none of it and cannot attach rows or lists to A's cards.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000eb0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.salary_bands) + (select count(*)::int from public.cost_centers)
  + (select count(*)::int from public.employee_languages)
  + (select count(*)::int from public.employee_certificates), 0, 'other tenant reads no lists or rows');
select throws_ok($$insert into public.employee_languages (employee_id, language, level)
  select id, 'de', 'A1' from e where no = 'S-002'$$, '42501', null,
  'other tenant cannot add a language to the card');
select throws_ok($$insert into public.salary_bands (tenant_id, name)
  select id, 'Sızma' from ta$$, '42501', null,
  'other tenant cannot add to the list');
insert into public.salary_bands (tenant_id, name) select id, 'B-dış' from public.tenants where slug = 'cs-test-b';
reset role;
select throws_ok($$update public.employees set salary_band_id = (select id from public.salary_bands
  where name = 'B-dış') where id = (select id from e where no = 'S-002')$$, '23503', null,
  'a card cannot point at another tenant''s salary band');

-- Manager: plain member reads the lists; a team-scoped role reaches only his team's rows.
update public.employees set user_id = '00000000-0000-4000-a000-000000000ec0'
where id = (select id from e where no = 'S-001');
insert into public.roles (tenant_id, name) select id, 'Ekip yöneticisi' from public.tenants where slug = 'cs-test-a';
insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, k from public.roles r, (values ('employees.view'), ('employees.edit')) x (k)
where r.name = 'Ekip yöneticisi';
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type)
select r.tenant_id, '00000000-0000-4000-a000-000000000ec0', r.id, 'own_team'
from public.roles r where r.name = 'Ekip yöneticisi';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ec0","role":"authenticated","aal":"aal1"}', true);
select is((select count(*)::int from public.salary_bands), 1, 'a member reads the tenant''s salary bands');
select throws_ok($$insert into public.cost_centers (tenant_id, name)
  select id, '770.02 Depo' from public.tenants where slug = 'cs-test-a'$$, '42501', null,
  'without org.edit the list cannot be changed');
select is((select array_agg(e.no order by e.no) from public.employee_languages l join e on e.id = l.employee_id),
  array['S-002'], 'own team: languages of his team only');
select is((select count(*)::int from public.employee_certificates), 0, 'no certificate outside his team');
insert into public.employee_certificates (employee_id, name) select id, 'Satış eğitimi' from e where no = 'S-002';
select is((select count(*)::int from public.employee_certificates), 1, 'scoped edit adds a certificate in scope');
select throws_ok($$insert into public.employee_languages (employee_id, language, level)
  select id, 'de', 'A1' from e where no = 'D-001'$$, '42501', null, 'and nothing out of scope');

-- Deleting a list entry clears it from the card, the card stays.
reset role;
delete from public.salary_bands where name = 'B3';
select is((select salary_band_id from public.employees where id = (select id from e where no = 'S-002')),
  null, 'deleted band leaves the card with no band');
select is((select cost_center_id is not null from public.employees where id = (select id from e where no = 'S-002')),
  true, 'and keeps its cost center');

select * from finish();
rollback;
