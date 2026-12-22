-- Audit log: values are kept but not readable by clients. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000051a0', 'av-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000051b0', 'av-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'av-test-a', '00000000-0000-4000-a000-0000000051a0');
select create_tenant_with_owner('Başka Firma', 'av-test-b', '00000000-0000-4000-a000-0000000051b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
update public.tenants set name = 'Yeni Unvan' where slug = 'av-test-a';
insert into public.audit_log (tenant_id, action, table_name, new_data) values
  (pg_temp.tid('av-test-a'), 'reveal', 'employee_secure', '{"field": "iban"}'),
  (pg_temp.tid('av-test-a'), 'export', 'tenants', '{"sensitive": true, "files": 3, "employees": 9}');

select is((select new_data ->> 'name' from public.audit_log where tenant_id = pg_temp.tid('av-test-a')
  and table_name = 'tenants' and action = 'update' order by id desc limit 1), 'Yeni Unvan', 'the value stays on record');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000051a0","role":"authenticated"}', true);
select throws_ok('select new_data from public.audit_log', '42501', null, 'new values are closed');
select throws_ok('select old_data from public.audit_log', '42501', null, 'old values are closed');
select throws_ok($$select id from public.audit_log where new_data ->> 'name' like 'Y%'$$, '42501', null, 'also as a filter');
select ok((select detail -> 'changed' ? 'name' and detail::text not like '%Unvan%' from public.audit_log
  where tenant_id = pg_temp.tid('av-test-a') and table_name = 'tenants' and action = 'update' order by id desc limit 1),
  'a change shows the column name, not the value');
select is((select detail from public.audit_log where tenant_id = pg_temp.tid('av-test-a') and action = 'reveal'),
  '{"field": "iban"}'::jsonb, 'an opened field is named');
select is((select detail from public.audit_log where tenant_id = pg_temp.tid('av-test-a') and action = 'export'),
  '{"sensitive": true, "files": 3}'::jsonb, 'a data copy shows its scope');
select is_empty($$select 1 from public.audit_log where action = 'insert' and detail is not null
  and table_name in ('tenants', 'roles', 'role_permissions', 'tenant_members')$$, 'a whole new row adds nothing');
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid('av-test-b')), 0, 'nothing of another firm');

select * from finish();
rollback;
