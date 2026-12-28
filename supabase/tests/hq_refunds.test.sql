-- Refund records: who may, self-approval, the order of steps, no double record. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000088a0', 'rf-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000088c1', 'rf-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000088c2', 'rf-hq-one@example.invalid'),
  ('00000000-0000-4000-a000-0000000088c3', 'rf-hq-two@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'rf-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000088c1', 'RF izleme'), ('20000000-0000-4000-a000-0000000088c2', 'RF iade');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000088c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000088c2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000088c2', 'hq.refunds.open'),
  ('20000000-0000-4000-a000-0000000088c2', 'hq.refunds.approve');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000088c1', '20000000-0000-4000-a000-0000000088c1'),
  ('00000000-0000-4000-a000-0000000088c2', '20000000-0000-4000-a000-0000000088c2');
-- Only the test's own approvers count; rolled back with the rest.
delete from public.hq_role_permissions
  where permission_key = 'hq.refunds.approve' and role_id <> '20000000-0000-4000-a000-0000000088c2';

select create_tenant_with_owner('İade A', 'rf-a', '00000000-0000-4000-a000-0000000088a0');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000088' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'rf-a' $$;
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
create function pg_temp.open_(amount bigint default 1000, reason text default 'excess') returns uuid language sql as $$
  select public.hq_open_refund(pg_temp.tid(), null, amount, reason, null, pg_temp.today()) $$;
create function pg_temp.first_id() returns uuid language sql as $$ select (public.hq_refunds() #>> '{0,id}')::uuid $$;
create function pg_temp.first_(field text) returns text language sql as $$ select public.hq_refunds() #>> array['0', field] $$;

set local role authenticated;

select pg_temp.as_user('a0');
select throws_ok('select pg_temp.open_()', '42501', null, 'a firm owner cannot open a refund');
select throws_ok('select public.hq_refunds()', '42501', null, 'nor see the list');
select throws_ok('select * from private.refunds', '42501', null, 'nor read the table');
select pg_temp.as_user('c1');
select throws_ok('select pg_temp.open_()', '42501', null, 'seeing firms is not enough to open');
select pg_temp.as_user('c2');
select throws_ok('select pg_temp.open_(0)', '23514', null, 'the amount is positive');
select lives_ok('select pg_temp.open_()', 'opened');
select is(pg_temp.first_('own'), 'false', 'the only approver may approve their own');
select lives_ok(format('select public.hq_approve_refund(%L)', pg_temp.first_id()), 'approved');
select is(pg_temp.first_('self_approved'), 'true', 'and the record says so');

reset role;
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000088c3', '20000000-0000-4000-a000-0000000088c2');
set local role authenticated;

select pg_temp.as_user('c2');
select lives_ok('select pg_temp.open_(2000)', 'a second one');
select throws_ok(format('select public.hq_refund_sent(%L, pg_temp.today())', pg_temp.first_id()), '55000', null,
  'not sent before approval');
select throws_ok(format('select public.hq_approve_refund(%L)', pg_temp.first_id()), '42501', null,
  'not their own when somebody else can approve');
select pg_temp.as_user('c3');
select lives_ok(format('select public.hq_approve_refund(%L)', pg_temp.first_id()), 'another person approves');
select lives_ok(format('select public.hq_refund_sent(%L, pg_temp.today())', pg_temp.first_id()), 'marked sent');
-- The sent one sorts after the open one.
select is(pg_temp.first_('status'), 'approved', 'open records come first');
select throws_ok(format('select public.hq_cancel_refund(%L)',
  (select x ->> 'id' from jsonb_array_elements(public.hq_refunds()) x where x ->> 'status' = 'sent')), '55000', null,
  'a sent refund cannot be cancelled');

reset role;
select is((select count(*)::int from public.audit_log where tenant_id = pg_temp.tid() and table_name = 'refunds'), 0,
  'the firm reads nothing of the refund in its audit log');

select * from finish();
rollback;
