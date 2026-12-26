-- Accounts at card creation and temporary codes (PR 2.5c). Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000da0', 'ca-owner-a@example.invalid', null, '{"full_name":"Lale Çınar"}'),
  ('00000000-0000-4000-a000-000000000db0', 'ca-owner-b@example.invalid', null, '{"full_name":"Emre Gök"}'),
  ('00000000-0000-4000-a000-000000000dc0', 'ca-existing@example.invalid', '905321119201', '{}'),
  ('00000000-0000-4000-a000-000000000dd0', 'ca-other@example.invalid', '905321119202', '{}'),
  ('00000000-0000-4000-a000-000000000de0', 'ca-new@example.invalid', '905321119203', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000da0', 'Çınar Tekstil', 'ca-test-a',
  '+905321119211', 'cinar.example', false, '11-50', 'textile', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000db0', 'Gök Gıda', 'ca-test-b',
  '+905321119212', 'gok.example', false, '1-10', 'food', 'owner', null, '2026-12-taslak', false);

-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('ca-test-a', 'ca-test-b');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('ca-test-a', 'ca-test-b');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('ca-test-a', 'ca-test-b');
create temp table ids on commit drop as
select
  (select id from public.tenants where slug = 'ca-test-a') as tenant_a,
  (select id from public.tenants where slug = 'ca-test-b') as tenant_b,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'ca-test-a') as pos_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'ca-test-b') as pos_b;
grant select on ids to public;

create function pg_temp.card(no text, pos uuid, email text, phone text) returns jsonb language sql as $$
  select jsonb_build_object('position_id', pos, 'employee_no', no, 'first_name', 'Can', 'last_name', 'Ak',
    'hire_date', '2025-03-01', 'contract_type', 'indefinite', 'work_email', email)
$$;

-- 1-2: caller check, firm scope
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal1"}', true);
select is((select tenant_name from public.account_check('ca-test-a')), 'Çınar Tekstil', 'owner may open accounts');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000db0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select * from public.account_check('ca-test-a')$$, 'another firm''s owner may not');
reset role;

-- 3-7: account matching (e-mail and phone must point to the same account)
select results_eq($$select result from public.resolve_account('nobody@example.invalid', '+905321119299')$$,
  $$values ('new')$$, 'unknown e-mail and phone: new account');
select results_eq($$select result, user_id from public.resolve_account('CA-existing@example.invalid', '+905321119201')$$,
  $$values ('existing', '00000000-0000-4000-a000-000000000dc0'::uuid)$$, 'both match one account: link it');
select results_eq($$select result, user_id from public.resolve_account('ca-existing@example.invalid', '+905321119299')$$,
  $$values ('conflict', null::uuid)$$, 'only the e-mail matches: conflict, no account id');
select results_eq($$select result from public.resolve_account(null, '+905321119201')$$,
  $$values ('conflict')$$, 'no e-mail, phone of another account: conflict');
select results_eq($$select result from public.resolve_account('ca-existing@example.invalid', '+905321119202')$$,
  $$values ('conflict')$$, 'e-mail and phone of two accounts: conflict');

-- 8-11: card + account in one step; never into another firm
select ok(public.create_employee_account('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
  '00000000-0000-4000-a000-000000000de0', true, pg_temp.card('10', (select pos_a from ids), 'ca-new@example.invalid', null),
  '{"mobile_phone":"+905321119203"}') is not null, 'owner opens a card with a new account');
select results_eq(
  $$select e.user_id, exists (select 1 from public.tenant_members m where m.user_id = e.user_id and m.tenant_id = e.tenant_id),
      exists (select 1 from private.temp_codes c where c.employee_id = e.id and c.code_hash is null)
    from public.employees e where e.employee_no = '10'$$,
  $$values ('00000000-0000-4000-a000-000000000de0'::uuid, true, true)$$,
  'card linked, member, temp code row waiting');
select throws_ok(
  $$select public.create_employee_account('00000000-0000-4000-a000-000000000db0', (select tenant_a from ids),
    '00000000-0000-4000-a000-000000000dd0', true, pg_temp.card('11', (select pos_a from ids), null, null),
    '{"mobile_phone":"+905321119202"}')$$,
  '42501', null, 'another firm''s owner cannot open a card here');
select throws_ok(
  $$select public.create_employee_account('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
    '00000000-0000-4000-a000-000000000dd0', true, pg_temp.card('12', (select pos_b from ids), null, null),
    '{"mobile_phone":"+905321119202"}')$$,
  '42501', null, 'a position of another firm cannot carry the card there');

-- 12-14: existing account linked without a code
select ok(public.create_employee_account('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
  '00000000-0000-4000-a000-000000000dc0', false, pg_temp.card('13', (select pos_a from ids), 'ca-existing@example.invalid', null),
  '{"mobile_phone":"+905321119201"}') is not null, 'existing account joins with its card');
