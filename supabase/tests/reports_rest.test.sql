-- The last nine reports: who reads what, what stays hidden, what each state means. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'rr-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a1', 'rr-lead@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a2', 'rr-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'rr-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'rr-test-a', '00000000-0000-4000-a000-0000000048a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'rr-test-a' and u.email in ('rr-lead@example.invalid', 'rr-member@example.invalid');
select create_tenant_with_owner('Başka Firma', 'rr-test-b', '00000000-0000-4000-a000-0000000048b0');

create function pg_temp.tid() returns uuid language sql as $$
  select id from public.tenants where slug = 'rr-test-a'
$$;
grant execute on function pg_temp.tid() to public;
create function pg_temp.as_user(last text) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', '00000000-0000-4000-a000-0000000048' || last, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select o.id, n from public.organizations o, unnest(array['Satış', 'Depo']) n where o.tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select ('50000000-0000-4000-a000-0000000048a' || case name when 'Satış' then 1 else 2 end)::uuid, id, name || ' Uzmanı'
from public.departments where tenant_id = pg_temp.tid();
-- Five in sales (the lead is S1), two in the warehouse.
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select ('70000000-0000-4000-a000-00000000480' || n)::uuid,
  ('50000000-0000-4000-a000-0000000048a' || case when n <= 5 then 1 else 2 end)::uuid,
  case when n <= 5 then 'S' || n else 'D' || (n - 5) end, 'Kişi', n::text, date '2024-01-01', 'indefinite',
  case n when 1 then '00000000-0000-4000-a000-0000000048a1'::uuid end
from generate_series(1, 7) n;
create function pg_temp.emp(n int) returns uuid language sql as $$
  select ('70000000-0000-4000-a000-00000000480' || n)::uuid
$$;
grant execute on function pg_temp.emp(int) to public;

-- A request with a decided and a waiting step, a withdrawn one, and a sub-flow.
insert into public.flows (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000048f1', pg_temp.tid(), 'İzin');
insert into public.flow_versions (id, tenant_id, flow_id)
values ('60000000-0000-4000-a000-0000000048f2', pg_temp.tid(), '60000000-0000-4000-a000-0000000048f1');
insert into public.flow_runs (id, tenant_id, flow_version_id, subject_employee_id, trigger, status, context)
values ('61000000-0000-4000-a000-000000004801', pg_temp.tid(), '60000000-0000-4000-a000-0000000048f2', pg_temp.emp(2),
    'form', 'waiting', '{}'),
  ('61000000-0000-4000-a000-000000004802', pg_temp.tid(), '60000000-0000-4000-a000-0000000048f2', pg_temp.emp(3),
    'form', 'cancelled', '{}');
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, trigger, status, context)
values (pg_temp.tid(), '60000000-0000-4000-a000-0000000048f2', pg_temp.emp(4), 'hired', 'waiting', '{}');
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, context, parent_run_id)
values (pg_temp.tid(), '60000000-0000-4000-a000-0000000048f2', pg_temp.emp(5), 'waiting', '{}',
  '61000000-0000-4000-a000-000000004801');
-- The trigger is taken from the flow on insert, so the automatic run is marked afterwards.
update public.flow_runs set trigger = 'hired' where subject_employee_id = pg_temp.emp(4);
insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, status, created_at, decided_at)
values (pg_temp.tid(), '61000000-0000-4000-a000-000000004801', 1, 'a', pg_temp.emp(1), 'approved',
    now() - interval '5 hours', now() - interval '2 hours'),
  (pg_temp.tid(), '61000000-0000-4000-a000-000000004801', 2, 'b', pg_temp.emp(1), 'pending', now() - interval '1 hour', null),
  (pg_temp.tid(), '61000000-0000-4000-a000-000000004802', 1, 'a', pg_temp.emp(1), 'pending', now(), null);

-- A closed list with one task left undone, an open one with a late task.
insert into public.checklist_runs (id, tenant_id, employee_id, kind, anchor_on, status, closed_at) values
  ('62000000-0000-4000-a000-000000004801', pg_temp.tid(), pg_temp.emp(2), 'onboarding', current_date, 'closed', now()),
  ('62000000-0000-4000-a000-000000004802', pg_temp.tid(), pg_temp.emp(3), 'onboarding', current_date, 'open', null);
insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, due_on) values
  ('62000000-0000-4000-a000-000000004801', pg_temp.tid(), 1, 'Kart', 'hr', current_date - 2),
  ('62000000-0000-4000-a000-000000004802', pg_temp.tid(), 1, 'Masa', 'hr', current_date - 2);

insert into public.announcements (id, tenant_id, title, body, audience, status, published_at) values
  ('63000000-0000-4000-a000-000000004801', pg_temp.tid(), 'Toplantı', 'Cuma', 'all', 'published', now());
