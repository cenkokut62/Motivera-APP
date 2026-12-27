-- Reports redesign: saved view, last 30 days, export log. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'rr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'rr-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'rr-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rr-test-a', '00000000-0000-4000-a000-0000000046a0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000046a1' from public.tenants where slug = 'rr-test-a';
select create_tenant_with_owner('Başka Firma', 'rr-test-b', '00000000-0000-4000-a000-0000000046b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000046a0","role":"authenticated"}', true);

select lives_ok($$ insert into public.saved_reports (tenant_id, report, name, period, view)
  values (pg_temp.tid('rr-test-a'), 'devamsizlik', 'Son ay', 'last_30_days', '{"columns":["full_name"]}') $$,
  'a view and the last 30 days are saved');
select throws_ok($$ insert into public.saved_reports (tenant_id, report, name, view)
  values (pg_temp.tid('rr-test-a'), 'izin', 'Bozuk', '[1]') $$, '23514', null, 'the view is an object');
select lives_ok($$ select public.log_report_export(pg_temp.tid('rr-test-a'), 'izin', 'xlsx', 12, 'Satış') $$,
  'the owner logs a download');
select throws_ok($$ insert into public.report_exports (tenant_id, user_id, report, format, row_count)
  values (pg_temp.tid('rr-test-a'), '00000000-0000-4000-a000-0000000046a1', 'izin', 'csv', 1) $$, '42501', null,
  'nobody writes the log directly');
select throws_ok($$ select public.log_report_export(pg_temp.tid('rr-test-a'), 'bordro', 'csv', 1, '') $$, '42501', null,
  'an unknown report is refused');
select results_eq($$ select report, format, row_count, scope from public.report_export_list(pg_temp.tid('rr-test-a')) $$,
  $$ values ('izin', 'xlsx', 12, 'Satış') $$, 'the owner reads the log');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000046a1","role":"authenticated"}', true);
select throws_ok($$ select public.log_report_export(pg_temp.tid('rr-test-a'), 'izin', 'csv', 1, '') $$, '42501', null,
  'a member without the report''s permission logs nothing');
select is((select count(*)::int from public.report_exports), 0, 'a member without access reads no line');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000046b0","role":"authenticated"}', true);
select is((select count(*)::int from public.report_exports), 0, 'another firm reads nothing');
select throws_ok($$ select public.log_report_export(pg_temp.tid('rr-test-a'), 'izin', 'csv', 1, '') $$, '42501', null,
  'another firm writes nothing');

-- A panel user with a report's permission but without audit.view sees only their own downloads.
reset role;
insert into public.roles (id, tenant_id, name)
values ('60000000-0000-4000-a000-0000000046a1', pg_temp.tid('rr-test-a'), 'Rapor okuyan');
insert into public.role_permissions (role_id, tenant_id, permission_key) values
  ('60000000-0000-4000-a000-0000000046a1', pg_temp.tid('rr-test-a'), 'panel.access'),
  ('60000000-0000-4000-a000-0000000046a1', pg_temp.tid('rr-test-a'), 'employees.leave.view');
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type)
values (pg_temp.tid('rr-test-a'), '00000000-0000-4000-a000-0000000046a1', '60000000-0000-4000-a000-0000000046a1',
  'tenant');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000046a1","role":"authenticated"}', true);
select public.log_report_export(pg_temp.tid('rr-test-a'), 'izin', 'csv', 3, '');
select results_eq($$ select format from public.report_exports $$, $$ values ('csv') $$,
  'without audit.view only one''s own line is read from the table');
select results_eq($$ select format from public.report_export_list(pg_temp.tid('rr-test-a')) $$, $$ values ('csv') $$,
  'and from the list');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000046b0","role":"authenticated"}', true);
select is((select count(*)::int from public.report_export_list(pg_temp.tid('rr-test-a'))), 0,
  'another firm lists nothing');
select throws_ok($$ select * from public.document_ack_departments(pg_temp.tid('rr-test-a')) $$, '42501', null,
  'another firm reads no confirmations');
select is((select count(*)::int from public.advance_report(pg_temp.tid('rr-test-a'))), 0,
  'another firm reads no advances');

select * from finish();
rollback;