select ok(not exists (select 1 from private.temp_codes where user_id = '00000000-0000-4000-a000-000000000dc0'),
  'no temporary code for an existing account');
select throws_ok(
  $$select public.create_employee_account('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
    '00000000-0000-4000-a000-000000000dc0', false, pg_temp.card('14', (select pos_a from ids), null, null),
    '{"mobile_phone":"+905321119204"}')$$,
  '23505', null, 'one card per account in a firm');

-- 15-19: codes: issue, wrong ten times, correct, ticket, finish
select is((select email from public.issue_temp_code('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
  (select id from public.employees where employee_no = '10'), 'h1')), 'ca-new@example.invalid',
  'issuing a code returns where to send it');
select is_empty($$select * from public.issue_temp_code('00000000-0000-4000-a000-000000000db0', (select tenant_a from ids),
  (select id from public.employees where employee_no = '10'), 'hx')$$, 'another firm cannot issue a code');
select is((select array_agg(public.verify_temp_code('ca-new@example.invalid', null, 'wrong', 't')) from generate_series(1, 10)),
  array['invalid','invalid','invalid','invalid','invalid','invalid','invalid','invalid','invalid','revoked'],
  'ten wrong codes revoke the code');
select is(public.verify_temp_code('ca-new@example.invalid', null, 'h1', 't'), 'invalid', 'a revoked code no longer works');
select public.issue_temp_code('00000000-0000-4000-a000-000000000da0', (select tenant_a from ids),
  (select id from public.employees where employee_no = '10'), 'h2');
create temp table verified on commit drop as
  select public.verify_temp_code(null, '+905321119203', 'h2', 'ticket-1') as v;
select is((select v from verified) || ':' || public.temp_code_ticket_user('ticket-1')::text,
  'ok:00000000-0000-4000-a000-000000000de0', 'the new code works by phone and opens a ticket');

-- 20-22: card view, other firm, finish
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal1"}', true);
select results_eq($$select has_account, password_set from public.employee_account(
    (select id from public.employees where employee_no = '10'))$$,
  $$values (true, false)$$, 'the card shows an account waiting for its password');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000db0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select * from public.employee_account((select id from public.employees where employee_no = '10'))$$,
  'another firm sees nothing');
reset role;
select public.finish_temp_code('00000000-0000-4000-a000-000000000de0');
select ok(public.temp_code_ticket_user('ticket-1') is null
  and public.verify_temp_code('ca-new@example.invalid', null, 'h2', 't') = 'invalid',
  'after the password is set the code and ticket are gone');

-- 23-24: the firm never loses its last panel user (doc §6): the owner holds panel.access without
-- any role, and the owner's card cannot be set to left.
delete from public.role_assignments where user_id = '00000000-0000-4000-a000-000000000da0';
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal1"}', true);
select ok(private.has_permission((select tenant_a from ids), 'panel.access'),
  'the owner keeps panel.access with no role assignment');
select throws_ok(
  $$update public.employees set status = 'left', leave_date = current_date, leave_reason = '03'
    where user_id = '00000000-0000-4000-a000-000000000da0'$$,
  'P0001', null, 'the owner''s card cannot be set to left');

-- 25-27: who waits for the notice (personnel list): two in firm A, one of them without e-mail,
-- one in firm B.
select public.create_employee_account('00000000-0000-4000-a000-000000000db0', (select tenant_b from ids),
  '00000000-0000-4000-a000-000000000dd0', true, pg_temp.card('20', (select pos_b from ids), null, null),
  '{"mobile_phone":"+905321119202"}');
insert into private.temp_codes (user_id, tenant_id, employee_id, notify_error)
select e.user_id, e.tenant_id, e.id, case when e.employee_no = '13' then 'no_email' end
from public.employees e where e.tenant_id = (select tenant_a from ids) and e.employee_no in ('10', '13')
on conflict (user_id) do update set notified_at = null, kind = 'first', notify_error = excluded.notify_error;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000da0","role":"authenticated","aal":"aal1"}', true);
select results_eq(
  $$select unnest(public.unnotified_account_ids((select tenant_a from ids))) order by 1$$,
  $$select id from public.employees where tenant_id = (select tenant_a from ids) and employee_no in ('10', '13') order by 1$$,
  'everyone waiting is listed, those without e-mail too');
select is(public.unnotified_account_ids((select tenant_b from ids)), '{}'::uuid[],
  'another firm''s waiting accounts are not listed');
select ok(not has_function_privilege('anon', 'public.unnotified_account_ids(uuid)', 'execute'),
  'anon cannot ask');

select * from finish();
rollback;
