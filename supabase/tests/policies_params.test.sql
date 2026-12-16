-- Policies and parameters (F2.2a): versions, typed values, organization overrides, pinning into runs,
-- the "Veri oku" node and the salary rule (used in expressions, never stored). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000013a0', 'pp-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000013a1', 'pp-member-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000013b0', 'pp-owner-b@example.invalid');
select create_tenant_with_owner('Marmara Gıda', 'pp-test-a', '00000000-0000-4000-a000-0000000013a0');
select create_tenant_with_owner('Toros Kimya', 'pp-test-b', '00000000-0000-4000-a000-0000000013b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000013a1' from public.tenants where slug = 'pp-test-a';

-- Two organizations in A, one employee each; a role in B to try as a foreign value.
insert into public.organizations (id, tenant_id, name)
select v.id::uuid, t.id, v.name from public.tenants t,
  (values ('50000000-0000-4000-a000-0000000013a1', 'İstanbul Fabrika'),
          ('50000000-0000-4000-a000-0000000013a2', 'Bursa Depo')) v(id, name)
where t.slug = 'pp-test-a';
insert into public.departments (id, organization_id, name) values
  ('51000000-0000-4000-a000-0000000013a1', '50000000-0000-4000-a000-0000000013a1', 'Üretim'),
  ('51000000-0000-4000-a000-0000000013a2', '50000000-0000-4000-a000-0000000013a2', 'Lojistik');
insert into public.positions (id, department_id, name) values
  ('52000000-0000-4000-a000-0000000013a1', '51000000-0000-4000-a000-0000000013a1', 'Operatör'),
  ('52000000-0000-4000-a000-0000000013a2', '51000000-0000-4000-a000-0000000013a2', 'Depo Sorumlusu');
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('53000000-0000-4000-a000-0000000013a1', '52000000-0000-4000-a000-0000000013a1', '101', 'Ayşe', 'Kaplan',
    '2024-02-01', 'indefinite'),
  ('53000000-0000-4000-a000-0000000013a2', '52000000-0000-4000-a000-0000000013a2', '102', 'Emre', 'Doğan',
    '2026-11-01', 'indefinite');
insert into public.roles (id, tenant_id, name)
select '54000000-0000-4000-a000-0000000013b1', id, 'Finans' from public.tenants where slug = 'pp-test-b';
insert into public.roles (id, tenant_id, name)
select '54000000-0000-4000-a000-0000000013a1', id, 'Finans' from public.tenants where slug = 'pp-test-a';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create temp table ids (name text primary key, id uuid);
grant all on ids to public;

-- 1-7: the owner writes a policy draft with typed parameters
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000013a0');
insert into public.policies (id, tenant_id, name)
select '55000000-0000-4000-a000-0000000013a1', id, 'Avans Yönetmeliği' from public.tenants where slug = 'pp-test-a';
insert into ids values ('draft1', public.create_policy_draft('55000000-0000-4000-a000-0000000013a1'));
select is(public.create_policy_draft('55000000-0000-4000-a000-0000000013a1'), (select id from ids where name = 'draft1'),
  'a policy has one draft at a time');
insert into public.policy_parameters (id, tenant_id, policy_version_id, code, label, type, unit, options, value)
select v.id::uuid, t.id, (select id from ids where name = 'draft1'), v.code, v.label, v.type, v.unit, v.options::jsonb,
  v.value::jsonb
from public.tenants t, (values
  ('56000000-0000-4000-a000-0000000013a1', 'P-11', 'Otomatik onay eşiği', 'number', '%', null, '25'),
  ('56000000-0000-4000-a000-0000000013a2', 'P-12', 'Müdür onay eşiği', 'number', 'TL', null, '10000'),
  ('56000000-0000-4000-a000-0000000013a3', 'P-10', 'Talep penceresi', 'range', 'ayın günü', null, '{"min": 1, "max": 20}'),
  ('56000000-0000-4000-a000-0000000013a4', 'P-01', 'Kapsamdaki sözleşme tipleri', 'multi_choice', null,
    '["indefinite", "fixed_term", "intern"]', '["indefinite", "fixed_term"]'),
  ('56000000-0000-4000-a000-0000000013a5', 'P-14', 'Eskalasyon rolü', 'role', null, null,
    '"54000000-0000-4000-a000-0000000013a1"')) v(id, code, label, type, unit, options, value)
where t.slug = 'pp-test-a';
select is((select count(*)::int from public.policy_parameters where policy_version_id = (select id from ids where name = 'draft1')),
  5, 'number, range, multi choice and role parameters are stored');
select throws_ok(
  $$update public.policy_parameters set value = '"25"' where id = '56000000-0000-4000-a000-0000000013a1'$$,
  '22023', 'Değer parametre tipine uymuyor (number)', 'a number parameter refuses text');
select throws_ok(
  $$update public.policy_parameters set value = '["consultant"]' where id = '56000000-0000-4000-a000-0000000013a4'$$,
  '22023', null, 'a choice outside the options is refused');
select throws_ok(
  $$update public.policy_parameters set value = '"54000000-0000-4000-a000-0000000013b1"'
    where id = '56000000-0000-4000-a000-0000000013a5'$$,
  '22023', null, 'a role of another firm is refused');
select throws_ok(
  $$update public.policy_parameters set value = '{"min": 20, "max": 1}' where id = '56000000-0000-4000-a000-0000000013a3'$$,
  '22023', null, 'a range must run upwards');
-- Bursa overrides P-12.
insert into public.policy_parameter_overrides (parameter_id, organization_id, tenant_id, value)
select '56000000-0000-4000-a000-0000000013a2', '50000000-0000-4000-a000-0000000013a2', id, '5000'
from public.tenants where slug = 'pp-test-a';
select throws_ok(
  $$update public.policy_parameter_overrides set value = 'true' where parameter_id = '56000000-0000-4000-a000-0000000013a2'$$,
  '22023', null, 'an override is checked against the parameter type');

-- 8-12: publishing freezes the version; a new draft copies it
select is(public.publish_policy_version((select id from ids where name = 'draft1')), 1, 'the draft is published as v1');
update public.policy_parameters set value = '99' where id = '56000000-0000-4000-a000-0000000013a1';
select is((select value from public.policy_parameters where id = '56000000-0000-4000-a000-0000000013a1'), '25'::jsonb,
  'published values cannot be changed');
insert into ids values ('draft2', public.create_policy_draft('55000000-0000-4000-a000-0000000013a1'));
select results_eq(
  $$select count(*)::int, (select count(*)::int from public.policy_parameter_overrides o
      join public.policy_parameters p on p.id = o.parameter_id where p.policy_version_id = (select id from ids where name = 'draft2'))
    from public.policy_parameters where policy_version_id = (select id from ids where name = 'draft2')$$,
  $$values (5, 1)$$, 'the new draft copies parameters and overrides');
update public.policy_parameters set value = '30'
where policy_version_id = (select id from ids where name = 'draft2') and code = 'P-11';
select is((select value from public.policy_parameters where id = '56000000-0000-4000-a000-0000000013a1'), '25'::jsonb,
  'editing the draft leaves the published version alone');
reset role;

-- 12-15: isolation
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000013b0');
select is_empty($$select 1 from public.policies union all select 1 from public.policy_parameters
  where tenant_id = (select id from public.tenants where slug = 'pp-test-a')$$, 'another firm sees nothing');
select throws_ok($$select public.create_policy_draft('55000000-0000-4000-a000-0000000013a1')$$, '42501', null,
  'another firm cannot open a draft');
select throws_ok($$select public.publish_policy_version((select id from ids where name = 'draft2'))$$, '42501', null,
  'another firm cannot publish');
select pg_temp.as_user('00000000-0000-4000-a000-0000000013a1');
select is_empty($$select 1 from public.policy_versions$$, 'a member without policies.view sees no versions');
reset role;

-- 16-19: a flow tied to the policy pins the values of the employee's organization
insert into public.flows (id, tenant_id, name, policy_id)
select '57000000-0000-4000-a000-0000000013a1', id, 'Avans', '55000000-0000-4000-a000-0000000013a1'
from public.tenants where slug = 'pp-test-a';
insert into public.flow_versions (id, tenant_id, flow_id, status, version, definition)
select '58000000-0000-4000-a000-0000000013a1', tenant_id, id, 'published', 1, $j${
  "start": "kart",
  "nodes": {
    "kart": {"type": "read", "source": "employee", "fields": {"giris": "hire_date", "org": "organization_id"}, "next": "son"},
    "son": {"type": "end", "outcome": "completed"}
  }}$j$::jsonb
from public.flows where id = '57000000-0000-4000-a000-0000000013a1';
insert into ids values
  ('ist', private.flow_start('57000000-0000-4000-a000-0000000013a1', '53000000-0000-4000-a000-0000000013a1', null, '{}')),
  ('bursa', private.flow_start('57000000-0000-4000-a000-0000000013a1', '53000000-0000-4000-a000-0000000013a2', null, '{}'));
select results_eq(
  $$select context -> 'params' -> 'P-12', context -> 'params' -> 'P-11', policy_version_id is not null
    from public.flow_runs where id in (select id from ids where name in ('ist', 'bursa')) order by context -> 'params' -> 'P-12' desc$$,
  $$values ('10000'::jsonb, '25'::jsonb, true), ('5000'::jsonb, '25'::jsonb, true)$$,
  'İstanbul gets the firm value, Bursa its override, both from the published version');
select is((select context -> 'vars' from public.flow_runs where id = (select id from ids where name = 'ist')),
  '{"giris": "2024-02-01", "org": "50000000-0000-4000-a000-0000000013a1"}'::jsonb, 'the read node copies card fields');
insert into public.policies (id, tenant_id, name)
select '55000000-0000-4000-a000-0000000013a2', id, 'İzin Yönetmeliği' from public.tenants where slug = 'pp-test-a';
update public.flows set policy_id = '55000000-0000-4000-a000-0000000013a2' where id = '57000000-0000-4000-a000-0000000013a1';
select throws_ok(
  $$select private.flow_start('57000000-0000-4000-a000-0000000013a1', '53000000-0000-4000-a000-0000000013a1', null, '{}')$$,
  '22023', 'Akışın bağlı olduğu yönetmeliğin yayında sürümü yok', 'a flow cannot start on an unpublished policy');
update public.flows set policy_id = '55000000-0000-4000-a000-0000000013a1' where id = '57000000-0000-4000-a000-0000000013a1';
select throws_ok(
  $$delete from public.policies where id = '55000000-0000-4000-a000-0000000013a1'$$,
  '23503', null, 'a policy in use by a flow cannot be deleted');

-- 20-23: publish checks of the read node and the salary rule
create function pg_temp.try_publish(p_def jsonb) returns int language plpgsql as $$
declare v uuid;
begin
  delete from public.flow_versions where flow_id = '57000000-0000-4000-a000-0000000013a1' and status = 'draft';
  insert into public.flow_versions (tenant_id, flow_id, definition)
  select tenant_id, id, p_def from public.flows where id = '57000000-0000-4000-a000-0000000013a1' returning id into v;
  perform set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000013a0", "role": "authenticated"}', true);
  return public.publish_flow_version(v);
end $$;
select throws_ok(
  $$select pg_temp.try_publish('{"start": "a", "nodes": {"a": {"type": "read", "source": "employee",
    "fields": {"tel": "mobile_phone"}, "next": "b"}, "b": {"type": "end", "outcome": "completed"}}}')$$,
  '22023', '"a" düğümünde okunamayan alan: mobile_phone', 'contact details are not readable by flows');
