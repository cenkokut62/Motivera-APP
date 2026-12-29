-- Reports: saved and scheduled reports. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000054a0', 'sr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000054a1', 'sr-hr@example.invalid'),
  ('00000000-0000-4000-a000-0000000054a2', 'sr-other@example.invalid'),
  ('00000000-0000-4000-a000-0000000054b0', 'sr-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'sr-test-a', '00000000-0000-4000-a000-0000000054a0');
select create_tenant_with_owner('Başka Firma', 'sr-test-b', '00000000-0000-4000-a000-0000000054b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'sr-test-a' and u.email in ('sr-hr@example.invalid', 'sr-other@example.invalid');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid('sr-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'İK' from public.organizations where tenant_id = pg_temp.tid('sr-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000054a1', d.id, 'İK Uzmanı' from public.departments d where d.tenant_id = pg_temp.tid('sr-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000054a1', 'HR', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000054a1'),
  ('50000000-0000-4000-a000-0000000054a1', 'OT', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000054a2');
insert into public.roles (tenant_id, name) values (pg_temp.tid('sr-test-a'), 'Rapor okuyan');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select r.id, r.tenant_id, k from public.roles r, unnest(array['panel.access', 'employees.view', 'flows.view']) k
  where r.tenant_id = pg_temp.tid('sr-test-a') and r.name = 'Rapor okuyan';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u.id, r.id from public.roles r, auth.users u
  where r.tenant_id = pg_temp.tid('sr-test-a') and r.name = 'Rapor okuyan'
    and u.email in ('sr-hr@example.invalid', 'sr-other@example.invalid');
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000054a1');
select lives_ok($$insert into public.saved_reports (tenant_id, report, name, department, schedule)
  values (pg_temp.tid('sr-test-a'), 'personel', 'Üretim ekibi', 'Üretim', 'weekly')$$, 'a person saves a report');
select lives_ok($$insert into public.saved_reports (tenant_id, report, name, period, schedule)
  values (pg_temp.tid('sr-test-a'), 'tutar', 'Aylık masraf', 'last_month', 'monthly')$$, 'and one with a period');
select lives_ok($$insert into public.saved_reports (tenant_id, report, name, schedule)
  values (pg_temp.tid('sr-test-a'), 'zimmet', 'Zimmet', 'weekly')$$, 'and one they may not read');
select throws_ok($$insert into public.saved_reports (tenant_id, report, name, period, from_on, to_on, schedule)
  values (pg_temp.tid('sr-test-a'), 'tutar', 'X', 'custom', '2026-01-01', '2026-01-31', 'weekly')$$, '23514', null, 'fixed dates cannot be scheduled');
select throws_ok($$insert into public.saved_reports (tenant_id, report, name)
  values (pg_temp.tid('sr-test-a'), 'tutar', 'X')$$, '23514', null, 'a range report needs a period');
select throws_ok($$insert into public.saved_reports (tenant_id, report, name)
  values (pg_temp.tid('sr-test-b'), 'personel', 'X')$$, '42501', null, 'not in another firm');
select throws_ok($$insert into public.saved_reports (tenant_id, owner_id, report, name)
  values (pg_temp.tid('sr-test-a'), '00000000-0000-4000-a000-0000000054a2', 'personel', 'X')$$, '42501', null, 'not in someone else''s name');
select throws_ok($$update public.saved_reports set last_sent_on = null$$, '42501', null, 'the send date is not theirs to change');
select pg_temp.as_user('00000000-0000-4000-a000-0000000054a2');
select is((select count(*)::int from public.saved_reports), 0, 'a colleague does not see them');
select pg_temp.as_user('00000000-0000-4000-a000-0000000054b0');
select is((select count(*)::int from public.saved_reports), 0, 'nor does another firm');
reset role;

-- 2027-03-01 is a Monday and the first of the month.
select private.run_scheduled_reports('2027-03-02');
select is((select count(*)::int from public.notifications where kind = 'report_ready' and tenant_id = pg_temp.tid('sr-test-a')), 0, 'nothing on another day');
select private.run_scheduled_reports('2027-03-01');
select results_eq($$select data ->> 'title' from public.notifications where kind = 'report_ready' and tenant_id = pg_temp.tid('sr-test-a') order by 1$$,
  $$values ('Aylık masraf'), ('Üretim ekibi')$$, 'both due reports are announced, the one without permission is not');
select private.run_scheduled_reports('2027-03-01');
select is((select count(*)::int from private.outbox where template = 'report_ready' and tenant_id = pg_temp.tid('sr-test-a')), 2, 'a second run sends nothing');
select private.run_scheduled_reports('2027-03-08');
select is((select count(*)::int from private.outbox where template = 'report_ready' and tenant_id = pg_temp.tid('sr-test-a')), 3, 'the weekly one goes again a week later');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where user_id = '00000000-0000-4000-a000-0000000054a1';
select private.run_scheduled_reports('2027-03-15');
select is((select count(*)::int from private.outbox where template = 'report_ready' and tenant_id = pg_temp.tid('sr-test-a')), 3, 'not to someone who left');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000054a2');
insert into public.saved_reports (tenant_id, report, name)
  select pg_temp.tid('sr-test-a'), 'personel', 'R' || n from generate_series(1, 20) n;
select throws_ok($$insert into public.saved_reports (tenant_id, report, name)
  values (pg_temp.tid('sr-test-a'), 'personel', 'R21')$$, '22023', null, 'at most 20 per person');
delete from public.saved_reports;
select is((select count(*)::int from public.saved_reports), 0, 'a person removes their own');
reset role;

select * from finish();
rollback;
