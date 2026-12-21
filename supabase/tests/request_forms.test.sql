-- Request forms and starting a request (F2.5a; doc §8.5, §9). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000021a0', 'rf-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000021a1', 'rf-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000021a2', 'rf-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000021a3', 'rf-staff@example.invalid');
select create_tenant_with_owner('Form Gıda', 'rf-test-a', '00000000-0000-4000-a000-0000000021a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rf-test-a' and u.email in ('rf-gm@example.invalid', 'rf-mgr@example.invalid', 'rf-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('rf-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('rf-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('rf-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000021a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('rf-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000021a2', (select id from public.departments where tenant_id = pg_temp.tid('rf-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000021a1'),
  ('50000000-0000-4000-a000-0000000021a3', (select id from public.departments where tenant_id = pg_temp.tid('rf-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000021a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000021a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000021a1'),
  ('50000000-0000-4000-a000-0000000021a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000021a2'),
  ('50000000-0000-4000-a000-0000000021a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000021a3');


create function pg_temp.mkflow(n int, p_form jsonb) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000210' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('rf-test-a'), 'Talep ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('rf-test-a'), v_flow, jsonb_build_object('start', 'onay', 'form', p_form, 'nodes', jsonb_build_object(
    'onay', jsonb_build_object('type', 'approval', 'approvers', jsonb_build_array(jsonb_build_object('kind', 'manager')),
      'approved', 'ok', 'rejected', 'ret'),
    'ok', '{"type": "end", "outcome": "approved"}'::jsonb, 'ret', '{"type": "end", "outcome": "rejected"}'::jsonb)),
    'published', 1, now());
end $f$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

select pg_temp.mkflow(1, $j${"fields": [
  {"key": "tutar", "label": "Tutar", "type": "money", "required": true, "min": 100, "max": 5000},
  {"key": "tur", "label": "Tür", "type": "list", "options": ["Genel", "Seyahat"], "required": true},
  {"key": "sehir", "label": "Şehir", "type": "text", "required": true,
   "show_if": {"op": "eq", "args": [{"var": "input.tur"}, "Seyahat"]}},
  {"key": "tarih", "label": "Tarihler", "type": "date_range"},
  {"key": "ad", "label": "Ad", "type": "text", "prefill": "first_name"}]}$j$);
select pg_temp.mkflow(2, '{"fields": [{"key": "not", "label": "Not", "type": "text"}], "duplicate_minutes": 0, "limit_per_hour": 2}');
select pg_temp.mkflow(3, '{"fields": [{"key": "not", "label": "Not", "type": "text"}], "reject_cooldown": {"count": 1, "hours": 24}}');

-- 1-3: publish-time form checks
select throws_ok($$select private.flow_form_check('{"fields": [{"key": "A b", "label": "x", "type": "text"}]}')$$, '22023', null, 'bad field code');
select throws_ok($$select private.flow_form_check('{"fields": [{"key": "a", "label": "x", "type": "text"}, {"key": "a", "label": "y", "type": "text"}]}')$$,
  '22023', null, 'duplicate field code');
select throws_ok($$select private.flow_form_check('{"fields": [{"key": "a", "label": "x", "type": "text", "prefill": "iban"}]}')$$,
  '22023', null, 'prefill from a protected field is refused');

-- 4-5: the caller sees requestable flows with prefilled defaults
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000021a3');
select is((select count(*) from public.request_flows(pg_temp.tid('rf-test-a'))), 3::bigint, 'the requester sees the three requestable flows');
select is((select defaults from public.request_flows(pg_temp.tid('rf-test-a')) where name = 'Talep 1'), '{"ad": "Burak"}'::jsonb, 'prefilled from the card');

-- 6-10: validation
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101', '{"tur": "Genel"}')$$,
  '22023', 'Tutar: zorunlu alan', 'required field');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101', '{"tutar": 50, "tur": "Genel"}')$$,
  '22023', 'Tutar: en az 100 olabilir', 'min bound');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101', '{"tutar": 200, "tur": "Diğer"}')$$,
  '22023', 'Tür: listede olmayan bir seçenek', 'option not in list');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101', '{"tutar": 200, "tur": "Seyahat"}')$$,
  '22023', 'Şehir: zorunlu alan', 'a conditional field becomes required when shown');
select lives_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101',
  '{"tutar": 200, "tur": "Genel", "sehir": "gizli", "extra": 1, "tarih": {"from": "2027-01-10", "to": "2027-01-12"}}')$$,
  'a valid request starts');
reset role;

-- 11-12: only known, visible fields are stored; the run belongs to the requester
select is((select context -> 'input' from public.flow_runs where subject_employee_id = pg_temp.emp('ST')),
  '{"tur": "Genel", "tutar": 200, "tarih": {"to": "2027-01-12", "from": "2027-01-10"}}'::jsonb, 'hidden and unknown fields are dropped');
select is((select started_by from public.flow_runs where subject_employee_id = pg_temp.emp('ST')), '00000000-0000-4000-a000-0000000021a3'::uuid, 'started by the caller');

-- 13: duplicate guard
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000021a3');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002101', '{"tutar": 200, "tur": "Genel"}')$$,
  '23505', null, 'the same request again within minutes is refused');

-- 14-15: hourly limit (2) across flows
select lives_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002102', '{}')$$, 'second request in the hour');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002102', '{}')$$,
  '53400', null, 'a flow''s hourly limit stops the next request');
reset role;

-- 16: reject cooldown
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, started_by, status, outcome, context)
select pg_temp.tid('rf-test-a'), v.id, pg_temp.emp('ST'), '00000000-0000-4000-a000-0000000021a3', 'completed', 'rejected', '{}'
from public.flow_versions v where v.flow_id = '30000000-0000-4000-a000-000000002103';
update public.flow_runs set started_at = now() - interval '30 minutes' where outcome = 'rejected';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000021a3');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002103', '{}')$$,
  '53400', null, 'a rejection blocks the flow during the cooldown');

-- 17: a person without a card in the firm cannot start
select pg_temp.as_user('00000000-0000-4000-a000-0000000021a0');
select throws_ok($$select public.start_request(pg_temp.tid('rf-test-a'), '30000000-0000-4000-a000-000000002103', '{}')$$,
  '42501', null, 'a user without a personnel card is refused');
reset role;

select * from finish();
rollback;