insert into public.announcement_recipients (announcement_id, tenant_id, employee_id, read_at, late)
select '63000000-0000-4000-a000-000000004801', pg_temp.tid(), pg_temp.emp(n),
  case when n in (2, 7) then now() end, n = 7 from generate_series(1, 7) n;

-- A closed survey (five sales answers, one from the warehouse) and an open one.
insert into private.surveys (id, tenant_id, title, status, opened_on, questions) values
  ('64000000-0000-4000-a000-000000004801', pg_temp.tid(), 'Nabız', 'closed', current_date, '[{"id":"q1","kind":"enps","text":"?"}]'),
  ('64000000-0000-4000-a000-000000004802', pg_temp.tid(), 'Açık', 'open', current_date, '[{"id":"q1","kind":"enps","text":"?"}]');
insert into private.survey_participants (survey_id, tenant_id, employee_id, answered)
select s.id, pg_temp.tid(), pg_temp.emp(n), n <= 5 or s.title = 'Açık'
from private.surveys s, generate_series(1, 7) n where s.tenant_id = pg_temp.tid();
insert into private.survey_answers (survey_id, tenant_id, department_id, question, score)
select '64000000-0000-4000-a000-000000004801', pg_temp.tid(), d.id, 'q1', 9
from public.departments d, generate_series(1, 5) where d.tenant_id = pg_temp.tid() and d.name = 'Satış';

insert into public.policies (id, tenant_id, name, require_ack)
values ('65000000-0000-4000-a000-000000004801', pg_temp.tid(), 'KVKK', true);
insert into public.policy_versions (tenant_id, policy_id, status, version, published_at)
values (pg_temp.tid(), '65000000-0000-4000-a000-000000004801', 'published', 1, now());
insert into public.policy_acks (policy_id, tenant_id, version, employee_id)
values ('65000000-0000-4000-a000-000000004801', pg_temp.tid(), 1, pg_temp.emp(2));

insert into public.trainings (id, tenant_id, name, valid_months)
values ('66000000-0000-4000-a000-000000004801', pg_temp.tid(), 'İş güvenliği', 12);
insert into public.training_records (tenant_id, training_id, employee_id, completed_on)
select pg_temp.tid(), '66000000-0000-4000-a000-000000004801', pg_temp.emp(n), d
from (values (2, current_date - 800), (2, current_date - 10), (6, current_date - 800)) v (n, d);

insert into private.perf_periods (id, tenant_id, name, goal_weight, stage)
values ('67000000-0000-4000-a000-000000004801', pg_temp.tid(), '2027', 50, 'calibration');
insert into private.perf_participants (period_id, tenant_id, employee_id, manager_employee_id, computed_score)
values ('67000000-0000-4000-a000-000000004801', pg_temp.tid(), pg_temp.emp(1), null, 4),
  ('67000000-0000-4000-a000-000000004801', pg_temp.tid(), pg_temp.emp(2), pg_temp.emp(1), 3);

insert into private.discipline_cases (tenant_id, employee_id, status, incident_on, incident)
values (pg_temp.tid(), pg_temp.emp(1), 'open', current_date, '\x00'),
  (pg_temp.tid(), pg_temp.emp(6), 'open', current_date, '\x00');
insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on)
values (pg_temp.tid(), pg_temp.emp(2), 'written_warning', current_date);

-- The lead runs performance for the firm, and sees training and discipline of sales only.
insert into public.roles (id, tenant_id, name) values
  ('68000000-0000-4000-a000-000000004801', pg_temp.tid(), 'Performans'),
  ('68000000-0000-4000-a000-000000004802', pg_temp.tid(), 'Bölüm İK');
insert into public.role_permissions (tenant_id, role_id, permission_key)
select pg_temp.tid(), r::uuid, k from (values
  ('68000000-0000-4000-a000-000000004801', 'panel.access'),
  ('68000000-0000-4000-a000-000000004801', 'performance.manage'),
  ('68000000-0000-4000-a000-000000004802', 'employees.training.view'),
  ('68000000-0000-4000-a000-000000004802', 'employees.discipline.view')) v (r, k);
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000048a1', '68000000-0000-4000-a000-000000004801');
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type, scope_id)
select pg_temp.tid(), '00000000-0000-4000-a000-0000000048a1', '68000000-0000-4000-a000-000000004802', 'department', id
from public.departments where tenant_id = pg_temp.tid() and name = 'Satış';

set local role authenticated;
select pg_temp.as_user('a0');
select results_eq($$ select employee_no, state from public.request_report(pg_temp.tid(), current_date - 1, current_date + 1)
  order by 1 $$, $$ values ('S2', 'waiting'), ('S3', 'cancelled') $$, 'requests people opened, not automatic runs or sub-flows');
select results_eq($$ select state, hours from
  public.approval_time_report(pg_temp.tid(), current_date - 1, current_date + 1) where state <> 'cancelled'
  order by asked_at $$, $$ values ('approved', 3.0), ('waiting', 1.0) $$, 'how long each step took');
