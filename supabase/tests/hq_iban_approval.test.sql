-- A new or changed IBAN waits for a second person; firms see the old one meanwhile. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000079c1', 'ib-manage@example.invalid'),
  ('00000000-0000-4000-a000-0000000079c2', 'ib-approve@example.invalid'),
  ('00000000-0000-4000-a000-0000000079c3', 'ib-none@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'ib-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000079c1', 'IB yönet'), ('20000000-0000-4000-a000-0000000079c2', 'IB onay'),
  ('20000000-0000-4000-a000-0000000079c3', 'IB izle');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000079c1', 'hq.bank.manage'),
  ('20000000-0000-4000-a000-0000000079c2', 'hq.bank.approve'),
  ('20000000-0000-4000-a000-0000000079c3', 'hq.tenants.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000079c1', '20000000-0000-4000-a000-0000000079c1'),
  ('00000000-0000-4000-a000-0000000079c2', '20000000-0000-4000-a000-0000000079c2'),
  ('00000000-0000-4000-a000-0000000079c3', '20000000-0000-4000-a000-0000000079c3');
delete from private.bank_accounts;
-- Only the two people of this test can approve.
delete from public.hq_role_permissions where permission_key = 'hq.bank.approve'
  and role_id <> '20000000-0000-4000-a000-0000000079c2';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000079' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.save(id uuid, iban text, active boolean default true) returns boolean language sql as $$
  select public.hq_save_bank_account(id, iban, 'Test Bankası', null, 'Motivera', active) $$;
create function pg_temp.pending() returns uuid language sql as $$
  select (public.hq_bank_changes() #>> '{0,id}')::uuid $$;
create function pg_temp.accounts() returns text language sql security definer as $$
  select coalesce(string_agg(right(iban, 4) || case when is_active then '' else ' off' end, ',' order by created_at), '')
  from private.bank_accounts $$;

set local role authenticated;
select pg_temp.as_user('c3');
select throws_ok($$ select public.hq_bank_changes() $$, '42501', null, 'no key, no requests');
select throws_ok($$ select public.hq_approve_bank_change(gen_random_uuid()) $$, '42501', null, 'no key, no approval');

select pg_temp.as_user('c1');
select is(pg_temp.save(null, 'TR330006100519786457841326'), true, 'a new account waits');
select is(pg_temp.accounts(), '', 'and is not an account yet');
select throws_ok($$ select public.hq_approve_bank_change(pg_temp.pending()) $$, '42501', null, 'managing is not approving');
select throws_ok($$ select pg_temp.save(null, 'TR330006100519786457841326') $$, '23505', null, 'one request per IBAN');

select pg_temp.as_user('c2');
select lives_ok($$ select public.hq_approve_bank_change(pg_temp.pending()) $$, 'a second person approves');
select is(pg_temp.accounts(), '1326', 'now it is an account');

select pg_temp.as_user('c1');
select is(pg_temp.save((public.hq_bank_accounts() #>> '{0,id}')::uuid, 'TR330006100519786457841326'), false,
  'the same IBAN saves at once');
select is(pg_temp.save((public.hq_bank_accounts() #>> '{0,id}')::uuid, 'TR960006100000000000000001'), true,
  'a changed IBAN waits');
select is(pg_temp.accounts(), '1326', 'firms still get the old one');
create temp table asked on commit drop as select pg_temp.pending() as id;
grant select on asked to authenticated;
select pg_temp.save((public.hq_bank_accounts() #>> '{0,id}')::uuid, 'TR690006100000000000000002', false);
select is(pg_temp.accounts(), '1326 off', 'closing does not wait, the IBAN does');
select pg_temp.as_user('c2');
select throws_ok($$ select public.hq_approve_bank_change((select id from asked)) $$, '55000', null,
  'a replaced request cannot be approved');
select lives_ok($$ select public.hq_approve_bank_change(pg_temp.pending()) $$, 'the newest can');
select is(pg_temp.accounts(), '0002 off', 'the IBAN moves and it stays closed');

select pg_temp.as_user('c1');
select pg_temp.save(null, 'TR960006100000000000000001');
select lives_ok($$ select public.hq_withdraw_bank_change(pg_temp.pending()) $$, 'a request can be taken back');
select is(jsonb_array_length(public.hq_bank_changes()), 0, 'and is gone');

-- One person with both keys: refused while someone else can approve.
reset role;
insert into public.hq_role_permissions (role_id, permission_key)
values ('20000000-0000-4000-a000-0000000079c1', 'hq.bank.approve');
set local role authenticated;
select pg_temp.save(null, 'TR960006100000000000000001');
select throws_ok($$ select public.hq_approve_bank_change(pg_temp.pending()) $$, '42501', null, 'not their own request');
reset role;
delete from public.hq_role_assignments where user_id = '00000000-0000-4000-a000-0000000079c2';
set local role authenticated;
select lives_ok($$ select public.hq_approve_bank_change(pg_temp.pending()) $$, 'alone, they may');
reset role;
select is((select self_approved from private.bank_account_changes where status = 'approved'
  and requested_by = '00000000-0000-4000-a000-0000000079c1' and decided_by = requested_by), true, 'and it is marked');

select * from finish();
rollback;
