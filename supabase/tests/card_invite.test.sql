-- Panel access from the card: invite checks, new-address join, invitation of an existing account,
-- acceptance by token, every member has a card. Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000ca0', 'ci-owner-a@example.invalid', '{"full_name":"Ece Yalın"}'),
  ('00000000-0000-4000-a000-000000000cb0', 'ci-owner-b@example.invalid', '{"full_name":"Onur Taş"}'),
  ('00000000-0000-4000-a000-000000000cc0', 'ci-new@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000000cd0', 'ci-existing@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000000ce0', 'ci-late@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000000cf0', 'ci-nocard@example.invalid', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000ca0', 'Yalın Lojistik', 'ci-test-a',
  '+905321119101', 'yalin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000cb0', 'Taş Yapı', 'ci-test-b',
  '+905321119102', 'tas.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);

-- Cards without accounts in A: 10 Deniz, 11 Mert, 12 Seda (left); B: 20 Kaan.
select public.create_employee(
  jsonb_build_object('position_id', e.position_id, 'employee_no', n.no, 'first_name', n.first, 'last_name', n.last,
    'hire_date', '2025-02-01', 'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', n.phone))
from public.employees e join public.tenants t on t.id = e.tenant_id and t.slug = 'ci-test-a',
  (values ('10', 'Deniz', 'Aksoy', '+905321119103'), ('11', 'Mert', 'Uslu', '+905321119104'),
    ('12', 'Seda', 'Kılıç', '+905321119105')) as n (no, first, last, phone);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where employee_no = '12';
select public.create_employee(
  jsonb_build_object('position_id', e.position_id, 'employee_no', '20', 'first_name', 'Kaan', 'last_name', 'Er',
    'hire_date', '2025-02-01', 'contract_type', 'indefinite'),
  '{"mobile_phone":"+905321119106"}'::jsonb)
from public.employees e join public.tenants t on t.id = e.tenant_id and t.slug = 'ci-test-b';
insert into public.roles (tenant_id, name) select id, 'Saha' from public.tenants where slug = 'ci-test-a';

create temp table ids on commit drop as
select
  (select id from public.tenants where slug = 'ci-test-a') as tenant_a,
  (select id from public.employees where employee_no = '10') as deniz,
  (select id from public.employees where employee_no = '11') as mert,
  (select id from public.employees where employee_no = '12') as seda,
  (select id from public.employees where employee_no = '20') as kaan,
  (select r.id from public.roles r join public.tenants t on t.id = r.tenant_id
    where t.slug = 'ci-test-a' and r.name = 'İK') as hr_role,
  (select r.id from public.roles r join public.tenants t on t.id = r.tenant_id
    where t.slug = 'ci-test-a' and r.name = 'Saha') as field_role;
grant select on ids to public;

-- 1-4: invite_check, as owner A
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ca0","role":"authenticated","aal":"aal1"}', true);
select results_eq(
  $$select tenant_name, full_name, card_user_id from public.invite_check('ci-test-a',
    (select deniz from ids), array[(select hr_role from ids)])$$,
  $$values ('Yalın Lojistik', 'Deniz Aksoy', null::uuid)$$,
  'invite_check returns the tenant and the card name'
);
select is_empty(
  $$select * from public.invite_check('ci-test-a', (select deniz from ids), array[(select field_role from ids)])$$,
  'a role without panel.access does not open the panel'
);
select is_empty(
  $$select * from public.invite_check('ci-test-a', (select kaan from ids), array[(select hr_role from ids)])$$,
  'a card of another tenant cannot be invited'
);
select is_empty(
  $$select * from public.invite_check('ci-test-a', (select seda from ids), array[(select hr_role from ids)])$$,
  'a card marked as left cannot be invited'
);
reset role;

-- 5-8: new address joins at once with card link and roles
select is(public.add_invited_member((select tenant_a from ids), '00000000-0000-4000-a000-000000000cc0',
  (select deniz from ids), array[(select hr_role from ids)], '00000000-0000-4000-a000-000000000ca0'),
  'added', 'a new address joins');
select results_eq(
  $$select e.user_id, exists (select 1 from public.role_assignments ra
      where ra.user_id = e.user_id and ra.role_id = (select hr_role from ids))
    from public.employees e where e.id = (select deniz from ids)$$,
  $$values ('00000000-0000-4000-a000-000000000cc0'::uuid, true)$$,
  'the card is linked and the role granted'
);
select is(public.add_invited_member((select tenant_a from ids), '00000000-0000-4000-a000-000000000cc0',
  (select deniz from ids), array[(select hr_role from ids)], null), 'already_member', 'joining twice is refused');
select lives_ok('set constraints public.tenant_members_need_card immediate',
  'every member so far has a card');
set constraints public.tenant_members_need_card deferred;

-- 9-11: an existing account is invited, not added
select is(public.create_member_invitation((select tenant_a from ids), '00000000-0000-4000-a000-000000000cd0',
  (select mert from ids), array[(select hr_role from ids)], '00000000-0000-4000-a000-000000000ca0',
  'ci-existing@example.invalid', 'hash-mert'), 'invited', 'an existing account gets an invitation');
select is(public.create_member_invitation((select tenant_a from ids), '00000000-0000-4000-a000-000000000cd0',
  (select deniz from ids), array[(select hr_role from ids)], null, 'ci-existing@example.invalid', 'hash-x'),
  'card_taken', 'a card linked to another account cannot be offered');
select ok(not exists (select 1 from public.tenant_members where user_id = '00000000-0000-4000-a000-000000000cd0')
  and (select user_id from public.employees where id = (select mert from ids)) is null,
  'nothing is linked before acceptance');

-- 12-14: acceptance by token, single use, expiry
select is_empty($$select * from public.accept_member_invitation('hash-wrong')$$, 'an unknown token does nothing');
select results_eq($$select slug, result from public.accept_member_invitation('hash-mert')$$,
  $$values ('ci-test-a', 'added')$$, 'accepting links the card and adds the member');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
select position_id, '13', 'Ali', 'Sarı', '2025-02-01', 'indefinite' from public.employees where employee_no = '11';
select public.create_member_invitation((select tenant_a from ids), '00000000-0000-4000-a000-000000000ce0',
  (select id from public.employees where employee_no = '13'), array[(select hr_role from ids)], null,
  'ci-late@example.invalid', 'hash-late');
update public.member_invitations set expires_at = now() - interval '1 minute' where token_hash = 'hash-late';
select ok(not exists (select * from public.accept_member_invitation('hash-late'))
  and not exists (select 1 from public.tenant_members where user_id = '00000000-0000-4000-a000-000000000ce0'),
  'an expired token does nothing');

-- 15: a member without a card cannot be committed
insert into public.tenant_members (tenant_id, user_id)
select tenant_a, '00000000-0000-4000-a000-000000000cf0' from ids;
select throws_ok('set constraints public.tenant_members_need_card immediate', 'P0001', null,
  'a member without a card is refused');
delete from public.tenant_members where user_id = '00000000-0000-4000-a000-000000000cf0';

-- 16: invitations of A stay hidden from owner B, the token hash from everyone
select public.create_member_invitation((select tenant_a from ids), '00000000-0000-4000-a000-000000000ce0',
  (select id from public.employees where employee_no = '13'), array[(select hr_role from ids)], null,
  'ci-late@example.invalid', 'hash-late-2');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000cb0","role":"authenticated","aal":"aal1"}', true);
select ok((select count(*) from public.member_invitations) = 0
  and not has_column_privilege('authenticated', 'public.member_invitations', 'token_hash', 'SELECT'),
  'other tenants see no invitations; nobody reads the token hash');
reset role;

select * from finish();
rollback;