select is((select count(*)::int from public.approval_time_report(pg_temp.tid(), current_date - 1, current_date + 1)
  where state = 'cancelled' and hours is null), 1, 'a withdrawn request has no waiting step');
select results_eq($$ select employee_no, state from public.checklist_task_report(pg_temp.tid()) order by 1 $$,
  $$ values ('S2', 'not_done'), ('S3', 'overdue') $$, 'a closed list is not late');
select results_eq($$ select state, count(*)::int from
  public.announcement_read_report(pg_temp.tid(), current_date - 1, current_date + 1) group by 1 order by 1 $$,
  $$ values ('late', 1), ('read', 1), ('unread', 5) $$, 'a late reader has its own state');
select results_eq($$ select department, asked, answered, rate from public.survey_participation_report(pg_temp.tid())
  where title = 'Nabız' order by department nulls last $$, $$ values ('Satış', 5, 5, 100::numeric), (null::text, 2, 0, 0::numeric) $$,
  'a department under five is not named');
select results_eq($$ select department, asked, answered from public.survey_participation_report(pg_temp.tid())
  where title = 'Açık' $$, $$ values (null::text, 7, 7) $$, 'an open survey has no departments');
select results_eq($$ select state, count(*)::int from public.policy_ack_overview(pg_temp.tid()) group by 1 order by 1 $$,
  $$ values ('acked', 1), ('waiting', 6) $$, 'who confirmed the published text');
select results_eq($$ select employee_no, validity from public.training_record_report(pg_temp.tid()) order by 1 $$,
  $$ values ('D1', 'expired'), ('S2', 'valid') $$, 'the latest record of each person');
select results_eq($$ select employee_no, score from public.performance_report(pg_temp.tid()) order by 1 $$,
  $$ values ('S1', 4::numeric), ('S2', 3::numeric) $$, 'scores');
select results_eq($$ select employee_no, stage from public.discipline_report(pg_temp.tid()) order by 1 $$,
  $$ values ('D1', 'open'), ('S1', 'open'), ('S2', 'recorded') $$, 'cases and records');
select lives_ok($$ insert into public.saved_reports (tenant_id, report, name, period)
  values (pg_temp.tid(), 'talep', 'Bu ay', 'this_month') $$, 'a ranged report is saved');
select lives_ok($$ insert into public.saved_reports (tenant_id, report, name)
  values (pg_temp.tid(), 'disiplin', 'Hepsi') $$, 'and one without a period');
select lives_ok($$ select public.log_report_export(pg_temp.tid(), r, 'csv', 1, '') from unnest(array['talep', 'onay',
  'gorev', 'duyuru', 'anket', 'yonetmelik', 'egitim', 'performans', 'disiplin']) r $$, 'every new report is logged');

select pg_temp.as_user('a1');
select results_eq($$ select employee_no, score from public.performance_report(pg_temp.tid()) order by 1 $$,
  $$ values ('S1', null::numeric), ('S2', 3::numeric) $$, 'not one''s own score before it is shared');
select results_eq($$ select employee_no from public.discipline_report(pg_temp.tid()) $$, $$ values ('S2') $$,
  'own department, never oneself');
select results_eq($$ select employee_no from public.training_record_report(pg_temp.tid()) $$, $$ values ('S2') $$,
  'training of own department');
select throws_ok($$ select * from public.policy_ack_overview(pg_temp.tid()) $$, '42501', null, 'no policy permission');

select pg_temp.as_user('a2');
select is((select count(*)::int from public.training_record_report(pg_temp.tid()))
  + (select count(*)::int from public.discipline_report(pg_temp.tid())), 0, 'a member reads nothing');
select throws_ok($$ select * from public.request_report(pg_temp.tid(), current_date, current_date) $$, '42501', null,
  'nor requests');
select throws_ok($$ select * from public.survey_participation_report(pg_temp.tid()) $$, '42501', null, 'nor surveys');
select throws_ok($$ select * from public.performance_report(pg_temp.tid()) $$, '42501', null, 'nor scores');
select throws_ok($$ select public.log_report_export(pg_temp.tid(), 'disiplin', 'csv', 1, '') $$, '42501', null,
  'and logs nothing');

select pg_temp.as_user('b0');
select is((select count(*)::int from public.training_record_report(pg_temp.tid()))
  + (select count(*)::int from public.discipline_report(pg_temp.tid())), 0, 'another firm reads nothing');
select throws_ok($$ select * from public.approval_time_report(pg_temp.tid(), current_date, current_date) $$, '42501', null,
  'nor approval times');
select throws_ok($$ select * from public.checklist_task_report(pg_temp.tid()) $$, '42501', null, 'nor tasks');
select throws_ok($$ select * from public.announcement_read_report(pg_temp.tid(), current_date, current_date) $$, '42501', null,
  'nor announcements');

select * from finish();
rollback;
