-- Personnel card core: tenant isolation, field tiers, integrity, line manager, redacted audit, avatars.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(32);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000aa0', 'emp-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000ab0', 'emp-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000ac0', 'emp-member-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'emp-test-a', '00000000-0000-4000-a000-000000000aa0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'emp-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'emp-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'emp-test-b', '00000000-0000-4000-a000-000000000ab0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'emp-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'emp-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000ac0' from public.tenants where slug = 'emp-test-a';

select ok((select array['employees.view', 'employees.create', 'employees.edit', 'employees.personal.view',
  'employees.personal.edit'] <@ permission_keys from public.role_templates where name = 'İK'),
  'İK template manages employees');
select is((select employee_retention_years from public.tenants where slug = 'emp-test-a'), 10::smallint,
  'retention defaults to 10 years');
select ok(not has_table_privilege('authenticated', 'public.employees', 'DELETE')
  and not has_table_privilege('authenticated', 'public.employee_personal', 'DELETE'),
  'employees are never deleted from the panel');
select ok(not has_table_privilege('anon', 'public.employees', 'SELECT')
  and not has_table_privilege('anon', 'public.employee_personal', 'SELECT'), 'anon reads nothing');
select results_eq($$select file_size_limit, allowed_mime_types, public from storage.buckets where id = 'avatars'$$,
  $$values (5242880::bigint, array['image/webp', 'image/jpeg', 'image/png'], false)$$,
  'avatars bucket is private, images only, 5 MB');

-- Owner A: structure (Genel Müdür <- Satış Müdürü <- Satış Uzmanı), two locations in two organizations.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000aa0","role":"authenticated","aal":"aal1"}', true);
insert into public.organizations (tenant_id, name) select id, 'Ege Depo' from public.tenants where slug = 'emp-test-a';
insert into public.departments (organization_id, name)
select o.id, 'Satış' from public.organizations o where o.name = 'Ege Lojistik';
insert into public.locations (organization_id, name)
select o.id, x.name from public.organizations o, (values ('İzmir Merkez'), ('Manisa Şube')) x (name)
where o.name = 'Ege Lojistik';
insert into public.locations (organization_id, name)
select o.id, 'Aliağa Depo' from public.organizations o where o.name = 'Ege Depo';
insert into public.positions (department_id, location_id, name)
select d.id, l.id, 'Genel Müdür' from public.departments d, public.locations l
where d.name = 'Satış' and l.name = 'İzmir Merkez';
insert into public.positions (department_id, location_id, parent_position_id, name)
select d.id, l.id, p.id, 'Satış Müdürü' from public.departments d, public.locations l, public.positions p
where d.name = 'Satış' and l.name = 'İzmir Merkez' and p.name = 'Genel Müdür';
insert into public.positions (department_id, location_id, parent_position_id, name)
select d.id, l.id, p.id, 'Satış Uzmanı' from public.departments d, public.locations l, public.positions p
where d.name = 'Satış' and l.name = 'İzmir Merkez' and p.name = 'Satış Müdürü';

create temp table e (no text primary key, id uuid);
grant all on e to public;
insert into e
select x.no, public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = x.pos),
    'employee_no', x.no, 'first_name', x.first, 'last_name', x.last, 'hire_date', '2024-03-01',
    'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', x.phone, 'city', 'İzmir'))
from (values
  ('S-001', 'Genel Müdür', 'Ayşe', 'Yıldırım', '+905321110001'),
  ('S-002', 'Satış Müdürü', 'Mehmet', 'Kaya', '+905321110002'),
  ('S-003', 'Satış Uzmanı', 'Elif', 'Demir', '+905321110003'),
  ('S-004', 'Satış Uzmanı', 'Burak', 'Şahin', '+905321110004')
) x (no, pos, first, last, phone);

insert into e select 'position:gm', id from public.positions where name = 'Genel Müdür';

