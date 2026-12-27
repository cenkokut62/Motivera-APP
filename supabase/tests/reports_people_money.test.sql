-- Eight more reports: who reads what, expiry states, birthdays, what a cancelled advance owes. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000047a0', 'rp-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a1', 'rp-lead@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a2', 'rp-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000047b0', 'rp-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rp-test-a', '00000000-0000-4000-a000-0000000047a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rp-test-a' and u.email in ('rp-lead@example.invalid', 'rp-member@example.invalid');
select create_tenant_with_owner('Başka Firma', 'rp-test-b', '00000000-0000-4000-a000-0000000047b0');

create function pg_temp.tid(slug text default 'rp-test-a') returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(last text) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-4000-a000-0000000047' || last, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select o.id, n from public.organizations o, unnest(array['Satış', 'Depo']) n where o.tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select ('50000000-0000-4000-a000-0000000047a' || case name when 'Satış' then 1 else 2 end)::uuid, id, name || ' Uzmanı'
from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('70000000-0000-4000-a000-0000000047a1', '50000000-0000-4000-a000-0000000047a1', 'S1', 'Selin', 'Koç', date '2020-02-29',
    'indefinite', '00000000-0000-4000-a000-0000000047a1'),
  ('70000000-0000-4000-a000-0000000047a2', '50000000-0000-4000-a000-0000000047a2', 'D1', 'Burak', 'Yıldız', current_date,
    'indefinite', null);
insert into public.employee_personal (employee_id, tenant_id, mobile_phone, birth_date)
values ('70000000-0000-4000-a000-0000000047a1', pg_temp.tid(), '+905550000047', date '1990-05-10')
on conflict (employee_id) do update set birth_date = excluded.birth_date;
insert into public.employee_certificates (employee_id, tenant_id, name, expires_on) values
  ('70000000-0000-4000-a000-0000000047a1', pg_temp.tid(), 'İlk yardım', current_date - 1),
  ('70000000-0000-4000-a000-0000000047a2', pg_temp.tid(), 'Forklift', current_date + 10);
insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes, valid_until)
select pg_temp.tid(), '70000000-0000-4000-a000-0000000047a1', 'Ehliyet',
  pg_temp.tid() || '/70000000-0000-4000-a000-0000000047a1/' || n, 'application/pdf', 10, d
from (values ('eski', current_date - 100), ('yeni', current_date + 200)) v (n, d);
insert into public.advances (id, tenant_id, employee_id, amount, installments, status, payable_from, kind)
values ('80000000-0000-4000-a000-0000000047a1', pg_temp.tid(), '70000000-0000-4000-a000-0000000047a1', 900, 2,
  'cancelled', current_date, 'salary');
insert into public.advance_installments (tenant_id, advance_id, employee_id, seq, month, amount, deducted_on) values
  (pg_temp.tid(), '80000000-0000-4000-a000-0000000047a1', '70000000-0000-4000-a000-0000000047a1', 1,
    date_trunc('month', current_date), 450, current_date),
  (pg_temp.tid(), '80000000-0000-4000-a000-0000000047a1', '70000000-0000-4000-a000-0000000047a1', 2,
    date_trunc('month', current_date) + interval '1 month', 450, null);

-- The lead sees only the sales department.
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000047a1', pg_temp.tid(), 'Bölüm İK');
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid(), '60000000-0000-4000-a000-0000000047a1', 'employees.view');
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
select pg_temp.tid(), '00000000-0000-4000-a000-0000000047a1', '60000000-0000-4000-a000-0000000047a1', 'department', id
from public.departments where tenant_id = pg_temp.tid() and name = 'Satış';

set local role authenticated;
select pg_temp.as_user('a0');
select results_eq($$ select employee_no, movement from public.movement_report(pg_temp.tid(), current_date, current_date) $$,
  $$ values ('D1', 'hire') $$, 'hires of the range');
select results_eq($$ select validity from public.personnel_document_report(pg_temp.tid()) $$, $$ values ('valid') $$,
  'a renewed document replaces the old one');
select results_eq($$ select employee_no, validity from public.certificate_report(pg_temp.tid()) order by 1 $$,
  $$ values ('D1', 'expiring'), ('S1', 'expired') $$, 'certificate states');
select results_eq($$ select kind, to_char(next_on, 'MM-DD'), next_on >= current_date - 1 from
  public.special_days_report(pg_temp.tid()) where kind = 'birthday' $$, $$ values ('birthday', '05-10', true) $$,
  'the next birthday, without the year of birth');
select ok((select bool_and(to_char(next_on, 'MM-DD') in ('02-28', '02-29') and years >= 1)
  from public.special_days_report(pg_temp.tid()) where kind = 'anniversary'), 'a 29 February anniversary');
select is((select sum(people)::int from public.headcount_report(pg_temp.tid())), 2, 'headcount');
select results_eq($$ select state from public.installment_report(pg_temp.tid()) $$, $$ values ('deducted') $$,
  'a cancelled advance owes nothing more');
select is((select count(*)::int from public.panel_user_report(pg_temp.tid())), 1, 'the owner is a panel user');
select lives_ok($$ insert into public.saved_reports (tenant_id, report, name, period)
  values (pg_temp.tid(), 'hareket', 'Bu ay', 'this_month') $$, 'a new report is saved');
select lives_ok($$ select public.log_report_export(pg_temp.tid(), 'hareket', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'belge', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'sertifika', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'gunler', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'kadro', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'taksit', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'zimmet-gecmis', 'csv', 1, ''); select public.log_report_export(pg_temp.tid(), 'kullanici', 'csv', 1, ''); $$, 'every new report is logged');

select pg_temp.as_user('a1');
select results_eq($$ select employee_no from public.certificate_report(pg_temp.tid()) $$, $$ values ('S1') $$,
  'a department lead sees their own people');
select results_eq($$ select distinct kind from public.special_days_report(pg_temp.tid()) $$,
  $$ values ('anniversary') $$, 'no birthdays without the personal data permission');
select is((select sum(people)::int from public.headcount_report(pg_temp.tid())), 1, 'and counts only them');

select pg_temp.as_user('a2');
select is((select count(*)::int from public.certificate_report(pg_temp.tid()))
  + (select count(*)::int from public.installment_report(pg_temp.tid()))
  + (select count(*)::int from public.personnel_document_report(pg_temp.tid())), 0, 'a member reads nothing');
select throws_ok($$ select * from public.panel_user_report(pg_temp.tid()) $$, '42501', null, 'nor the panel users');
select throws_ok($$ select public.log_report_export(pg_temp.tid(), 'kadro', 'csv', 1, '') $$, '42501', null,
  'and logs nothing');

select pg_temp.as_user('b0');
select is((select count(*)::int from public.movement_report(pg_temp.tid(), current_date - 9999, current_date))
  + (select count(*)::int from public.headcount_report(pg_temp.tid()))
  + (select count(*)::int from public.special_days_report(pg_temp.tid())), 0, 'another firm reads nothing');
select throws_ok($$ select * from public.asset_history_report(pg_temp.tid(), current_date, current_date) $$, '42501', null,
  'nor the asset history');

select * from finish();
rollback;
