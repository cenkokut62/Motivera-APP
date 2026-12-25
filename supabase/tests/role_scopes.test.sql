-- Role scopes (doc §5): a scoped assignment opens person-bound keys only on the cards in its scope
-- (organization, location, department, team, own team down the manager chain); tenant-wide keys need a
-- whole-tenant assignment; targets must belong to the same tenant.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000fa0', 'rs-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000fb0', 'rs-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000fc0', 'rs-manager-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'rs-test-a', '00000000-0000-4000-a000-000000000fa0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'rs-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'rs-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'rs-test-b', '00000000-0000-4000-a000-000000000fb0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'rs-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'rs-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000fc0' from public.tenants where slug = 'rs-test-a';

-- Owner A: Ege Lojistik (Satış: Genel Müdür <- Satış Müdürü <- 2 Satış Uzmanı, İzmir) and Ege Depo
-- (Depo: Depo Sorumlusu, Aliağa).
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fa0","role":"authenticated","aal":"aal1"}', true);
insert into public.organizations (tenant_id, name) select id, 'Ege Depo' from public.tenants where slug = 'rs-test-a';
insert into public.departments (organization_id, name)
select o.id, x.name from public.organizations o
join (values ('Ege Lojistik', 'Satış'), ('Ege Depo', 'Depo')) x (org, name) on x.org = o.name;
insert into public.locations (organization_id, name)
select o.id, x.name from public.organizations o
join (values ('Ege Lojistik', 'İzmir Merkez'), ('Ege Depo', 'Aliağa Depo')) x (org, name) on x.org = o.name;
insert into public.positions (department_id, location_id, name)
select d.id, l.id, 'Genel Müdür' from public.departments d, public.locations l
where d.name = 'Satış' and l.name = 'İzmir Merkez';
insert into public.positions (department_id, location_id, parent_position_id, name)
select d.id, l.id, p.id, 'Satış Müdürü' from public.departments d, public.locations l, public.positions p
where d.name = 'Satış' and l.name = 'İzmir Merkez' and p.name = 'Genel Müdür';
insert into public.positions (department_id, location_id, parent_position_id, name)
select d.id, l.id, p.id, 'Satış Uzmanı' from public.departments d, public.locations l, public.positions p
where d.name = 'Satış' and l.name = 'İzmir Merkez' and p.name = 'Satış Müdürü';
insert into public.positions (department_id, location_id, parent_position_id, name)
select d.id, l.id, p.id, 'Depo Sorumlusu' from public.departments d, public.locations l, public.positions p
where d.name = 'Depo' and l.name = 'Aliağa Depo' and p.name = 'Genel Müdür';

create temp table e (no text primary key, id uuid);
grant all on e to public;
insert into e
select x.no, public.create_employee(
  jsonb_build_object('position_id', (select id from public.positions where name = x.pos),
    'employee_no', x.no, 'first_name', x.first, 'last_name', x.last, 'hire_date', '2024-03-01',
    'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', x.phone))
from (values
  ('S-001', 'Genel Müdür', 'Ayşe', 'Yıldırım', '+905321120001'),
  ('S-002', 'Satış Müdürü', 'Mehmet', 'Kaya', '+905321120002'),
  ('S-003', 'Satış Uzmanı', 'Elif', 'Demir', '+905321120003'),
  ('S-004', 'Satış Uzmanı', 'Burak', 'Şahin', '+905321120004'),
  ('D-001', 'Depo Sorumlusu', 'Hakan', 'Çelik', '+905321120005')
) x (no, pos, first, last, phone);
reset role;

-- Mehmet (Satış Müdürü) signs in with his card; his roles are set below as superuser.
update public.employees set user_id = '00000000-0000-4000-a000-000000000fc0'
where id = (select id from e where no = 'S-002');
insert into public.roles (tenant_id, name)
select t.id, x.name from public.tenants t, (values ('Personel okur'), ('Ekip yöneticisi'), ('Rol okur')) x (name)
where t.slug = 'rs-test-a';
insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, x.key from public.roles r
join (values ('Personel okur', 'employees.view'), ('Ekip yöneticisi', 'employees.view'),
  ('Ekip yöneticisi', 'employees.edit'), ('Ekip yöneticisi', 'employees.payroll.view'),
  ('Rol okur', 'roles.view')) x (role, key) on x.role = r.name;
