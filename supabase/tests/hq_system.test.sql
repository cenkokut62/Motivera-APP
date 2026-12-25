-- HQ system monitoring: who reads it, when a job is late, what is stuck. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000062a0', 'sy-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000062c0', 'sy-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000062c1', 'sy-hq@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'sy-hq%@example.invalid';
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000062c1', 'Sistem deneme');
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000062c1', 'hq.system.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000062c1', '20000000-0000-4000-a000-0000000062c1');
select create_tenant_with_owner('Sistem Deneme', 'sy-test-a', '00000000-0000-4000-a000-0000000062a0');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000062' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'sy-test-a' $$;
-- The rows of the test firm in one part.
create function pg_temp.part(p text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(public.hq_system() -> p) e where e ->> 'tenant_name' = 'Sistem Deneme'
$$;

select is(private.job_late('* * * * *', '2026-12-23 09:50', '2026-12-23 10:00'), false, 'every minute: ten minutes ago is fine');
select is(private.job_late('* * * * *', '2026-12-23 09:40', '2026-12-23 10:00'), true, 'every minute: twenty minutes ago is late');
select is(private.job_late('*/30 * * * *', '2026-12-23 09:20', '2026-12-23 10:00'), false, 'every half hour: forty minutes ago is fine');
select is(private.job_late('*/30 * * * *', '2026-12-23 09:10', '2026-12-23 10:00'), true, 'every half hour: fifty minutes ago is late');
select is(private.job_late('0 * * * *', '2026-12-23 08:50', '2026-12-23 10:00'), false, 'hourly: seventy minutes ago is fine');
select is(private.job_late('0 * * * *', '2026-12-23 08:40', '2026-12-23 10:00'), true, 'hourly: eighty minutes ago is late');
select is(private.job_late('17 3 * * *', '2026-12-22 03:17', '2026-12-23 03:20'), false, 'daily: yesterday is fine');
select is(private.job_late('17 3 * * *', '2026-12-21 03:17', '2026-12-23 03:00'), true, 'daily: the day before is late');
select is(private.job_late('* * * * *', null, now()), null, 'never ran: neither');
select is((select count(*)::int from cron.job j where private.job_late(j.schedule, now(), now()) is null), 0, 'every live schedule is understood');

insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, status, last_error, next_attempt_at) values
  (pg_temp.tid(), 'sy-1', 'email', 'approval_requested', '{}', 'failed', 'resend approval_requested: HTTP 422', now()),
  (pg_temp.tid(), 'sy-2', 'email', 'approval_requested', '{}', 'failed', 'resend approval_requested: HTTP 422', now()),
  (pg_temp.tid(), 'sy-3', 'sms', 'approval_requested', '{}', 'failed', 'no_number', now()),
  (pg_temp.tid(), 'sy-4', 'email', 'flow_failed', '{}', 'failed', 'Ayşe Kaya bulunamadı', now()),
  (pg_temp.tid(), 'sy-5', 'push', 'x', '{}', 'pending', null, now() - interval '1 hour'),
  (pg_temp.tid(), 'sy-6', 'webhook', 'x', '{}', 'pending', null, now() - interval '1 hour');
insert into public.flows (id, tenant_id, name) values ('62000000-0000-4000-a000-0000000000f1', pg_temp.tid(), 'Avans talebi');
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('62000000-0000-4000-a000-0000000000f2', pg_temp.tid(), '62000000-0000-4000-a000-0000000000f1', '{}');
insert into public.flow_runs (id, tenant_id, flow_version_id, status, ended_at, context, error) values
  ('62000000-0000-4000-a000-0000000000f3', pg_temp.tid(), '62000000-0000-4000-a000-0000000000f2', 'waiting', null, '{}', null),
  ('62000000-0000-4000-a000-0000000000f4', pg_temp.tid(), '62000000-0000-4000-a000-0000000000f2', 'failed', now(), '{}', '22P02 gizli değer');
insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at) values
  (pg_temp.tid(), '62000000-0000-4000-a000-0000000000f3', 'a', 1, now() - interval '1 hour');

set local role service_role;
select lives_ok($$select public.worker_ran('outbox', '{"sent": 1, "failed": 0}')$$, 'the API reports a run');
select lives_ok($$select public.worker_ran('outbox', '{"sent": 2, "failed": 0}')$$, 'and the next one');
select throws_ok($$select public.worker_ran('baska', '{}')$$, '23514', null, 'only known workers');
reset role;
delete from private.worker_runs where name = 'lifecycle';

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select * from private.worker_runs', '42501', null, 'the runs are not readable directly');
select throws_ok('select public.hq_system()', '42501', null, 'a firm owner may not read it');
select throws_ok($$select public.worker_ran('outbox', '{}')$$, '42501', null, 'nor report a run');
select pg_temp.as_user('c0');
select throws_ok('select public.hq_system()', '42501', null, 'HQ needs the permission');
select pg_temp.as_user('c1', 'aal1');
select throws_ok('select public.hq_system()', '42501', null, 'and the second factor');