select throws_ok(
  $$select pg_temp.try_publish('{"start": "a", "nodes": {"a": {"type": "read", "source": "salary",
    "fields": {"net": "net"}, "next": "c"}, "c": {"type": "compute", "assign": {"maas": {"var": "secret.net"}}, "next": "b"},
    "b": {"type": "end", "outcome": "completed"}}}')$$,
  '22023', '"c" düğümünde maaş değeri olduğu gibi kullanılamaz, yalnızca hesapta kullanılır',
  'a bare salary value cannot be kept');
select throws_ok(
  $$select pg_temp.try_publish('{"start": "a", "nodes": {"a": {"type": "read", "source": "salary",
    "fields": {"net": "net"}, "next": "c"}, "c": {"type": "notify", "channel": "email", "template": "x",
    "to": "e", "data": {"maas": {"var": "secret.net"}}, "next": "b"}, "b": {"type": "end", "outcome": "completed"}}}')$$,
  '22023', null, 'a bare salary value cannot be sent');
select throws_ok(
  $$select pg_temp.try_publish('{"start": "a", "nodes": {"a": {"type": "read", "source": "discipline",
    "fields": {"n": "count"}, "next": "b"}, "b": {"type": "end", "outcome": "completed"}}}')$$,
  '22023', '"a" disiplin okumasında süre (ay) eksik', 'a discipline read needs its period');

