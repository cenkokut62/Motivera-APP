-- Quota warning, message retry, HQ second factor audit.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'og-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'og-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'og-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'og-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'og-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'og-test-a', '00000000-0000-4000-a000-0000000045a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'og-test-a' and u.email in ('og-gm@example.invalid', 'og-mgr@example.invalid', 'og-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'og-test-b', '00000000-0000-4000-a000-0000000045b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('og-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('og-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('og-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('og-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000045a2', (select id from public.departments where tenant_id = pg_temp.tid('og-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a3', (select id from public.departments where tenant_id = pg_temp.tid('og-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000045a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





insert into public.plans (id, name, monthly_price, yearly_price, storage_gb)
values ('61000000-0000-4000-a000-000000004501', 'og test paketi', 0, 0, 1);
insert into public.tenant_subscriptions (tenant_id, plan_id, status, billing_interval, seats, provider)
values (pg_temp.tid('og-test-a'), '61000000-0000-4000-a000-000000004501', 'active', 'month', 3, 'transfer')
on conflict (tenant_id) do update set plan_id = excluded.plan_id, status = 'active', provider = 'transfer';
insert into storage.objects (bucket_id, name, metadata)
values ('logos', pg_temp.tid('og-test-a') || '/big.png', '{"size": 999999999999999}');
select ok('depolama' = any(private.tenant_quota_over(pg_temp.tid('og-test-a'))), 'storage over the limit');
update public.tenants set owner_user_id = (select user_id from public.employees where id = pg_temp.emp('ST'))
where id = pg_temp.tid('og-test-a');
select private.run_quota_warnings();
select private.run_quota_warnings();
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.tid('og-test-a') and kind = 'quota_over'), 1,
  'the owner is told once a month');
select ok(private.tenant_health(pg_temp.tid('og-test-a')) -> 'reasons' ? 'quota_over', 'HQ sees it in the firm health');
select ok(private.tenant_quota_over(pg_temp.tid('og-test-b')) is null
  or cardinality(private.tenant_quota_over(pg_temp.tid('og-test-b'))) = 0, 'a firm within its limits is not listed');

select set_config('motivera.test_tenant', pg_temp.tid('og-test-a')::text, true);
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select throws_ok($$select public.hq_retry_messages(current_setting('motivera.test_tenant')::uuid, 'email', 'x')$$, '42501', null,
  'a firm cannot retry');
select throws_ok($$select public.hq_second_factor_reset('00000000-0000-4000-a000-0000000045a0', '00000000-0000-4000-a000-0000000045a0')$$,
  '42501', null, 'nor write the reset record');
reset role;
select lives_ok($$select public.hq_second_factor_reset('00000000-0000-4000-a000-0000000045a0', '00000000-0000-4000-a000-0000000045a0')$$,
  'the server records it');

insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000045b0');
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000045c1', 'Kuyruk deneme');
insert into public.hq_role_permissions (role_id, permission_key)
values ('20000000-0000-4000-a000-0000000045c1', 'hq.tenants.manage');
insert into public.hq_role_assignments (user_id, role_id)
values ('00000000-0000-4000-a000-0000000045b0', '20000000-0000-4000-a000-0000000045c1');
select is(public.hq_staff_role_ids('00000000-0000-4000-a000-0000000045b0'),
  array['20000000-0000-4000-a000-0000000045c1']::uuid[], 'roles of a staff member');
insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, status, attempts)
values (pg_temp.tid('og-test-a'), 'og-retry', 'email', 'og_test', '{}', 'failed', 5);
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-4000-a000-0000000045b0", "role": "authenticated", "aal": "aal2"}', true);
select is(public.hq_retry_messages(current_setting('motivera.test_tenant')::uuid, 'email', 'og_test'), 1, 'the failed e-mail is queued again');
select throws_ok($$select public.hq_retry_messages(current_setting('motivera.test_tenant')::uuid, 'sms', 'og_test')$$, '22023', null,
  'SMS is not resent');
reset role;
select is((select status || ':' || attempts from private.outbox where idempotency_key = 'og-retry'), 'pending:0',
  'and counts from the start');

select * from finish();
rollback;
