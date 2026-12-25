-- Card lists and the firm's probation period: who reads and writes them, when a list is refused. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000071a0', 'el-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000071b0', 'el-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000071c0', 'el-member-a@example.invalid');
select create_tenant_with_owner('Kaya Tekstil', 'el-test-a', '00000000-0000-4000-a000-0000000071a0');
select create_tenant_with_owner('Trakya Tekstil', 'el-test-b', '00000000-0000-4000-a000-0000000071b0');
select private.seed_tenant_roles(id) from public.tenants where slug like 'el-test-_';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug like 'el-test-_';
insert into public.tenant_members (tenant_id, user_id)
  select id, '00000000-0000-4000-a000-0000000071c0' from public.tenants where slug = 'el-test-a';
create temp table t as select slug, id from public.tenants where slug like 'el-test-_';
create temp table e (no text primary key, id uuid);
grant all on t, e to public;
insert into public.departments (id, tenant_id, organization_id, name)
  select ('71000000-0000-4000-a000-00000000000' || right(t.slug, 1))::uuid, t.id, o.id, 'Satış'
  from t join public.organizations o on o.tenant_id = t.id;
insert into public.positions (id, tenant_id, department_id, name)
  select ('72000000-0000-4000-a000-00000000000' || right(t.slug, 1))::uuid, t.id,
    ('71000000-0000-4000-a000-00000000000' || right(t.slug, 1))::uuid, 'Satış Uzmanı' from t;

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000071' || uid,
    'role', 'authenticated', 'aal', 'aal1')::text, true)
$$;
create function pg_temp.addresses(n int) returns jsonb language sql as $$
  select '[["province", "", "Deneme İl", null], ["district", "Deneme İl", "Deneme İlçe", null]]'::jsonb
    || (select jsonb_agg(jsonb_build_array('neighborhood', 'Deneme İl/Deneme İlçe', 'Mahalle ' || i, '34' || i)) from generate_series(1, n) i)
$$;

-- The live lists stay out of the way.
delete from public.reference_items;
update private.reference_sources set attempted_at = null, updated_at = null, version = null, items = 0, error = null;

set local role service_role;
select is((select array_agg(source order by source) from public.reference_due()), array['address', 'university'], 'a source never read is due');
select is(public.save_reference('address', pg_temp.addresses(20), 'v1'), 22, 'the first list is stored');
select is((select array_agg(source) from public.reference_due()), array['university'], 'and not due again for a month');
select throws_ok($$select public.save_reference('address', pg_temp.addresses(10), 'v2')$$, '22023', 'list too short', 'a clearly shorter list is refused');
select throws_ok($$select public.save_reference('address', '[["university", "", "X", null]]', 'v2')$$, '22023', null, 'a source fills only its own lists');
select throws_ok($$select public.save_reference('university', '[]', 'v2')$$, '22023', 'list too short', 'an empty list is refused');
select throws_ok($$select public.save_reference('baska', '[]', 'v2')$$, '22023', 'unknown source', 'only known sources');
select is((select count(*)::int from public.reference_items), 22, 'the old list stays');
select is(public.save_reference('address', pg_temp.addresses(19), 'v2'), 21, 'a small change replaces the list');
select is(public.save_reference('address', null, 'v2'), 21, 'nothing new keeps it');
select lives_ok($$select public.reference_failed('address', 'Ayşe http 500')$$, 'a failure is noted');
reset role;
select is((select error from private.reference_sources where source = 'address'), 'other', 'without foreign text');
select is((select count(*)::int from public.reference_due() where source = 'address'), 0, 'a failed source waits a day');
update private.reference_sources set attempted_at = now() - interval '25 hours' where source = 'address';
select is((select version from public.reference_due() where source = 'address'), 'v2', 'then it is due with the stored version');

set local role anon;
select throws_ok('select * from public.reference_items', '42501', null, 'signed-out visitors do not read the lists');
set local role authenticated;
select pg_temp.as_user('c0');
select is((select count(*)::int from public.reference_items where list = 'neighborhood'), 19, 'signed-in people read them');
select throws_ok($$insert into public.reference_items (list, name) values ('province', 'X')$$, '42501', null, 'but do not write');
select throws_ok('delete from public.reference_items', '42501', null, 'or delete');
select throws_ok($$select public.save_reference('address', null, 'x')$$, '42501', null, 'nor call the refresh');
select throws_ok($$select public.reference_failed('address', 'x')$$, '42501', null, 'or report a failure');

-- Probation period
select is((select probation_period from public.tenants where slug = 'el-test-a'), 'P2M', 'two months unless the firm says otherwise');
update public.tenants set probation_period = 'P1M' where slug = 'el-test-a';
select is((select probation_period from public.tenants where slug = 'el-test-a'), 'P2M', 'a member without settings.edit cannot change it');
select pg_temp.as_user('a0');
update public.tenants set probation_period = 'P45D' where slug like 'el-test-_';
select is((select probation_period from public.tenants where slug = 'el-test-a'), 'P45D', 'the owner sets days or months');
select throws_ok($$update public.tenants set probation_period = 'P5M' where slug = 'el-test-a'$$, '23514', null, 'at most four months');
select throws_ok($$update public.tenants set probation_period = 'P121D' where slug = 'el-test-a'$$, '23514', null, 'or 120 days');

-- New personal fields and school suggestions
insert into e select 'a', public.create_employee(
  '{"employee_no":"1","first_name":"Elif","last_name":"Demir","hire_date":"2026-01-05","contract_type":"indefinite","education_level":"high_school","position_id":"72000000-0000-4000-a000-00000000000a"}',
  '{"mobile_phone":"+905550007101","city":"Deneme İl","district":"Deneme İlçe","neighborhood":"Mahalle 1","school":"Kabataş Erkek Lisesi","school_department":"Sayısal"}');
select is((select neighborhood || '/' || school_department from public.employee_personal where employee_id = (select id from e where no = 'a')),
  'Mahalle 1/Sayısal', 'a new card keeps the neighbourhood and the department');
select is(array(select public.school_names((select id from t where slug = 'el-test-a'))), array['Kabataş Erkek Lisesi'], 'high schools on the cards are suggested');
select pg_temp.as_user('b0');
select is(array(select public.school_names((select id from t where slug = 'el-test-a'))), '{}'::text[], 'not to another firm');
update public.employee_personal set neighborhood = 'Başka' where employee_id = (select id from e where no = 'a');
reset role;
select is((select neighborhood from public.employee_personal where employee_id = (select id from e where no = 'a')), 'Mahalle 1', 'another firm cannot change the card');
select is((select probation_period from public.tenants where slug = 'el-test-b'), 'P2M', 'nor its probation period');
select ok(private.flow_reads_closed('{"nodes":{"n1":{"type":"read","source":"employee","fields":{"a":"neighborhood"}}}}')
  and private.flow_reads_closed('{"nodes":{"n1":{"type":"read","source":"employee","fields":{"a":"school_department"}}}}'), 'a support session does not see flows that read them');

select * from finish();
rollback;