-- 24-27: salary is used in the ratio and never stored
select is(pg_temp.try_publish($j${
  "start": "maas",
  "nodes": {
    "maas": {"type": "read", "source": "salary", "fields": {"net": "net"}, "next": "oran"},
    "oran": {"type": "compute", "assign": {"oran": {"op": "mul", "args": [
      {"op": "div", "args": [{"var": "input.amount"}, {"var": "secret.net"}]}, 100]}}, "next": "bekle"},
    "bekle": {"type": "wait", "seconds": 60, "next": "son"},
    "son": {"type": "end", "outcome": "completed"}
  }}$j$::jsonb), 2, 'a flow that uses salary in a ratio publishes');
reset role;
select throws_ok(
  $$select private.flow_start('57000000-0000-4000-a000-0000000013a1', '53000000-0000-4000-a000-0000000013a1', null,
    '{"amount": 8000}')$$,
  '22023', 'Ücret ve banka bilgileri kapalı, maaş okunamaz', 'salary is not read while the firm switch is off');
update public.tenants set payroll_data_enabled = true where slug = 'pp-test-a';
insert into private.employee_salaries (employee_id, tenant_id, valid_from, pay_type, currency, net)
select '53000000-0000-4000-a000-0000000013a1', id, '2026-01-01', 'monthly', 'TRY', private.seal(id, '43217')
from public.tenants where slug = 'pp-test-a';
insert into ids values ('salary', private.flow_start('57000000-0000-4000-a000-0000000013a1',
  '53000000-0000-4000-a000-0000000013a1', null, '{"amount": 8000}'));
