-- Outbox sender (F2.7): claiming, leasing, retrying and recipient resolution. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000023a0', 'ob-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000023a1', 'ob-staff@example.invalid');
select create_tenant_with_owner('Giden Gıda', 'ob-test-a', '00000000-0000-4000-a000-0000000023a0');
select create_tenant_with_owner('Dış Gıda', 'ob-test-b', '00000000-0000-4000-a000-0000000023a1');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ob-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ob-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000023a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('ob-test-a');
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, work_email) values
  ('60000000-0000-4000-a000-0000000023a1', '50000000-0000-4000-a000-0000000023a1', 'ST', 'Burak', 'Yıldız', current_date,
   'indefinite', 'burak@ob-test.example.invalid');
insert into public.employee_personal (employee_id, tenant_id, mobile_phone)
values ('60000000-0000-4000-a000-0000000023a1', pg_temp.tid('ob-test-a'), '+905550001122');

insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient) values
  (pg_temp.tid('ob-test-a'), 'ob:1', 'email', 'approval_requested', '{"employee_id": "60000000-0000-4000-a000-0000000023a1"}'),
  (pg_temp.tid('ob-test-a'), 'ob:2', 'sms', 'approval_requested', '{"employee_id": "60000000-0000-4000-a000-0000000023a1"}'),
  (pg_temp.tid('ob-test-a'), 'ob:3', 'email', 'flow_failed', '{"tenant_owner": true}'),
  (pg_temp.tid('ob-test-a'), 'ob:4', 'email', 'custom', '"kisi@ornek.example.invalid"'),
  (pg_temp.tid('ob-test-a'), 'ob:5', 'push', 'x', '{"employee_id": "60000000-0000-4000-a000-0000000023a1"}');

select is((select count(*) from public.claim_outbox(100) where tenant_slug = 'ob-test-a'), 4::bigint, 'email and sms rows are claimed, push waits');
select is((select count(*) from public.claim_outbox(100)), 0::bigint, 'a leased row is not claimed twice');

update private.outbox set next_attempt_at = now() - interval '1 second' where idempotency_key like 'ob:%';
select is((select to_email || '|' || coalesce(to_phone, '') || '|' || to_name from public.claim_outbox(100) c
  join private.outbox o on o.id = c.id where o.idempotency_key = 'ob:1'), 'burak@ob-test.example.invalid|+905550001122|Burak', 'employee address, number and name');

update private.outbox set next_attempt_at = now() - interval '1 second' where idempotency_key like 'ob:%';
select is((select to_email from public.claim_outbox(100) c join private.outbox o on o.id = c.id where o.idempotency_key = 'ob:3'),
  'ob-owner@example.invalid', 'the firm owner resolves to the account e-mail');

update private.outbox set next_attempt_at = now() - interval '1 second' where idempotency_key like 'ob:%';
select is((select to_email from public.claim_outbox(100) c join private.outbox o on o.id = c.id where o.idempotency_key = 'ob:4'),
  'kisi@ornek.example.invalid', 'a plain address resolves to itself');

-- finish: sent, retry backoff, fifth failure, final failure
select public.finish_outbox((select id from private.outbox where idempotency_key = 'ob:1'));
select is((select status from private.outbox where idempotency_key = 'ob:1'), 'sent', 'success marks sent');
select public.finish_outbox((select id from private.outbox where idempotency_key = 'ob:2'), 'http_500');
select is((select status || ':' || last_error from private.outbox where idempotency_key = 'ob:2'), 'pending:http_500', 'a failure retries');
select ok((select next_attempt_at > now() from private.outbox where idempotency_key = 'ob:2'), 'with a delay');
update private.outbox set attempts = 5 where idempotency_key = 'ob:3';
select public.finish_outbox((select id from private.outbox where idempotency_key = 'ob:3'), 'http_500');
select is((select status from private.outbox where idempotency_key = 'ob:3'), 'failed', 'the fifth failure fails the row');
select public.finish_outbox((select id from private.outbox where idempotency_key = 'ob:4'), 'unknown_template', true);
select is((select status from private.outbox where idempotency_key = 'ob:4'), 'failed', 'a final failure does not retry');

select * from finish();
rollback;
