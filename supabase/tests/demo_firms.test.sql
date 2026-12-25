-- Sample data goes only into an empty firm, by HQ; templates only from demo firms.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'dm-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'dm-hq@example.invalid');
select create_tenant_with_owner('Demo Deneme', 'dm-test-a', '00000000-0000-4000-a000-0000000048a0');
select create_tenant_with_owner('Demo İki', 'dm-test-b', '00000000-0000-4000-a000-0000000048a0');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000048b0');
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000048c1', 'Demo deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000048c1', 'hq.tenants.manage'),
  ('20000000-0000-4000-a000-0000000048c1', 'hq.templates.manage');
insert into public.hq_role_assignments (user_id, role_id)
values ('00000000-0000-4000-a000-0000000048b0', '20000000-0000-4000-a000-0000000048c1');
select set_config('motivera.tenant', (select id::text from public.tenants where slug = 'dm-test-a'), true);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000048a0", "role": "authenticated"}', true);
select throws_ok($$select public.hq_load_demo_data(current_setting('motivera.tenant')::uuid)$$, '42501', null, 'a firm cannot');
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-4000-a000-0000000048b0", "role": "authenticated", "aal": "aal2"}', true);
select lives_ok($$select public.hq_load_demo_data(current_setting('motivera.tenant')::uuid)$$, 'HQ fills an empty firm');
select throws_ok($$select public.hq_load_demo_data(current_setting('motivera.tenant')::uuid)$$, '22023', null, 'only once');
select is((select count(*)::int from public.hq_demo_flows()), 0, 'no flow yet');
select throws_ok($$select public.hq_template_from_flow(gen_random_uuid(), 'x_new', 'Ad', 'Özet')$$, '22023', null,
  'an unknown flow is refused');
reset role;
-- The deferred "a card needs its personal row" rule would only run at commit.
set constraints public.employees_require_personal immediate;
select is((select count(*)::int from public.employees where tenant_id = current_setting('motivera.tenant')::uuid), 10, 'ten people');
select ok((select is_demo from public.tenants where id = current_setting('motivera.tenant')::uuid), 'marked as demo');

select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-4000-a000-0000000048b0", "role": "authenticated", "aal": "aal2"}', true);
select set_config('motivera.other', (select id::text from public.tenants where slug = 'dm-test-b'), true);
select lives_ok($$select public.hq_load_demo_data(current_setting('motivera.other')::uuid)$$, 'a second demo firm');

-- Published flows written straight into the demo firm.
insert into public.flows (id, tenant_id, name) values
  ('30000000-0000-4000-a000-0000000048f1', current_setting('motivera.tenant')::uuid, 'Temiz akış'),
  ('30000000-0000-4000-a000-0000000048f2', current_setting('motivera.tenant')::uuid, 'Adresli akış');
insert into public.flow_versions (tenant_id, flow_id, status, version, definition)
select current_setting('motivera.tenant')::uuid, '30000000-0000-4000-a000-0000000048f1', 'published', 1, definition
from public.flow_templates where key = 'salary_advance';
insert into public.flow_versions (tenant_id, flow_id, status, version, definition)
select current_setting('motivera.tenant')::uuid, '30000000-0000-4000-a000-0000000048f2', 'published', 1,
  definition || '{"note": "muhasebe@example.invalid"}'::jsonb
from public.flow_templates where key = 'salary_advance';
select is((select count(*)::int from public.hq_demo_flows()), 2, 'published flows are listed');
select lives_ok($$select public.hq_template_from_flow('30000000-0000-4000-a000-0000000048f1', 'dm_deneme', 'Ad', 'Özet')$$,
  'a clean flow becomes a template');
select throws_ok($$select public.hq_template_from_flow('30000000-0000-4000-a000-0000000048f2', 'dm_adres', 'Ad', 'Özet')$$,
  '22023', null, 'an e-mail address is refused');

select * from finish();
rollback;
