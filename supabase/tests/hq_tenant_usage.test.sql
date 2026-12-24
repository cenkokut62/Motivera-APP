-- HQ firm usage and health: only with hq.tenants.view, counts from the right rows, thresholds of the health levels. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000072a0', 'tu-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000072c0', 'tu-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000072c1', 'tu-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000072c2', 'tu-hq-both@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'tu-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000072c1', 'Kullanım firma'), ('20000000-0000-4000-a000-0000000072c2', 'Kullanım firma ve destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000072c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000072c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000072c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000072c1', '20000000-0000-4000-a000-0000000072c1'),
  ('00000000-0000-4000-a000-0000000072c2', '20000000-0000-4000-a000-0000000072c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000072' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
select create_tenant_with_owner('Kullanım Bir', 'tu-test-a', '00000000-0000-4000-a000-0000000072a0');
select create_tenant_with_owner('Kullanım İki', 'tu-test-b', '00000000-0000-4000-a000-0000000072a0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
select private.seed_tenant_roles(pg_temp.tid('tu-test-a'));
insert into public.plans (id, name, monthly_price, yearly_price, min_seats)
  values ('30000000-0000-4000-a000-000000007201', 'Kullanım deneme', 10000, 96000, 1);
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, plan_id, billing_interval, seats, status, polar_modified_at) values
  (pg_temp.tid('tu-test-a'), 'tu-sub-a', '30000000-0000-4000-a000-000000007201', 'year', 10, 'past_due', now()),
  (pg_temp.tid('tu-test-b'), 'tu-sub-b', '30000000-0000-4000-a000-000000007201', 'month', 5, 'canceled', now());
insert into public.organizations (id, tenant_id, name)
  values ('72000000-0000-4000-a000-000000000001', pg_temp.tid('tu-test-a'), 'Kullanım Org');
insert into public.departments (id, tenant_id, organization_id, name)
  values ('72000000-0000-4000-a000-000000000002', pg_temp.tid('tu-test-a'), '72000000-0000-4000-a000-000000000001', 'Depo');
insert into public.positions (id, tenant_id, organization_id, department_id, name)
  values ('72000000-0000-4000-a000-000000000003', pg_temp.tid('tu-test-a'), '72000000-0000-4000-a000-000000000001',
    '72000000-0000-4000-a000-000000000002', 'Depo sorumlusu');
insert into public.employees (tenant_id, organization_id, position_id, employee_no, first_name, last_name, hire_date, contract_type, status, leave_date, leave_reason)
select pg_temp.tid('tu-test-a'), '72000000-0000-4000-a000-000000000001', '72000000-0000-4000-a000-000000000003',
  'TU-' || n, 'Liste', 'Kişi', '2026-01-05', 'indefinite', case when n = 3 then 'left' else 'active' end,
  case when n = 3 then date '2026-06-01' end, case when n = 3 then '03' end from generate_series(1, 3) n;
insert into private.support_tickets (id, tenant_id, subject, category, priority) values
  ('72000000-0000-4000-a000-000000000011', pg_temp.tid('tu-test-a'), 'Açık kayıt', 'question', 'normal');
insert into private.support_tickets (id, tenant_id, subject, category, priority, status, waiting_since) values
  ('72000000-0000-4000-a000-000000000012', pg_temp.tid('tu-test-a'), 'Çözüldü', 'question', 'normal', 'resolved', null);

-- Quiet from the start: the setup above wrote audit rows of its own.
delete from public.audit_log where tenant_id in (pg_temp.tid('tu-test-a'), pg_temp.tid('tu-test-b'));
update public.tenants set status = 'active', created_at = now() - interval '60 days' where slug = 'tu-test-a';
update public.tenants set created_at = now() - interval '2 days', trial_ends_at = now() + interval '12 days' where slug = 'tu-test-b';
update public.tenant_subscriptions set status = 'active' where tenant_id = pg_temp.tid('tu-test-a');
update public.plans set storage_gb = 5, flow_limit = 3 where id = '30000000-0000-4000-a000-000000007201';

create function pg_temp.h() returns jsonb language sql security definer as $$ select private.tenant_health(pg_temp.tid('tu-test-a')) $$;
create function pg_temp.seen(p_ago interval) returns void language sql security definer as $$
  update auth.users set last_sign_in_at = now() - p_ago where id = '00000000-0000-4000-a000-0000000072a0'
$$;

select is(pg_temp.h() -> 'reasons', '["idle_14", "setup_open"]'::jsonb, 'a firm nobody ever used is idle since signup');
select is(pg_temp.h() ->> 'level', 'risk', 'and at risk');
select pg_temp.seen('8 days');
select is(pg_temp.h() -> 'reasons', '["idle_7", "setup_open"]'::jsonb, 'eight days without use is a warning');
select is(pg_temp.h() ->> 'level', 'watch', 'not a risk yet');
insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at) values
  ('72000000-0000-4000-a000-0000000000aa', '00000000-0000-4000-a000-0000000072a0', now() - interval '20 days', now(),
    (now() - interval '1 hour') at time zone 'UTC');
