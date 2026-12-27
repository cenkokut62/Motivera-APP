-- Organization structure: default organization, tenant isolation, org.edit, integrity rules.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000008a0', 'org-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000008b0', 'org-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000008c0', 'org-member-a@example.invalid');
select create_tenant_with_owner('Anadolu Gıda', 'org-test-a', '00000000-0000-4000-a000-0000000008a0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'org-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'org-test-a';
select create_tenant_with_owner('Bursa Makine', 'org-test-b', '00000000-0000-4000-a000-0000000008b0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'org-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'org-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000008c0' from public.tenants where slug = 'org-test-a';

select results_eq($$select o.name from public.organizations o join public.tenants t on t.id = o.tenant_id
  where t.slug = 'org-test-a'$$, $$values ('Anadolu Gıda')$$, 'new tenant gets a default organization');
-- Since 2026-12-16 signup opens no organization, so only this test's tenants are checked.
select ok(not exists (select 1 from public.tenants t where t.slug like 'org-test-%' and not exists (
  select 1 from public.organizations o where o.tenant_id = t.id)), 'every test tenant has an organization');
select ok((select 'org.edit' = any (permission_keys) from public.role_templates where name = 'İK'),
  'İK template edits the structure');

-- Owner A builds a structure.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000008a0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name)
select o.id, 'Satış' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug = 'org-test-a';
insert into public.locations (organization_id, name)
select o.id, 'İstanbul Merkez' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug = 'org-test-a';
insert into public.teams (department_id, name) select id, 'Kurumsal Satış' from public.departments where name = 'Satış';
insert into public.positions (department_id, name) select id, 'Satış Müdürü' from public.departments where name = 'Satış';
insert into public.positions (department_id, team_id, location_id, parent_position_id, name)
select d.id, tm.id, l.id, p.id, 'Satış Uzmanı'
from public.departments d join public.teams tm on tm.department_id = d.id
join public.locations l on l.name = 'İstanbul Merkez' join public.positions p on p.name = 'Satış Müdürü'
where d.name = 'Satış';

select results_eq($$select tenant_id from public.positions where name = 'Satış Uzmanı'$$,
  $$select id from public.tenants where slug = 'org-test-a'$$, 'tenant comes from the department');
select throws_ok($$update public.positions set parent_position_id = (select id from public.positions where name = 'Satış Uzmanı')
  where name = 'Satış Müdürü'$$, 'P0001', 'Pozisyon kendi altındaki bir pozisyona bağlanamaz', 'no reporting cycles');
select throws_ok($$delete from public.departments where name = 'Satış'$$, '23503', null,
  'a department with positions cannot be deleted');
select throws_ok($$delete from public.organizations$$, 'P0001', 'Firmanın son organizasyonu silinemez',
  'the last organization stays');
select throws_ok($$update public.departments set organization_id = organization_id$$, '42501', null,
  'departments are not moved between organizations');

-- Departments under departments.
insert into public.departments (organization_id, parent_department_id, name)
select organization_id, id, 'Bayi Kanalı' from public.departments where name = 'Satış';
insert into public.departments (organization_id, parent_department_id, name)
select organization_id, id, 'Ege Bayileri' from public.departments where name = 'Bayi Kanalı';
select results_eq($$select p.name from public.departments d join public.departments p on p.id = d.parent_department_id
  where d.name = 'Ege Bayileri'$$, $$values ('Bayi Kanalı')$$, 'a department sits under another');
select throws_ok($$update public.departments set parent_department_id = (select id from public.departments where name = 'Ege Bayileri')
  where name = 'Satış'$$, 'P0001', 'Departman kendi altındaki bir departmana bağlanamaz', 'no department cycles');
select throws_ok($$update public.departments set parent_department_id = id where name = 'Satış'$$, null, null,
  'a department is not under itself');
select throws_ok($$delete from public.departments where name = 'Bayi Kanalı'$$, '23503', null,
  'a department with departments under it cannot be deleted');
insert into public.organizations (tenant_id, name)
select id, 'Anadolu Lojistik' from public.tenants where slug = 'org-test-a';
insert into public.departments (organization_id, name) select id, 'Depo' from public.organizations where name = 'Anadolu Lojistik';
select throws_ok($$update public.departments set parent_department_id = (select id from public.departments where name = 'Satış')
  where name = 'Depo'$$, '23503', null, 'the parent is in the same organization');
update public.departments set parent_department_id = null where name = 'Ege Bayileri';
select results_eq($$select parent_department_id from public.departments where name = 'Ege Bayileri'$$, $$values (null::uuid)$$,
  'and can move back to the top');

-- Owner B sees nothing of A and cannot attach to it.
select set_config('t.dept_a', (select id::text from public.departments where name = 'Satış'), true);
select set_config('t.pos_a', (select id::text from public.positions where name = 'Satış Müdürü'), true);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000008b0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select 1 from public.positions where name like 'Satış%'$$, 'other tenant reads no positions');
select is_empty($$select 1 from public.departments where name = 'Satış'$$, 'other tenant reads no departments');
select throws_ok($$insert into public.teams (department_id, name)
  values (current_setting('t.dept_a')::uuid, 'Sızma')$$, '42501', null,
  'cannot add a team to another tenant''s department');
insert into public.departments (organization_id, name) select id, 'Yönetim' from public.organizations;
select throws_ok($$update public.departments set parent_department_id = current_setting('t.dept_a')::uuid$$, '23503', null,
  'cannot sit under a department of another tenant');
select throws_ok($$insert into public.positions (department_id, parent_position_id, name)
  select id, current_setting('t.pos_a')::uuid, 'Genel Müdür' from public.departments where name = 'Yönetim'$$,
  '23503', null, 'cannot report to a position in another tenant');
update public.positions set name = 'ele geçirildi' where name = 'Satış Uzmanı';
reset role;
select results_eq($$select count(*)::int from public.positions where name = 'Satış Uzmanı' and tenant_id = (select id from public.tenants where slug = 'org-test-a')$$, $$values (1)$$,
  'other tenant cannot rename positions');

-- A member without org.edit reads but cannot write.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000008c0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select name from public.positions order by name$$,
  $$values ('Satış Müdürü'), ('Satış Uzmanı')$$, 'members read the structure');
select throws_ok($$insert into public.departments (organization_id, name)
  select id, 'Finans' from public.organizations limit 1$$, '42501', null, 'members without org.edit cannot add');
reset role;

select set_config('t.tenant_a', id::text, true) from public.tenants where slug = 'org-test-a';
delete from public.tenants where slug = 'org-test-a';
select is_empty($$select 1 from public.positions where tenant_id = current_setting('t.tenant_a')::uuid$$,
  'deleting a tenant removes its structure');

select * from finish();
rollback;
