-- Org structure import: one transaction, insert only, RLS and org.edit apply.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000fa0', 'oi-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-000000000fb0', 'oi-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-000000000fc0', 'oi-member-a@example.invalid');
select create_tenant_with_owner('Ege Lojistik', 'oi-test-a', '00000000-0000-4000-a000-000000000fa0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'oi-test-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'oi-test-a';
select create_tenant_with_owner('Trakya Tekstil', 'oi-test-b', '00000000-0000-4000-a000-000000000fb0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'oi-test-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'oi-test-b';
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-000000000fc0' from public.tenants where slug = 'oi-test-a';
create temp table ids as
select (select id from public.tenants where slug = 'oi-test-a') ta,
  (select id from public.organizations where name = 'Ege Lojistik') oa,
  (select id from public.organizations where name = 'Trakya Tekstil') ob;
grant select on ids to public;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fa0","role":"authenticated","aal":"aal1"}', true);
insert into public.departments (organization_id, name) select oa, 'Yönetim' from ids;
insert into public.positions (department_id, name)
select id, 'Genel Müdür' from public.departments where name = 'Yönetim';

select is(public.import_org_structure((select ta from ids), jsonb_build_object(
  'locations', jsonb_build_array(jsonb_build_object('key', 'l1', 'organization',
    jsonb_build_object('id', (select oa from ids)), 'name', 'Manisa Depo')),
  'departments', jsonb_build_array(jsonb_build_object('key', 'd1', 'organization',
    jsonb_build_object('id', (select oa from ids)), 'name', 'Lojistik')),
  'teams', jsonb_build_array(jsonb_build_object('key', 't1', 'department',
    jsonb_build_object('new', 'd1'), 'name', 'Sevkiyat')),
  'positions', jsonb_build_array(
    jsonb_build_object('key', 'p2', 'department', jsonb_build_object('new', 'd1'),
      'team', jsonb_build_object('new', 't1'), 'location', jsonb_build_object('new', 'l1'),
      'parent', jsonb_build_object('new', 'p1'), 'name', 'Sevkiyat Sorumlusu', 'headcount', 3),
    jsonb_build_object('key', 'p1', 'department', jsonb_build_object('new', 'd1'),
      'team', null, 'location', null,
      'parent', jsonb_build_object('id', (select id from public.positions where name = 'Genel Müdür')),
      'name', 'Lojistik Müdürü', 'headcount', null)))),
  '{"organizations":0,"locations":1,"departments":1,"teams":1,"positions":2}'::jsonb,
  'the plan is created and counted');
select is((select pp.name from public.positions p join public.positions pp on pp.id = p.parent_position_id
  where p.name = 'Sevkiyat Sorumlusu'), 'Lojistik Müdürü', 'a position reports to one created later in the plan');
select is((select pp.name from public.positions p join public.positions pp on pp.id = p.parent_position_id
  where p.name = 'Lojistik Müdürü'), 'Genel Müdür', 'a new position reports to an existing one');
select is((select concat(t.name, '/', l.name, '/', p.headcount) from public.positions p
  join public.teams t on t.id = p.team_id join public.locations l on l.id = p.location_id
  where p.name = 'Sevkiyat Sorumlusu'), 'Sevkiyat/Manisa Depo/3', 'team, location and headcount are set');

select throws_ok($$select public.import_org_structure((select ta from ids), jsonb_build_object(
  'departments', jsonb_build_array(jsonb_build_object('key', 'd1', 'organization',
    jsonb_build_object('id', (select oa from ids)), 'name', 'Finans')),
  'positions', jsonb_build_array(
    jsonb_build_object('key', 'a', 'department', jsonb_build_object('new', 'd1'),
      'parent', jsonb_build_object('new', 'b'), 'name', 'Muhasebe Uzmanı'),
    jsonb_build_object('key', 'b', 'department', jsonb_build_object('new', 'd1'),
      'parent', jsonb_build_object('new', 'a'), 'name', 'Finans Müdürü'))))$$,
  'P0001', 'Pozisyon kendi altındaki bir pozisyona bağlanamaz', 'a reporting loop is refused');
select is((select count(*)::int from public.departments where name = 'Finans'), 0,
  'a failed import leaves nothing behind');

select public.import_org_structure((select ta from ids), jsonb_build_object('departments', jsonb_build_array(
  jsonb_build_object('key', 'a', 'organization', jsonb_build_object('id', (select oa from ids)), 'name', 'Filo',
    'parent', jsonb_build_object('new', 'b')),
  jsonb_build_object('key', 'b', 'organization', jsonb_build_object('id', (select oa from ids)), 'name', 'Operasyon',
    'parent', jsonb_build_object('id', (select id from public.departments where name = 'Yönetim'))))));
select results_eq($$select d.name, p.name from public.departments d join public.departments p on p.id = d.parent_department_id
  order by 1$$, $$values ('Filo', 'Operasyon'), ('Operasyon', 'Yönetim')$$,
  'a new department sits under a new or an existing one');
-- The copy of the data asks for a recent password entry.
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-000000000fa0',
  'role', 'authenticated', 'aal', 'aal1', 'amr', json_build_array(json_build_object('method', 'password',
  'timestamp', extract(epoch from now())::bigint - 10)))::text, true);
select ok((select public.export_tenant_data(ta) -> 'departments' from ids)
  @> '[{"department": "Filo", "parent": "Operasyon"}]', 'the copy of the data names the department above');

select throws_ok($$select public.import_org_structure((select ta from ids), jsonb_build_object(
  'departments', jsonb_build_array(jsonb_build_object('key', 'x', 'organization',
    jsonb_build_object('id', (select ob from ids)), 'name', 'Sızma')))) $$,
  '42501', null, 'another tenant''s organization cannot be used');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fc0","role":"authenticated","aal":"aal1"}', true);
select throws_ok($$select public.import_org_structure((select ta from ids), '{}'::jsonb)$$, '42501', null,
  'without org.edit nothing is imported');

select * from finish();
rollback;