select results_eq(
  $$select status, (context -> 'vars' ->> 'oran')::numeric > 18.5, context ? 'secret',
      context::text like '%43217%'
    from public.flow_runs where id = (select id from ids where name = 'salary')$$,
  $$values ('waiting', true, false, false)$$, 'the ratio is kept; the salary is gone from the waiting run');
select is_empty(
  $$select 1 from public.flow_run_steps where run_id = (select id from ids where name = 'salary') and output::text like '%43217%'$$,
  'no step records the salary');

-- 28-30: earlier runs and discipline records
select pg_temp.try_publish($j${
  "start": "gecmis",
  "nodes": {
    "gecmis": {"type": "read", "source": "runs", "since_days": 365, "fields": {"onceki": "count"}, "next": "disiplin"},
    "disiplin": {"type": "read", "source": "discipline", "since_months": {"param": "P-11"}, "fields": {"ceza": "count"}, "next": "son"},
    "son": {"type": "end", "outcome": "completed"}
  }}$j$::jsonb);
reset role;
insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on)
select id, '53000000-0000-4000-a000-0000000013a1', 'written_warning', current_date - 30
from public.tenants where slug = 'pp-test-a';
insert into ids values ('history', private.flow_start('57000000-0000-4000-a000-0000000013a1',
  '53000000-0000-4000-a000-0000000013a1', null, '{}'));
select is((select context -> 'vars' from public.flow_runs where id = (select id from ids where name = 'history')),
  '{"onceki": 2, "ceza": 1}'::jsonb, 'earlier runs of the flow and recent discipline records are counted');
select throws_ok(
  $$select private.flow_start('57000000-0000-4000-a000-0000000013a1', null, null, '{}')$$,
  '22023', 'Akışın çalışanı yok, veri okunamaz', 'a read needs the run''s employee');
select is((select count(*)::int from public.audit_log where table_name = 'policy_versions'
  and tenant_id = (select id from public.tenants where slug = 'pp-test-a')), 1, 'publishing a policy is audited');

select * from finish();
rollback;
