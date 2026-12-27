-- apply_org_changes: one transaction, caller's own permissions, stale values refused. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000031a0', 'os-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000031a1', 'os-editor@example.invalid'),
  ('00000000-0000-4000-a000-0000000031b0', 'os-owner-b@example.invalid');
select create_tenant_with_owner('Saha A', 'os-test-a', '00000000-0000-4000-a000-0000000031a0');
select create_tenant_with_owner('Saha B', 'os-test-b', '00000000-0000-4000-a000-0000000031b0');
select set_config('t.a', (select id::text from public.tenants where slug = 'os-test-a'), true),
  set_config('t.b', (select id::text from public.tenants where slug = 'os-test-b'), true);
insert into public.tenant_members (tenant_id, user_id)
values (current_setting('t.a')::uuid, '00000000-0000-4000-a000-0000000031a1');
insert into public.organizations (id, tenant_id, name)
values ('60000000-0000-4000-a000-000000003100', current_setting('t.a')::uuid, 'Merkez');
-- A role that may edit the structure but not employees.
insert into public.roles (id, tenant_id, name)
values ('80000000-0000-4000-a000-000000003100', current_setting('t.a')::uuid, 'Şema');
insert into public.role_permissions (role_id, tenant_id, permission_key)
values ('80000000-0000-4000-a000-000000003100', current_setting('t.a')::uuid, 'org.edit');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (current_setting('t.a')::uuid, '00000000-0000-4000-a000-0000000031a1', '80000000-0000-4000-a000-000000003100');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')::text, true)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a0');
select lives_ok($$select public.apply_org_changes(current_setting('t.a')::uuid, $j${
  "add_units": [
    {"id": "70000000-0000-4000-a000-000000003101", "organization_id": "60000000-0000-4000-a000-000000003100", "parent": null, "kind": "department", "name": "Satış"},
    {"id": "70000000-0000-4000-a000-000000003102", "organization_id": "60000000-0000-4000-a000-000000003100", "parent": "70000000-0000-4000-a000-000000003101", "kind": "team", "name": "Ankara"}],
  "add_roles": [{"id": "50000000-0000-4000-a000-000000003101", "unit": "70000000-0000-4000-a000-000000003102", "name": "Temsilci", "headcount": 2}]
}$j$)$$, 'units and roles are saved together');
reset role;
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
values ('50000000-0000-4000-a000-000000003101', 'P1', 'Kaan', 'Öz', current_date, 'indefinite');
select set_config('t.p', (select id::text from public.employees where employee_no = 'P1'
  and tenant_id = current_setting('t.a')::uuid), true);
set local role authenticated;

select pg_temp.as_user('00000000-0000-4000-a000-0000000031a1');
select lives_ok($$select public.apply_org_changes(current_setting('t.a')::uuid,
  '{"set_units": [{"id": "70000000-0000-4000-a000-000000003102", "name": "Ankara 1"}]}')$$, 'org.edit renames');
select throws_ok($$select public.apply_org_changes(current_setting('t.a')::uuid, jsonb_build_object(
  'set_units', '[{"id": "70000000-0000-4000-a000-000000003101", "name": "Geçici"}]'::jsonb,
  'people', jsonb_build_array(jsonb_build_object('id', current_setting('t.p'), 'position_id', '50000000-0000-4000-a000-000000003101'))))$$,
  '42501', null, 'org.edit alone cannot move a person');
reset role;
select is((select name from public.departments where id = '70000000-0000-4000-a000-000000003101'), 'Satış',
  'a failing call saves nothing');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a0');
select throws_ok($$select public.apply_org_changes(current_setting('t.a')::uuid,
  '{"set_units": [{"id": "70000000-0000-4000-a000-000000003102", "parent": null, "old_parent": null}]}')$$,
  '42501', null, 'a stale parent is refused');
select lives_ok($$select public.apply_org_changes(current_setting('t.a')::uuid,
  '{"budgets": [{"unit": "70000000-0000-4000-a000-000000003101", "amount": 500}],
    "heads": [{"id": "70000000-0000-4000-a000-000000003101", "head": null, "old_head": null}],
    "add_roles": [{"id": "50000000-0000-4000-a000-000000003102", "unit": "70000000-0000-4000-a000-000000003101", "name": "Personel", "seat": "unassigned"}]}')$$,
  'budget, head and seat are saved');
select throws_ok($$select public.apply_org_changes(current_setting('t.a')::uuid,
  '{"del_roles": ["50000000-0000-4000-a000-000000003101"]}')$$,
  '23503', null, 'a role somebody holds cannot go');
select pg_temp.as_user('00000000-0000-4000-a000-0000000031b0');
select throws_ok($$select public.apply_org_changes(current_setting('t.a')::uuid,
  '{"set_units": [{"id": "70000000-0000-4000-a000-000000003101", "name": "Sızma"}]}')$$,
  '42501', null, 'another tenant is refused');
-- Undo of a deleted unit: the positions come back with who reports to whom.
select pg_temp.as_user('00000000-0000-4000-a000-0000000031a0');
select lives_ok($$select public.apply_org_changes(current_setting('t.a')::uuid, $j${
  "add_units": [{"id": "70000000-0000-4000-a000-000000003103", "organization_id": "60000000-0000-4000-a000-000000003100", "parent": null, "kind": "department", "name": "Depo"}],
  "add_roles": [
    {"id": "50000000-0000-4000-a000-000000003103", "unit": "70000000-0000-4000-a000-000000003103", "name": "Memur", "parent": "50000000-0000-4000-a000-000000003104"},
    {"id": "50000000-0000-4000-a000-000000003104", "unit": "70000000-0000-4000-a000-000000003103", "name": "Müdür"}]
}$j$)$$, 'a role may report to one added after it in the same call');
reset role;
select is((select parent_position_id from public.positions where id = '50000000-0000-4000-a000-000000003103'),
  '50000000-0000-4000-a000-000000003104'::uuid, 'the reporting line is written');

select * from finish();
rollback;
