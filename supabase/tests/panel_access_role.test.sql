-- Panel access is only a role (PR 2.5d): the 2.5b invite objects are gone, roles are assigned on
-- the card, and the personnel list knows who may enter the panel. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email, phone, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000ea0', 'pa-owner-a@example.invalid', null, '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000000eb0', 'pa-owner-b@example.invalid', null, '{"full_name":"Murat Koç"}'),
  ('00000000-0000-4000-a000-000000000ec0', 'pa-hr@example.invalid', '905321119301', '{}'),
  ('00000000-0000-4000-a000-000000000ed0', 'pa-staff@example.invalid', '905321119302', '{}');

select create_tenant_signup('00000000-0000-4000-a000-000000000ea0', 'Aydın Lojistik', 'pa-test-a',
  '+905321119311', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-000000000eb0', 'Koç Yapı', 'pa-test-b',
  '+905321119312', 'koc.example', false, '1-10', 'construction', 'owner', null, '2026-12-taslak', false);

-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('pa-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('pa-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('pa-test-a');
select private.seed_tenant_roles(id) from public.tenants where slug = 'pa-test-a';
create temp table ids on commit drop as
select
  (select id from public.tenants where slug = 'pa-test-a') as tenant_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'pa-test-a') as pos_a,
  (select r.id from public.roles r join public.tenants t on t.id = r.tenant_id
    where t.slug = 'pa-test-a' and r.name = 'İK') as hr_role;
grant select on ids to public;

-- A role without panel.access (mobile only).
insert into public.roles (id, tenant_id, name)
select '00000000-0000-4000-a000-000000000ef0', tenant_a, 'Saha' from ids;
insert into public.role_permissions (tenant_id, role_id, permission_key)
select tenant_a, '00000000-0000-4000-a000-000000000ef0', 'employees.view' from ids;

-- Two cards opened the 2.5c way.
create temp table cards on commit drop as
select
  public.create_employee_account('00000000-0000-4000-a000-000000000ea0', tenant_a,
    '00000000-0000-4000-a000-000000000ec0', true,
    jsonb_build_object('position_id', pos_a, 'employee_no', '20', 'first_name', 'Deniz', 'last_name', 'Ay',
      'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
    '{"mobile_phone":"+905321119301"}') as hr_card,
  public.create_employee_account('00000000-0000-4000-a000-000000000ea0', tenant_a,
    '00000000-0000-4000-a000-000000000ed0', true,
    jsonb_build_object('position_id', pos_a, 'employee_no', '21', 'first_name', 'Ece', 'last_name', 'Su',
      'hire_date', '2025-03-01', 'contract_type', 'indefinite'),
    '{"mobile_phone":"+905321119302"}') as staff_card
from ids;
grant select on cards to public;

-- 1-3: the 2.5b invite and acceptance are gone
select hasnt_table('public', 'member_invitations', 'member_invitations is dropped');
select hasnt_function('public', 'accept_member_invitation', 'acceptance function is dropped');
select ok(not exists (select 1 from cron.job where jobname = 'expired-member-invitations'),
  'invitation cleanup job is unscheduled');

-- 4-6: roles are assigned on the card (members.edit + grant rule, as the owner)
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
select set_eq($$select * from public.panel_employee_ids((select tenant_a from ids))$$,
  $$select e.id from public.employees e where e.user_id = '00000000-0000-4000-a000-000000000ea0'$$,
  'a new card has no panel access; only the owner is listed');
select lives_ok(
  $$insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
    select tenant_a, '00000000-0000-4000-a000-000000000ec0'::uuid, hr_role, auth.uid() from ids
    union all
    select tenant_a, '00000000-0000-4000-a000-000000000ed0'::uuid, '00000000-0000-4000-a000-000000000ef0'::uuid, auth.uid() from ids$$,
  'the owner assigns roles to card accounts');
select set_eq($$select * from public.panel_employee_ids((select tenant_a from ids))$$,
  $$select e.id from public.employees e where e.user_id = '00000000-0000-4000-a000-000000000ea0'
    union all select hr_card from cards$$,
  'a role with panel.access lists the card; a mobile-only role does not');

-- 7: another firm sees nothing
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000eb0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select * from public.panel_employee_ids((select tenant_a from ids))$$,
  'another firm cannot list who enters this panel');

-- 8: the HR card enters the panel by its role
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ec0","role":"authenticated","aal":"aal1"}', true);
select is((select tenant_name from public.panel_access('pa-test-a')), 'Aydın Lojistik',
  'panel_access follows the role');
reset role;

-- 9: leaving ends panel access
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03'
where id = (select hr_card from cards);
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000000ea0","role":"authenticated","aal":"aal1"}', true);
select ok((select hr_card from cards) not in (select * from public.panel_employee_ids((select tenant_a from ids))),
  'a card set to left is no longer listed');

select * from finish();
rollback;
