-- The person's own card without any role (PR 2.4b). Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-000000000fa1', 'oc-owner@example.invalid', null),
  ('00000000-0000-4000-a000-000000000fb1', 'oc-staff@example.invalid', '905321119601'),
  ('00000000-0000-4000-a000-000000000fc1', 'oc-peer@example.invalid', '905321119602');
select create_tenant_signup('00000000-0000-4000-a000-000000000fa1', 'Toros Gıda', 'oc-test-a',
  '+905321119611', 'toros.example', false, '11-50', 'food', 'hr', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('oc-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('oc-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('oc-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'oc-test-a') as tenant_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'oc-test-a') as pos_a;
grant select on ids to public;

create function pg_temp.card(no text, uid uuid, phone text) returns uuid language sql as $$
  select public.create_employee_account('00000000-0000-4000-a000-000000000fa1', (select tenant_a from ids),
    uid, true, jsonb_build_object('position_id', (select pos_a from ids), 'employee_no', no,
      'first_name', 'Deniz', 'last_name', 'Kara', 'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
    jsonb_build_object('mobile_phone', phone))
$$;
select pg_temp.card('O-1', '00000000-0000-4000-a000-000000000fb1', '+905321119601');
select pg_temp.card('O-2', '00000000-0000-4000-a000-000000000fc1', '+905321119602');
create temp table cards on commit drop as
select (select id from public.employees where employee_no = 'O-1') as own,
  (select id from public.employees where employee_no = 'O-2') as peer;
grant select on cards to public;
insert into public.employee_languages (employee_id, language, level) values ((select peer from cards), 'en', 'B2');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000fb1","role":"authenticated","aal":"aal1"}', true);

-- 1-4: reads own card only
select results_eq($$select employee_no from public.employees$$, $$values ('O-1')$$,
  'a person without a role reads only their own card');
select results_eq($$select mobile_phone from public.employee_personal$$, $$values ('+905321119601')$$,
  'and their own personal fields');
select is_empty($$select * from public.employee_languages$$, 'not a colleague''s languages');
select is_empty($$select id from public.employee_discipline$$, 'not discipline records');

-- 5-8: edits own languages and certificates, never a colleague's
insert into public.employee_languages (employee_id, language, level) values ((select own from cards), 'de', 'A2');
update public.employee_languages set level = 'B1' where language = 'de';
select results_eq($$select language, level from public.employee_languages$$, $$values ('de', 'B1')$$,
  'adds and changes own languages');
insert into public.employee_certificates (employee_id, name) values ((select own from cards), 'Forklift Operatörlüğü');
select is((select count(*)::int from public.employee_certificates), 1, 'adds own certificate');
select throws_ok($$insert into public.employee_languages (employee_id, language, level)
    values ((select peer from cards), 'fr', 'A1')$$, '42501', null, 'cannot add to a colleague''s card');
update public.employee_personal set mobile_phone = '+905321119699';
select results_eq($$select mobile_phone from public.employee_personal$$, $$values ('+905321119601')$$,
  'cannot change own phone directly');

-- 9-11: emergency contact through the RPC only
select lives_ok($$select public.set_my_emergency_contact((select own from cards), 'Ayşe Kara', 'spouse',
    '+905359876501')$$, 'sets own emergency contact');
select results_eq($$select emergency_name, emergency_relation from public.employee_personal$$,
  $$values ('Ayşe Kara', 'spouse')$$, 'the contact is stored');
select throws_ok($$select public.set_my_emergency_contact((select peer from cards), 'X', 'friend',
    '+905359876502')$$, '42501', null, 'not on a colleague''s card');

-- 12-14: a locked tenant closes the own card too
reset role;
update public.tenants set status = 'locked' where id = (select tenant_a from ids);
set local role authenticated;
select is_empty($$select * from public.employees$$, 'locked tenant: own card is not readable');
select is_empty($$select * from public.employee_personal$$, 'locked tenant: nor own personal fields');
select throws_ok($$select public.set_my_emergency_contact((select own from cards), 'Ayşe Kara', 'spouse',
    '+905359876501')$$, '42501', null, 'locked tenant: no emergency contact change');
reset role;
update public.tenants set status = 'trial' where id = (select tenant_a from ids);

-- 15: a card that has left is not own any more
reset role;
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '04'
  where id = (select own from cards);
set local role authenticated;
select is_empty($$select * from public.employees$$, 'a card that has left is not readable');
reset role;

select * from finish();
rollback;