select results_eq($$select count(*)::int from public.employees e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'emp-test-a'$$, $$values (4)$$, 'create_employee adds employees to the position''s tenant');
select is((select count(*)::int from public.employee_personal), 4, 'each employee has a personal row');
select throws_ok($$select public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Satış Uzmanı'),
    'employee_no', 'S-009', 'first_name', 'Can', 'last_name', 'Öz', 'hire_date', '2024-03-01',
    'contract_type', 'indefinite'), '{}'::jsonb)$$, '23502', null, 'mobile phone is required');
set constraints employees_require_personal immediate;
select throws_ok($$insert into public.employees (position_id, employee_no, first_name, last_name, hire_date,
  contract_type) select id, 'S-010', 'Can', 'Öz', '2024-03-01', 'indefinite' from public.positions
  where name = 'Satış Uzmanı'$$, '23502', 'Cep telefonu zorunludur', 'an employee without a personal row fails');
set constraints employees_require_personal deferred;
select throws_ok($$select public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Satış Uzmanı'),
    'employee_no', 'S-001', 'first_name', 'Can', 'last_name', 'Öz', 'hire_date', '2024-03-01',
    'contract_type', 'indefinite'), '{"mobile_phone":"+905321110009"}'::jsonb)$$,
  '23505', null, 'employee number is unique in the tenant');
select throws_ok($$update public.employees set contract_type = 'fixed_term' where employee_no = 'S-003'$$,
  '23514', null, 'fixed-term contract needs an end date');
select throws_ok($$update public.employees set status = 'left' where employee_no = 'S-003'$$,
  '22023', null, 'leaving needs a date and an SGK reason');
select throws_ok($$update public.employee_personal set mobile_phone = '05321110003'
  where employee_id = (select id from e where no = 'S-003')$$, '23514', null, 'phone is E.164');

-- Location: from the position, or the person's own within the same organization.
select is((select l.name from public.employee_managers m join public.locations l on l.id = m.location_id
  where m.employee_id = (select id from e where no = 'S-004')), 'İzmir Merkez', 'location comes from the position');
update public.employees set location_id = (select id from public.locations where name = 'Manisa Şube')
where employee_no = 'S-004';
select is((select l.name from public.employee_managers m join public.locations l on l.id = m.location_id
  where m.employee_id = (select id from e where no = 'S-004')), 'Manisa Şube', 'a person can have their own location');
select throws_ok($$update public.employees set location_id = (select id from public.locations where name = 'Aliağa Depo')
  where employee_no = 'S-004'$$, '23503', null, 'own location stays in the position''s organization');

-- Line manager.
select results_eq($$select e.no, m.source, (select x.no from e x where x.id = m.manager_employee_id)
  from public.employee_managers m join e on e.id = m.employee_id order by e.no$$,
  $$values ('S-001', 'top', null::text), ('S-002', 'position', 'S-001'), ('S-003', 'position', 'S-002'),
    ('S-004', 'position', 'S-002')$$, 'manager is the single holder of the parent position');
select public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = 'Satış Müdürü'),
    'employee_no', 'S-005', 'first_name', 'Zeynep', 'last_name', 'Arslan', 'hire_date', '2024-03-01',
    'contract_type', 'indefinite'), '{"mobile_phone":"+905321110005"}'::jsonb);
insert into e select 'S-005', id from public.employees where employee_no = 'S-005';
select results_eq($$select m.source, m.manager_employee_id from public.employee_managers m
  where m.employee_id = (select id from e where no = 'S-003')$$, $$values ('ambiguous', null::uuid)$$,
  'two holders of the parent position: manager is ambiguous');
update public.employees set manager_employee_id = (select id from e where no = 'S-005') where employee_no = 'S-003';
select results_eq($$select m.source, m.manager_employee_id from public.employee_managers m
  where m.employee_id = (select id from e where no = 'S-003')$$,
  $$select 'direct', id from e where no = 'S-005'$$, 'a direct manager wins');
update public.employees set status = 'left', leave_date = '2026-12-01', leave_reason = '03' where employee_no = 'S-005';
select results_eq($$select m.source, m.manager_employee_id from public.employee_managers m
  where m.employee_id = (select id from e where no = 'S-004')$$,
  $$select 'position', id from e where no = 'S-002'$$, 'people who left are not holders');
