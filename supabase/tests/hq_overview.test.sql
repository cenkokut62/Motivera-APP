-- HQ start page: each part only with its permission, and the numbers behind it. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000061a0', 'ov-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000061c0', 'ov-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000061c1', 'ov-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000061c2', 'ov-hq-support@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'ov-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000061c1', 'Genel bakış firma'), ('20000000-0000-4000-a000-0000000061c2', 'Genel bakış destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000061c1', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000061c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000061c1', '20000000-0000-4000-a000-0000000061c1'),
  ('00000000-0000-4000-a000-0000000061c2', '20000000-0000-4000-a000-0000000061c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000061' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create temp table before (v jsonb);
grant all on before to authenticated;

-- What the live database already holds.
select pg_temp.as_user('c1');
set local role authenticated;
insert into before select public.hq_overview();
reset role;

select create_tenant_with_owner('Süresi Biten', 'ov-test-a', '00000000-0000-4000-a000-0000000061a0');
select create_tenant_with_owner('Ödemesi Geciken', 'ov-test-b', '00000000-0000-4000-a000-0000000061a0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
update public.tenants set trial_ends_at = now() + interval '2 days' where slug = 'ov-test-a';
update public.tenants set status = 'active' where slug = 'ov-test-b';
insert into public.plans (id, name, monthly_price, yearly_price, min_seats)
  values ('30000000-0000-4000-a000-000000006101', 'Genel bakış deneme', 10000, 96000, 1);
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, plan_id, billing_interval, seats, status, polar_modified_at) values
  (pg_temp.tid('ov-test-a'), 'ov-sub-a', '30000000-0000-4000-a000-000000006101', 'year', 10, 'active', now()),
  (pg_temp.tid('ov-test-b'), 'ov-sub-b', '30000000-0000-4000-a000-000000006101', 'month', 5, 'past_due', now());
insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, status, next_attempt_at) values
  (pg_temp.tid('ov-test-a'), 'ov-1', 'push', 'x', '{}', 'failed', now()),
  (pg_temp.tid('ov-test-a'), 'ov-2', 'push', 'x', '{}', 'pending', now() - interval '1 hour'),
  (pg_temp.tid('ov-test-a'), 'ov-3', 'push', 'x', '{}', 'pending', now()),
  (pg_temp.tid('ov-test-a'), 'ov-6', 'webhook', 'x', '{}', 'pending', now() - interval '1 hour');
insert into private.support_tickets (id, tenant_id, subject, category, priority) values
  ('61000000-0000-4000-a000-000000000001', pg_temp.tid('ov-test-a'), 'Cevap bekliyor', 'question', 'normal');
insert into private.support_tickets (id, tenant_id, subject, category, priority, status, waiting_since) values
  ('61000000-0000-4000-a000-000000000002', pg_temp.tid('ov-test-a'), 'Çözüldü', 'question', 'normal', 'resolved', null);

-- A locked firm: its messages wait on purpose, a support e-mail does not.
select create_tenant_with_owner('Kilitli Firma', 'ov-test-c', '00000000-0000-4000-a000-0000000061a0');
update public.tenants set status = 'locked' where slug = 'ov-test-c';
insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, next_attempt_at) values
  (pg_temp.tid('ov-test-c'), 'ov-4', 'email', 'flow_failed', '{}', now() - interval '1 hour'),
  (pg_temp.tid('ov-test-c'), 'ov-5', 'email', 'support_reply', '{}', now() - interval '1 hour');
insert into public.flows (id, tenant_id, name) values
  ('61000000-0000-4000-a000-0000000000f1', pg_temp.tid('ov-test-a'), 'Genel bakış akışı');
insert into public.flow_versions (id, tenant_id, flow_id, definition) values
  ('61000000-0000-4000-a000-0000000000f2', pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f1', '{}');
insert into public.flow_runs (id, tenant_id, flow_version_id, status, ended_at, context) values
  ('61000000-0000-4000-a000-0000000000f3', pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f2', 'waiting', null, '{}'),
  ('61000000-0000-4000-a000-0000000000f4', pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f2', 'failed', now(), '{}');
insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at, done_at) values
  (pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f3', 'a', 1, now() - interval '1 hour', null),
  (pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f3', 'b', 2, now(), null),
  (pg_temp.tid('ov-test-a'), '61000000-0000-4000-a000-0000000000f4', 'a', 1, now() - interval '1 hour', now());

create function pg_temp.diff(p_path text[]) returns numeric language sql security definer as $$
  select (public.hq_overview() #>> p_path)::numeric - (select (v #>> p_path)::numeric from before)
$$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select public.hq_overview()', '42501', null, 'a firm owner may not read it');
select pg_temp.as_user('c1', 'aal1');
select throws_ok('select public.hq_overview()', '42501', null, 'HQ without the second factor may not either');
select pg_temp.as_user('c0');
select is(public.hq_overview(), '{}'::jsonb, 'HQ without a permission gets nothing');

select pg_temp.as_user('c2');
select is((select array_agg(k) from jsonb_object_keys(public.hq_overview()) k), array['support'], 'support staff get only support');
select cmp_ok((public.hq_overview() #>> '{support,waiting}')::int, '>=', 1, 'a waiting ticket is counted');
select ok(public.hq_overview() #>> '{support,oldest}' is not null, 'the longest wait is known');
select is((public.hq_overview() #>> '{support,mine}')::int, 0, 'nothing is assigned to me');

select pg_temp.as_user('c1');
select ok(not public.hq_overview() ? 'support', 'without a support permission there is no support part');
select is(pg_temp.diff('{firms,trial}'), 1::numeric, 'one more firm on trial');
select is(pg_temp.diff('{firms,active}'), 1::numeric, 'one more active firm');
select is(pg_temp.diff('{firms,new}'), 3::numeric, 'three new firms');
select is(pg_temp.diff('{firms,locked}'), 1::numeric, 'one more locked firm');
select is(pg_temp.diff('{income,monthly}'), 130000::numeric, 'a yearly price counts as a twelfth: 10 x 80 + 5 x 100 TL');
select is(pg_temp.diff('{income,seats}'), 15::numeric, 'seats add up');
select is((select array_agg(a ->> 'kind' order by a ->> 'kind') from jsonb_array_elements(public.hq_overview() -> 'attention') a
  where a ->> 'name' in ('Süresi Biten', 'Ödemesi Geciken')), array['past_due', 'trial_ending'], 'both firms need attention, each for its reason');
select is(pg_temp.diff('{system,failed_messages}'), 1::numeric, 'a failed message is counted');
select is(pg_temp.diff('{system,late_messages}'), 2::numeric, 'overdue messages count, a locked firm only with its support e-mail');
select is(pg_temp.diff('{system,late_steps}'), 1::numeric, 'only the overdue open step counts as late');
select is(pg_temp.diff('{system,failed_flows}'), 1::numeric, 'a failed flow is counted');
select is((public.hq_overview() -> 'recent' -> 0 ->> 'setup_total')::int between 5 and 6, true, 'new firms come with their setup progress');

select * from finish();
rollback;