select pg_temp.as_user('c1');
select ok(jsonb_array_length(public.hq_system() -> 'jobs') >= 15, 'every scheduled job is listed');
select is((select array_agg(l ->> 'source' order by l ->> 'source') from jsonb_array_elements(public.hq_system() -> 'lists') l), array['address', 'university'], 'the card lists are watched');
select is((select w -> 'result' ->> 'sent' from jsonb_array_elements(public.hq_system() -> 'workers') w where w ->> 'name' = 'outbox'), '2', 'the last run of a worker');
select is((select w ->> 'late' from jsonb_array_elements(public.hq_system() -> 'workers') w where w ->> 'name' = 'outbox'), 'false', 'which is not late');
select is((select w ->> 'late' from jsonb_array_elements(public.hq_system() -> 'workers') w where w ->> 'name' = 'lifecycle'), 'true', 'a worker that never reported is late');
select is((select array_agg((m ->> 'code') || ' ' || (m ->> 'n') order by m ->> 'code') from jsonb_array_elements(pg_temp.part('failed_messages')) m),
  array['http_422 2', 'no_number 1', 'other 1'], 'failed messages by reason, other texts stay hidden');
select is((select array_agg(m ->> 'channel') from jsonb_array_elements(pg_temp.part('late_messages')) m), array['push'], 'late messages without webhook');
select is(pg_temp.part('failed_flows') -> 0 ->> 'flow', 'Avans talebi', 'failed flows by name');
select is(pg_temp.part('late_steps') -> 0 ->> 'n', '1', 'late steps');
select ok(public.hq_system()::text not like '%gizli%' and public.hq_system()::text not like '%Ayşe%', 'no error text leaves the database');
reset role;
select ok(exists (select 1 from cron.job where jobname = 'cron-history-cleanup'), 'job history is cleaned');

-- Intervening: its own key; run, stop, start, mark as seen.
reset role;
select cron.schedule('sy-test-job', '17 3 * * *', 'select 1');
insert into cron.job_run_details (runid, jobid, status, return_message, start_time)
select -1, jobid, 'failed', 'job startup timeout', now() - interval '1 minute' from cron.job where jobname = 'sy-test-job';
create function pg_temp.job() returns jsonb language sql as $$
  select e from jsonb_array_elements(public.hq_system() -> 'jobs') e where e ->> 'name' = 'sy-test-job'
$$;
set local role authenticated;
select pg_temp.as_user('c1');
select throws_ok($$select public.hq_job_action('sy-test-job', 'run')$$, '42501', null, 'reading is not intervening');
reset role;
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000062c1', 'hq.system.manage');
set local role authenticated;
select pg_temp.as_user('c1');
select is(pg_temp.job() ->> 'error', 'startup', 'the kind of failure, not its text');
select lives_ok($$select public.hq_job_action('sy-test-job', 'run')$$, 'run now');
select is((pg_temp.job() ->> 'failed')::boolean, false, 'a run by hand closes the failure');
select is((pg_temp.job() ->> 'failures')::int, 0, 'and its count');
select lives_ok($$select public.hq_job_action('sy-test-job', 'ack')$$, 'mark as seen');
select is((pg_temp.job() ->> 'failures')::int, 0, 'seen failures no longer count');
select lives_ok($$select public.hq_job_action('sy-test-job', 'pause')$$, 'stop');
select is((pg_temp.job() ->> 'active')::boolean, false, 'it is stopped');
select throws_ok($$select public.hq_job_action('sy-no-such', 'run')$$, '22023', null, 'only real jobs');
select is((select jsonb_array_length(public.hq_system() -> 'actions') >= 3), true, 'who did what is listed');

select throws_ok('select * from private.job_actions', '42501', null, 'the action list is not readable directly');
reset role;
select is((select count(*)::int from public.audit_log where table_name = 'system_job' and record_id = 'sy-test-job'), 3, 'each action is in the audit log');
set local role authenticated;
select pg_temp.as_user('c1');
-- The real commands run the way the button runs them.
create function pg_temp.run_all() returns void language plpgsql as 'declare n text; begin
  for n in select j ->> ''name'' from jsonb_array_elements(public.hq_system() -> ''jobs'') j loop
    perform public.hq_job_action(n, ''run'');
  end loop; end';
select lives_ok('select pg_temp.run_all()', 'every live job can be run by hand');

select * from finish();
rollback;
