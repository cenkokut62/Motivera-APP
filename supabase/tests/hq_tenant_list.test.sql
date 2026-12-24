-- HQ firm list: only with hq.tenants.view, each number from the right rows, and downloads on record. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000071a0', 'tl-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000071c0', 'tl-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000071c1', 'tl-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000071c2', 'tl-hq-both@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'tl-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000071c1', 'Liste firma'), ('20000000-0000-4000-a000-0000000071c2', 'Liste firma ve destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000071c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000071c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000071c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000071c1', '20000000-0000-4000-a000-0000000071c1'),
  ('00000000-0000-4000-a000-0000000071c2', '20000000-0000-4000-a000-0000000071c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000071' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
select create_tenant_with_owner('Liste Bir', 'tl-test-a', '00000000-0000-4000-a000-0000000071a0');
select create_tenant_with_owner('Liste İki', 'tl-test-b', '00000000-0000-4000-a000-0000000071a0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
select private.seed_tenant_roles(pg_temp.tid('tl-test-a'));
insert into public.plans (id, name, monthly_price, yearly_price, min_seats)
  values ('30000000-0000-4000-a000-000000007101', 'Liste deneme', 10000, 96000, 1);
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, plan_id, billing_interval, seats, status, polar_modified_at) values
  (pg_temp.tid('tl-test-a'), 'tl-sub-a', '30000000-0000-4000-a000-000000007101', 'year', 10, 'past_due', now()),
  (pg_temp.tid('tl-test-b'), 'tl-sub-b', '30000000-0000-4000-a000-000000007101', 'month', 5, 'canceled', now());
insert into public.organizations (id, tenant_id, name)
  values ('71000000-0000-4000-a000-000000000001', pg_temp.tid('tl-test-a'), 'Liste Org');
insert into public.departments (id, tenant_id, organization_id, name)
  values ('71000000-0000-4000-a000-000000000002', pg_temp.tid('tl-test-a'), '71000000-0000-4000-a000-000000000001', 'Depo');
insert into public.positions (id, tenant_id, organization_id, department_id, name)
  values ('71000000-0000-4000-a000-000000000003', pg_temp.tid('tl-test-a'), '71000000-0000-4000-a000-000000000001',
    '71000000-0000-4000-a000-000000000002', 'Depo sorumlusu');
insert into public.employees (tenant_id, organization_id, position_id, employee_no, first_name, last_name, hire_date, contract_type, status, leave_date, leave_reason)
select pg_temp.tid('tl-test-a'), '71000000-0000-4000-a000-000000000001', '71000000-0000-4000-a000-000000000003',
  'TL-' || n, 'Liste', 'Kişi', '2026-01-05', 'indefinite', case when n = 3 then 'left' else 'active' end,
  case when n = 3 then date '2026-06-01' end, case when n = 3 then '03' end from generate_series(1, 3) n;
insert into private.support_tickets (id, tenant_id, subject, category, priority) values
  ('71000000-0000-4000-a000-000000000011', pg_temp.tid('tl-test-a'), 'Açık kayıt', 'question', 'normal');
insert into private.support_tickets (id, tenant_id, subject, category, priority, status, waiting_since) values
  ('71000000-0000-4000-a000-000000000012', pg_temp.tid('tl-test-a'), 'Çözüldü', 'question', 'normal', 'resolved', null);

-- Activity: only the row of the firm's own member counts; HQ's and the system's newer ones do not.
delete from public.audit_log where tenant_id in (pg_temp.tid('tl-test-a'), pg_temp.tid('tl-test-b'));
insert into public.audit_log (tenant_id, actor_user_id, action, table_name, created_at) values
  (pg_temp.tid('tl-test-a'), '00000000-0000-4000-a000-0000000071a0', 'update', 'tenants', '2026-12-01 10:00+03'),
  (pg_temp.tid('tl-test-a'), '00000000-0000-4000-a000-0000000071c1', 'update', 'tenants', '2026-12-05 10:00+03'),
  (pg_temp.tid('tl-test-a'), null, 'update', 'tenants', '2026-12-06 10:00+03');

create function pg_temp.f(p_slug text, p_key text) returns text language sql as $$
  select x ->> p_key from jsonb_array_elements(public.hq_tenants()) x where x ->> 'slug' = p_slug
$$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select public.hq_tenants()', '42501', null, 'a firm owner may not read the list');
select throws_ok('select public.hq_log_tenant_list_export(3)', '42501', null, 'nor write a download');
select pg_temp.as_user('c1', 'aal1');
select throws_ok('select public.hq_tenants()', '42501', null, 'HQ without the second factor may not either');
select pg_temp.as_user('c0');
select throws_ok('select public.hq_tenants()', '42501', null, 'nor HQ without the permission');

select pg_temp.as_user('c1');
select is(jsonb_array_length(public.hq_tenants())::bigint, (select count(*) from public.tenants), 'every firm is listed once');
select is(jsonb_array_length(public.hq_tenants(pg_temp.tid('tl-test-a'))), 1, 'one firm can be asked for');
select is(public.hq_tenants(gen_random_uuid()), '[]'::jsonb, 'an unknown firm gives an empty list');
select is(pg_temp.f('tl-test-a', 'employees'), '2', 'people who left are not counted');
select is(pg_temp.f('tl-test-a', 'members'), '1', 'panel members are counted');
select is(pg_temp.f('tl-test-a', 'owner_email'), 'tl-owner@example.invalid', 'the owner is known');
select is(pg_temp.f('tl-test-a', 'plan'), 'Liste deneme', 'the package is named');
select is(pg_temp.f('tl-test-a', 'monthly'), '80000', 'a yearly price counts as a twelfth: 10 x 80 TL');
select is(pg_temp.f('tl-test-b', 'monthly'), null, 'an ended subscription brings nothing');
select is(pg_temp.f('tl-test-a', 'last_activity_at')::timestamptz, '2026-12-01 10:00+03'::timestamptz,
  'only the firm''s own people count as activity');
select is(pg_temp.f('tl-test-b', 'last_activity_at'), null, 'a firm nobody used has no activity');
select is(pg_temp.f('tl-test-a', 'open_tickets'), null, 'tickets stay out without a support permission');
select throws_ok('select public.hq_log_tenant_list_export(0)', '22023', null, 'an empty download is not logged');
select lives_ok('select public.hq_log_tenant_list_export(7)', 'a download is logged');

select pg_temp.as_user('c2');
select is(pg_temp.f('tl-test-a', 'open_tickets'), '1', 'support staff see the open tickets, not the solved ones');
reset role;
select is((select detail ->> 'files' from public.audit_log where table_name = 'tenant_list' and tenant_id is null
  and actor_user_id = '00000000-0000-4000-a000-0000000071c1'), '7', 'with the person and the number of firms');

select * from finish();
rollback;
