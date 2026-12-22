-- Audit log: what HQ accounts read, by permission. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000052a0', 'ho-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000052c0', 'ho-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000052c1', 'ho-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000052c2', 'ho-tenants@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ho-test-a', '00000000-0000-4000-a000-0000000052a0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.as_hq(uid text, aal text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', aal)::text, true)
$$;
insert into public.hq_staff (user_id) values
  ('00000000-0000-4000-a000-0000000052c0'), ('00000000-0000-4000-a000-0000000052c1'), ('00000000-0000-4000-a000-0000000052c2');
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000052c1', 'Ekip izleme'), ('20000000-0000-4000-a000-0000000052c2', 'Firma izleme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000052c1', 'hq.staff.view'), ('20000000-0000-4000-a000-0000000052c2', 'hq.tenants.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000052c1', '20000000-0000-4000-a000-0000000052c1'),
  ('00000000-0000-4000-a000-0000000052c2', '20000000-0000-4000-a000-0000000052c2');
insert into public.audit_log (tenant_id, actor_user_id, action, table_name) values
  (null, '00000000-0000-4000-a000-0000000052c1', 'update', 'plans'),
  (pg_temp.tid('ho-test-a'), '00000000-0000-4000-a000-0000000052a0', 'update', 'tenants');

set local role authenticated;
select pg_temp.as_hq('00000000-0000-4000-a000-0000000052c0', 'aal2');
select is_empty('select 1 from public.audit_log', 'an HQ account without a role reads nothing');
select throws_ok('select * from public.audit_people(null)', '42501', null, 'nor the names');

select pg_temp.as_hq('00000000-0000-4000-a000-0000000052c1', 'aal2');
select isnt_empty('select 1 from public.audit_log where tenant_id is null', 'hq.staff.view reads HQ records');
select is_empty('select 1 from public.audit_log where tenant_id is not null', 'but no firm');
select ok(exists (select 1 from public.audit_people(null) where user_id = '00000000-0000-4000-a000-0000000052c1' and name is not null),
  'with names');
select throws_ok($$select * from public.audit_people(pg_temp.tid('ho-test-a'))$$, '42501', null, 'not the names of a firm');
select pg_temp.as_hq('00000000-0000-4000-a000-0000000052c1', 'aal1');
select is_empty('select 1 from public.audit_log', 'nothing without the second factor');

select pg_temp.as_hq('00000000-0000-4000-a000-0000000052c2', 'aal2');
select isnt_empty($$select 1 from public.audit_log where tenant_id = pg_temp.tid('ho-test-a')$$, 'hq.tenants.view reads a firm');
select is_empty('select 1 from public.audit_log where tenant_id is null', 'but not HQ records');
select throws_ok('select * from public.audit_people(null)', '42501', null, 'nor their names');
select ok((select count(*) >= 1 from public.audit_people(pg_temp.tid('ho-test-a'))), 'firm names are listed for HQ');

select pg_temp.as_hq('00000000-0000-4000-a000-0000000052a0', 'aal1');
select isnt_empty($$select 1 from public.audit_log where tenant_id = pg_temp.tid('ho-test-a')$$, 'the firm owner still reads the firm');
select is_empty('select 1 from public.audit_log where tenant_id is null', 'and no HQ records');

select * from finish();
rollback;