select is((pg_temp.h() ->> 'last_activity_at')::timestamptz, now() - interval '1 hour', 'an open panel counts as use');
select is(pg_temp.h() -> 'reasons', '["setup_open"]'::jsonb, 'only the unfinished setup is left');
update public.tenant_subscriptions set status = 'past_due', cancel_at_period_end = true where tenant_id = pg_temp.tid('tu-test-a');
select is(pg_temp.h() -> 'reasons', '["past_due", "canceling", "setup_open"]'::jsonb, 'money trouble comes first');
update public.tenant_subscriptions set status = 'active', cancel_at_period_end = false where tenant_id = pg_temp.tid('tu-test-a');
insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, status, next_attempt_at, last_error) values
  (pg_temp.tid('tu-test-a'), 'tu-1', 'email', 'x', '{}', 'failed', now(), 'a person''s address'),
  (pg_temp.tid('tu-test-a'), 'tu-2', 'push', 'x', '{}', 'pending', now() - interval '1 hour', null),
  (pg_temp.tid('tu-test-a'), 'tu-3', 'sms', 'x', '{}', 'sent', now(), null);
select is(pg_temp.h() -> 'reasons', '["setup_open", "messages_stuck"]'::jsonb, 'a message that did not go out is a warning');
select is(private.tenant_health(pg_temp.tid('tu-test-b')) ->> 'level', 'good', 'a two day old firm on trial is fine');
update public.tenants set trial_ends_at = now() + interval '3 days' where slug = 'tu-test-b';
select is(private.tenant_health(pg_temp.tid('tu-test-b')) -> 'reasons', '["trial_ending"]'::jsonb, 'a trial about to end is a warning');
update public.tenants set status = 'locked' where slug = 'tu-test-b';
select is(private.tenant_health(pg_temp.tid('tu-test-b')) -> 'reasons', '["locked"]'::jsonb, 'a locked firm is at risk for that alone');

-- Two rows of one save, one more save, one by HQ.
insert into public.audit_log (tenant_id, actor_user_id, action, table_name, created_at) values
  (pg_temp.tid('tu-test-a'), '00000000-0000-4000-a000-0000000072a0', 'insert', 'employees', now() - interval '1 second'),
  (pg_temp.tid('tu-test-a'), '00000000-0000-4000-a000-0000000072a0', 'insert', 'employees', now() - interval '1 second'),
  (pg_temp.tid('tu-test-a'), '00000000-0000-4000-a000-0000000072a0', 'update', 'tenants', now()),
  (pg_temp.tid('tu-test-a'), '00000000-0000-4000-a000-0000000072c1', 'update', 'tenants', now());
insert into public.announcements (tenant_id, title, body, status, published_at) values
  (pg_temp.tid('tu-test-a'), 'Eski', 'Metin', 'published', now() - interval '90 days'),
  (pg_temp.tid('tu-test-a'), 'Yeni', 'Metin', 'published', now()),
  (pg_temp.tid('tu-test-a'), 'Taslak', 'Metin', 'draft', null);
insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on)
  select tenant_id, id, 'verbal_warning', current_date from public.employees where tenant_id = pg_temp.tid('tu-test-a') limit 1;
create function pg_temp.u(p_path text[]) returns text language sql as $$
  select public.hq_tenant_usage(pg_temp.tid('tu-test-a')) #>> p_path
$$;
create function pg_temp.m(p_key text) returns jsonb language sql as $$
  select x from jsonb_array_elements(public.hq_tenant_usage(pg_temp.tid('tu-test-a')) -> 'modules') x where x ->> 'key' = p_key
$$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select pg_temp.u(array[]::text[])', '42501', null, 'a firm owner may not read it');
select pg_temp.as_user('c1', 'aal1');
select throws_ok('select pg_temp.u(array[]::text[])', '42501', null, 'HQ without the second factor may not either');
select pg_temp.as_user('c0');
select throws_ok('select pg_temp.u(array[]::text[])', '42501', null, 'nor HQ without the permission');
select throws_ok(format('select private.tenant_health(%L)', gen_random_uuid()), '42501', null, 'the parts behind it are closed');
select pg_temp.as_user('c1');
select is(public.hq_tenant_usage(gen_random_uuid()), null, 'an unknown firm gives nothing');
select is(public.hq_tenant_usage(pg_temp.tid('tu-test-a')) -> 'people',
  '{"employees": 2, "accounts": 1, "seen": 1, "panel": 1, "panel_seen": 1, "app": 0}'::jsonb, 'people are counted once');
select is(jsonb_array_length(public.hq_tenant_usage(pg_temp.tid('tu-test-a')) -> 'days'), 30, 'thirty days, empty ones too');
select is((select sum((d ->> 'n')::int) from jsonb_array_elements(public.hq_tenant_usage(pg_temp.tid('tu-test-a')) -> 'days') d), 2::bigint,
  'one save counts once and HQ does not count');
select is(pg_temp.m('announcements'), '{"key": "announcements", "open": true, "used": true, "n": 2, "recent": 1}'::jsonb, 'drafts are not use');
select is(pg_temp.m('chat') ->> 'used', 'false', 'an untouched module is not used');
select is(pg_temp.m('hr_discipline'), '{"key": "hr_discipline", "open": true, "used": true, "n": null, "recent": null}'::jsonb,
  'discipline says only that it is used');
select is(pg_temp.u('{quota,storage_gb}') || '/' || pg_temp.u('{quota,flow_limit}') || '/' || pg_temp.u('{quota,sms}'), '5/3/1', 'limits and use come together');
select is(pg_temp.u('{failed_messages,0,code}'), 'other', 'free error text stays out');
select is(pg_temp.u('{late_messages,0,n}'), '1', 'a late message is listed');
select is((select x ->> 'health' from jsonb_array_elements(public.hq_tenants(pg_temp.tid('tu-test-b'))) x), 'risk', 'the list carries the level');
select is(public.hq_tenants(pg_temp.tid('tu-test-a')) #> '{0,health_reasons}', '["setup_open", "messages_stuck"]'::jsonb, 'and the reasons');

select * from finish();
rollback;