select throws_ok($$update public.employees set manager_employee_id = (select id from e where no = 'S-003')
  where employee_no = 'S-005'$$, 'P0001', null, 'direct managers cannot form a cycle');

-- Audit keeps column names, never values.
update public.employee_personal set city = 'Manisa' where employee_id = (select id from e where no = 'S-004');
reset role;
select is((select new_data from public.audit_log where table_name = 'employee_personal' and action = 'update'
  and record_id = (select id::text from e where no = 'S-004')), '{"changed":["city"]}'::jsonb, 'audit lists changed columns only');
select ok(not exists (select 1 from public.audit_log where table_name in ('employees', 'employee_personal')
  and (coalesce(old_data, '{}')::text ~ '\+905321|Yıldırım|İzmir' or coalesce(new_data, '{}')::text ~ '\+905321|Yıldırım|İzmir')),
  'no personal value in the audit log');

-- Avatars.
select is(private.avatar_tenant('../x.webp'), null, 'odd avatar paths belong to no tenant');
set local role authenticated;
insert into storage.objects (bucket_id, name, owner_id)
select 'avatars', t.id || '/' || (select id from e where no = 'S-001') || '.webp', '00000000-0000-4000-a000-000000000aa0'
from public.tenants t where t.slug = 'emp-test-a';

-- Owner B sees and writes nothing of A.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ab0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employees) and not exists (select 1 from public.employee_personal)
  and not exists (select 1 from public.employee_managers)
  and not exists (select 1 from storage.objects where bucket_id = 'avatars'), 'other tenant reads nothing');
select throws_ok($$select public.create_employee(jsonb_build_object(
  'position_id', (select id from e where no = 'position:gm'), 'employee_no', 'X-1', 'first_name', 'Can', 'last_name', 'Öz',
  'hire_date', '2024-03-01', 'contract_type', 'indefinite'), '{"mobile_phone":"+905321110099"}'::jsonb)$$,
  null, null, 'other tenant cannot add to A');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', '%s/%s.webp')$$,
  (select tenant_id from public.tenant_members where user_id = '00000000-0000-4000-a000-000000000ac0'),
  (select id from e where no = 'S-002')), '42501', null, 'other tenant cannot upload A''s avatars');

-- Member of A: nothing without permissions; employees.view alone does not open the personal tier.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ac0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employees), 'member without employees.view reads nothing');
reset role;
insert into public.roles (tenant_id, name) select id, 'Personel okur' from public.tenants where slug = 'emp-test-a';
insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, 'employees.view' from public.roles r where r.name = 'Personel okur';
insert into public.role_assignments (tenant_id, user_id, role_id)
select r.tenant_id, '00000000-0000-4000-a000-000000000ac0', r.id from public.roles r where r.name = 'Personel okur';
set local role authenticated;
select ok((select count(*) from public.employees) = 5 and not exists (select 1 from public.employee_personal),
  'employees.view reads the card but not the personal tier');
update public.employees set first_name = 'Değişti' where employee_no = 'S-001';
select is((select first_name from public.employees where employee_no = 'S-001'), 'Ayşe',
  'employees.view cannot edit');

-- A locked tenant's owner reads no personnel data.
reset role;
update public.tenants set status = 'locked' where slug = 'emp-test-a';
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000aa0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employees), 'locked tenant: no personnel data');

-- The owner's card from sign-up has no position. Read as the flow engine does (security definer).
reset role;
insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date, contract_type,
  manager_employee_id)
select t.id, t.owner_user_id, '1', 'Ali', 'Yıldız', '2024-01-01', 'indefinite', (select id from e where no = 'S-002')
from public.tenants t where t.slug = 'emp-test-a';
select results_eq($$select m.source, m.manager_employee_id from public.employee_managers m
  join public.employees o on o.id = m.employee_id and o.user_id = '00000000-0000-4000-a000-000000000aa0'
  where o.position_id is null$$,
  $$select 'direct', id from e where no = 'S-002'$$, 'a direct manager counts without a position');

select * from finish();
rollback;