-- Read as superuser, so every name is looked up inside the test's own companies.
create temp table ids on commit drop as select
  a.id as ta,
  (select id from public.organizations where name = 'Trakya Tekstil' and tenant_id = b.id) as org_b,
  (select id from public.organizations where name = 'Ege Depo' and tenant_id = a.id) as org_depo,
  (select id from public.locations where name = 'Aliağa Depo' and tenant_id = a.id) as loc_depo,
  (select id from public.departments where name = 'Satış' and tenant_id = a.id) as dep_sales,
  (select id from public.roles where name = 'Personel okur' and tenant_id = a.id) as r_view,
  (select id from public.roles where name = 'Ekip yöneticisi' and tenant_id = a.id) as r_team,
  (select id from public.roles where name = 'Rol okur' and tenant_id = a.id) as r_roles
from public.tenants a, public.tenants b
where a.slug = 'rs-test-a' and b.slug = 'rs-test-b';
grant select on ids to public;
create function pg_temp.assign(p_role uuid, p_type public.role_scope, p_scope uuid) returns void
language sql as $$
  delete from public.role_assignments where user_id = '00000000-0000-4000-a000-000000000fc0';
  insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
  select ta, '00000000-0000-4000-a000-000000000fc0', p_role, p_type, p_scope from ids;
$$;
-- Mehmet always reads his own card (own_card, PR 2.4b), so S-002 is in every list below.
create function pg_temp.seen() returns text[] language sql as $$
  select coalesce(array_agg(employee_no order by employee_no), '{}') from public.employees
$$;

select throws_ok($$select pg_temp.assign((select r_view from ids), 'tenant', (select loc_depo from ids))$$,
  '23514', null, 'a whole-tenant assignment has no target');
select throws_ok($$select pg_temp.assign((select r_view from ids), 'location', null)$$,
  '23514', null, 'a unit scope needs its target');
select throws_ok($$select pg_temp.assign((select r_view from ids), 'organization', (select org_b from ids))$$,
  '23503', 'invalid role scope', 'a unit of another tenant is refused');
select throws_ok($$select pg_temp.assign((select r_view from ids), 'team', (select loc_depo from ids))$$,
  '23503', 'invalid role scope', 'the target must be of the scope''s kind');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fc0","role":"authenticated","aal":"aal1"}', true);

reset role; select pg_temp.assign((select r_view from ids), 'location', (select loc_depo from ids)); set local role authenticated;
select is(pg_temp.seen(), array['D-001', 'S-002'], 'location scope: only the cards at Aliağa');
select ok('employees.view' in (select public.my_permissions((select ta from ids))),
  'my_permissions lists a scoped key, so the menu shows');
select ok(not private.has_permission((select ta from ids), 'employees.view'),
  'a scoped key is not a whole-tenant permission');

reset role; select pg_temp.assign((select r_view from ids), 'organization', (select org_depo from ids)); set local role authenticated;
select is(pg_temp.seen(), array['D-001', 'S-002'], 'organization scope: only Ege Depo');

reset role; select pg_temp.assign((select r_view from ids), 'department', (select dep_sales from ids)); set local role authenticated;
select is(pg_temp.seen(), array['S-001', 'S-002', 'S-003', 'S-004'], 'department scope: all of Satış');

reset role; select pg_temp.assign((select r_roles from ids), 'own_team', null); set local role authenticated;
select ok(not ('roles.view' in (select public.my_permissions((select ta from ids))))
  and (select count(*)::int from public.roles) = 1, 'a scope never opens a tenant-wide key (only his own role shows)');

reset role; select pg_temp.assign((select r_team from ids), 'own_team', null); set local role authenticated;
select is(pg_temp.seen(), array['S-002', 'S-003', 'S-004'], 'own team: the cards below his own (and his own card), not above or beside');
update public.employees set title = 'Kıdemli Satış Uzmanı' where employee_no in ('S-003', 'S-001');
reset role;
select results_eq($$select employee_no, title from public.employees where employee_no in ('S-001', 'S-003')
  order by employee_no$$, $$values ('S-001'::text, null::text), ('S-003', 'Kıdemli Satış Uzmanı')$$,
  'scoped edit changes only cards in scope');
set local role authenticated;
select is((select count(*)::int from public.employee_payroll((select id from e where no = 'S-003'))), 1,
  'scoped payroll.view answers for a card in scope');
select is((select count(*)::int from public.employee_payroll((select id from e where no = 'S-001'))), 0,
  'and nothing for a card out of scope');

reset role;
update public.tenants set status = 'locked' where slug = 'rs-test-a';
set local role authenticated;
select is(pg_temp.seen(), '{}'::text[], 'a locked tenant ends scoped access too');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fb0","role":"authenticated","aal":"aal1"}', true);
select ok(not exists (select 1 from public.employees e join e x on x.id = e.id), 'another tenant reads none of A');

select * from finish();
rollback;
