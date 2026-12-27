-- Organization units: unit head as manager (only where switched on), department head skips teams,
-- sibling names, shared departments, isolation. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000030a0', 'ou-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000030a1', 'ou-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000030b0', 'ou-owner-b@example.invalid');
select create_tenant_with_owner('Doğu Saha', 'ou-test-a', '00000000-0000-4000-a000-0000000030a0');
select create_tenant_with_owner('Batı Saha', 'ou-test-b', '00000000-0000-4000-a000-0000000030b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000030a1' from public.tenants where slug = 'ou-test-a';
insert into public.organizations (id, tenant_id, name)
select '60000000-0000-4000-a000-000000003000', id, 'Merkez' from public.tenants where slug = 'ou-test-a';
select is((select head_approval from public.organizations where id = '60000000-0000-4000-a000-000000003000'),
  false, 'unit heads do not count until switched on');
update public.organizations set head_approval = true where id = '60000000-0000-4000-a000-000000003000';

-- Satış (department) > GarantiBBVA (project) > Marmara (region) > İstanbul (team)
insert into public.departments (id, organization_id, parent_department_id, kind, name)
select ('70000000-0000-4000-a000-00000000300' || n)::uuid, '60000000-0000-4000-a000-000000003000',
  case when p > 0 then ('70000000-0000-4000-a000-00000000300' || p)::uuid end, kind, name
from (values (1, 0, 'department', 'Satış'), (2, 1, 'project', 'GarantiBBVA'), (3, 2, 'region', 'Marmara'),
  (4, 3, 'team', 'İstanbul'), (5, 1, 'project', 'Yapı Kredi'), (6, 5, 'region', 'Marmara')) v(n, p, kind, name);
select is((select count(*)::int from public.departments where name = 'Marmara'), 2,
  'the same name may sit under two projects');
select throws_ok($$insert into public.departments (organization_id, parent_department_id, name)
  values ('60000000-0000-4000-a000-000000003000', '70000000-0000-4000-a000-000000003002', 'Marmara')$$,
  '23505', null, 'siblings need different names');
select throws_ok($$insert into public.departments (organization_id, name)
  values ('60000000-0000-4000-a000-000000003000', 'Satış')$$, '23505', null, 'top units too');

insert into public.positions (id, department_id, name)
select ('50000000-0000-4000-a000-00000000300' || n)::uuid, ('70000000-0000-4000-a000-00000000300' || n)::uuid, 'Kadro ' || n
from generate_series(1, 4) n;
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-000000003001', 'SM', 'Enes', 'Yıldız', current_date, 'indefinite', null),
  ('50000000-0000-4000-a000-000000003002', 'KO', 'Burak', 'Şahin', current_date, 'indefinite', null),
  ('50000000-0000-4000-a000-000000003004', 'TL', 'Merve', 'Aslan', current_date, 'indefinite', null),
  ('50000000-0000-4000-a000-000000003004', 'ST', 'Kaan', 'Öz', current_date, 'indefinite', '00000000-0000-4000-a000-0000000030a1');
create function pg_temp.emp(no text) returns uuid language sql as $$
  select e.id from public.employees e join public.tenants t on t.id = e.tenant_id
  where t.slug = 'ou-test-a' and e.employee_no = no
$$;
grant execute on function pg_temp.emp(text) to public;
update public.departments d set manager_employee_id = pg_temp.emp(v.no)
from (values ('70000000-0000-4000-a000-000000003001'::uuid, 'SM'),
  ('70000000-0000-4000-a000-000000003002', 'KO'), ('70000000-0000-4000-a000-000000003004', 'TL')) v(id, no)
where d.id = v.id;

select is((select array[manager_employee_id::text, source] from public.employee_managers where employee_id = pg_temp.emp('ST')),
  array[pg_temp.emp('TL')::text, 'unit'], 'a team member reports to the team lead');
select is((select manager_employee_id from public.employee_managers where employee_id = pg_temp.emp('TL')),
  pg_temp.emp('KO'), 'an empty region head is skipped');
select is((select source from public.employee_managers where employee_id = pg_temp.emp('SM')),
  'top', 'nobody is their own manager');
select is(private.department_of('70000000-0000-4000-a000-000000003004'),
  '70000000-0000-4000-a000-000000003001'::uuid, 'the department of a team is above it');

-- The person who heads the department but sits in a team below it does not report to that team's lead.
update public.departments set manager_employee_id = pg_temp.emp('ST') where id = '70000000-0000-4000-a000-000000003001';
select is((select manager_employee_id from public.employee_managers where employee_id = pg_temp.emp('ST')),
  null, 'no loop with a head below');
update public.departments set manager_employee_id = pg_temp.emp('SM') where id = '70000000-0000-4000-a000-000000003001';

-- A project with no department above it still has a "department head".
update public.departments set parent_department_id = null where id = '70000000-0000-4000-a000-000000003002';
select is(private.department_of('70000000-0000-4000-a000-000000003004'),
  '70000000-0000-4000-a000-000000003002'::uuid, 'falls back to the project');
update public.departments set parent_department_id = '70000000-0000-4000-a000-000000003001'
where id = '70000000-0000-4000-a000-000000003002';

update public.organizations set head_approval = false where id = '60000000-0000-4000-a000-000000003000';
select is((select manager_employee_id from public.employee_managers where employee_id = pg_temp.emp('ST')),
  null, 'switched off, unit heads do not count');
update public.organizations set head_approval = true where id = '60000000-0000-4000-a000-000000003000';

insert into public.department_services (department_id, project_id, tenant_id)
select '70000000-0000-4000-a000-000000003001', '70000000-0000-4000-a000-000000003002', id
from public.tenants where slug = 'ou-test-a';

select set_config('t.st', pg_temp.emp('ST')::text, true), set_config('t.tl', pg_temp.emp('TL')::text, true);

-- A plain member reads the structure and their own manager, and cannot write.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000030a1","role":"authenticated","aal":"aal1"}', true);
select is((select manager_employee_id::text from public.employee_managers
  where employee_id = current_setting('t.st')::uuid), current_setting('t.tl'), 'a member sees their manager');
select is((select count(*)::int from public.department_services), 1, 'members read shared departments');
-- The parent position still wins for a plain member, who cannot see its holder's card.
reset role;
update public.positions set parent_position_id = '50000000-0000-4000-a000-000000003001'
where id = '50000000-0000-4000-a000-000000003004';
select set_config('t.sm', pg_temp.emp('SM')::text, true);
set local role authenticated;
select is((select source from public.employee_managers where employee_id = current_setting('t.st')::uuid),
  'ambiguous', 'a hidden position holder is not replaced by the unit head');
select throws_ok($$insert into public.department_services (department_id, project_id, tenant_id)
  select '70000000-0000-4000-a000-000000003001', '70000000-0000-4000-a000-000000003005', id from public.tenants$$,
  '42501', null, 'members without org.edit cannot link');

-- Another tenant sees nothing and cannot link.
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000030b0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select 1 from public.department_services$$, 'other tenant reads no links');
select throws_ok($$insert into public.department_services (department_id, project_id, tenant_id)
  values ('70000000-0000-4000-a000-000000003001', '70000000-0000-4000-a000-000000003005',
    (select id from public.tenants where slug = 'ou-test-b'))$$, '23503', null, 'cannot link another tenant''s units');
reset role;

select * from finish();
rollback;
