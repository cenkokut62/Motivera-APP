-- The firm's own card fields in flow conditions (doc §4). Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000030a0', 'cf-owner@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cf-test-a', '00000000-0000-4000-a000-0000000030a0');
create function pg_temp.tid() returns uuid language sql as $$ select id from public.tenants where slug = 'cf-test-a' $$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, n from public.organizations, unnest(array['Satış', 'Depo']) n where tenant_id = pg_temp.tid() and name = 'Merkez';
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000030a1', id, 'Uzman' from public.departments where tenant_id = pg_temp.tid() and name = 'Satış';

insert into public.custom_fields (id, tenant_id, label, kind, options, personal, department_id, position) values
  ('60000000-0000-4000-a000-000000003001', pg_temp.tid(), 'Beden', 'select', array['S', 'M'], false, null, 1),
  ('60000000-0000-4000-a000-000000003002', pg_temp.tid(), 'Servis', 'boolean', null, true, null, 2),
  ('60000000-0000-4000-a000-000000003003', pg_temp.tid(), 'Forklift puanı', 'number', null, false,
    (select id from public.departments where tenant_id = pg_temp.tid() and name = 'Depo'), 3);
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, custom) values
  ('50000000-0000-4000-a000-0000000030a1', 'A1', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite',
    '{"60000000-0000-4000-a000-000000003001": "M"}');
create function pg_temp.emp() returns uuid language sql as $$
  select id from public.employees where employee_no = 'A1' and tenant_id = pg_temp.tid()
$$;
insert into public.employee_personal (employee_id, mobile_phone, custom)
values (pg_temp.emp(), '+905320000030', '{"60000000-0000-4000-a000-000000003002": false}')
on conflict (employee_id) do update set custom = excluded.custom;

insert into public.flows (id, tenant_id, name) values ('30000000-0000-4000-a000-000000003001', pg_temp.tid(), 'Ek alan akışı');
create temp table def as select jsonb_build_object('start', 'a', 'trigger', '{"kind": "manual"}'::jsonb, 'nodes', jsonb_build_object(
  'a', jsonb_build_object('type', 'read', 'source', 'custom', 'fields', jsonb_build_object(
    'beden', '60000000-0000-4000-a000-000000003001', 'servis', '60000000-0000-4000-a000-000000003002',
    'puan', '60000000-0000-4000-a000-000000003003'), 'next', 'b'),
  'b', '{"type": "condition", "branches": [{"when": {"op": "eq", "args": [{"var": "vars.beden"}, "M"]}, "next": "ok"}], "default": "no"}'::jsonb,
  'ok', '{"type": "end", "outcome": "approved"}'::jsonb,
  'no', '{"type": "end", "outcome": "rejected"}'::jsonb)) as d;
select lives_ok($$select private.flow_validate(d) from def$$, 'a definition reading own fields is valid');
select throws_ok($$select private.flow_validate(jsonb_set(d, '{nodes,a,fields,beden}', '"Beden"')) from def$$,
  '22023', null, 'by id, never by label');
insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
select pg_temp.tid(), '30000000-0000-4000-a000-000000003001', d, 'published', 1, now() from def;
create temp table run as
  select private.flow_start('30000000-0000-4000-a000-000000003001', pg_temp.emp(), null, '{}') as id;
create function pg_temp.r() returns public.flow_runs language sql as $$
  select r.* from public.flow_runs r join run on run.id = r.id
$$;
select is((pg_temp.r()).context -> 'vars' -> 'beden', '"M"'::jsonb, concat('the work field is read: ', (pg_temp.r()).status, ' ', (pg_temp.r()).outcome, ' ', (pg_temp.r()).context));
select is((pg_temp.r()).outcome, 'approved', concat('the condition saw it: ', (pg_temp.r()).status, ' ', (pg_temp.r()).current_node, ' ', (pg_temp.r()).error));
select is((pg_temp.r()).context -> 'vars' -> 'servis', 'false'::jsonb, 'and the personal one, false included');
select is((pg_temp.r()).context -> 'vars' -> 'puan', 'null'::jsonb, 'a field of another department reads empty');

select throws_ok($$delete from public.custom_fields where id = '60000000-0000-4000-a000-000000003001'$$,
  '23503', null, 'a field in a published flow stays');
insert into public.custom_fields (id, tenant_id, label, kind) values
  ('60000000-0000-4000-a000-000000003004', pg_temp.tid(), 'Kullanılmayan', 'text');
select lives_ok($$delete from public.custom_fields where id = '60000000-0000-4000-a000-000000003004'$$, 'an unused one goes');
update public.flow_versions set status = 'archived' where flow_id = '30000000-0000-4000-a000-000000003001';
select lives_ok($$delete from public.custom_fields where id = '60000000-0000-4000-a000-000000003001'$$,
  'once unpublished it can go');

select * from finish();
rollback;
