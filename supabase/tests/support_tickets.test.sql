-- Support tickets: who sees them, assignment, internal notes, e-mail. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(54);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000057a0', 'st-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000057a1', 'st-ik@example.invalid'),
  ('00000000-0000-4000-a000-0000000057a2', 'st-finans@example.invalid'),
  ('00000000-0000-4000-a000-0000000057b0', 'st-owner-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000057c0', 'st-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000057c1', 'st-hq-one@example.invalid'),
  ('00000000-0000-4000-a000-0000000057c2', 'st-hq-two@example.invalid'),
  ('00000000-0000-4000-a000-0000000057c3', 'st-hq-view@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'st-test-a', '00000000-0000-4000-a000-0000000057a0');
select create_tenant_with_owner('Başka Firma', 'st-test-b', '00000000-0000-4000-a000-0000000057b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.tid('st-test-a'), u.id from auth.users u where u.email in ('st-ik@example.invalid', 'st-finans@example.invalid');
insert into public.roles (tenant_id, name) values (pg_temp.tid('st-test-a'), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'panel.access' from public.roles where tenant_id = pg_temp.tid('st-test-a') and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u::uuid, r.id from public.roles r,
    unnest(array['00000000-0000-4000-a000-0000000057a1', '00000000-0000-4000-a000-0000000057a2']) u
  where r.tenant_id = pg_temp.tid('st-test-a') and r.name = 'Ofis';

-- Only the people of this test may be assigned.
delete from public.hq_role_permissions where permission_key = 'hq.support.manage';
insert into public.hq_staff (user_id) select id from auth.users where email like 'st-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000057c1', 'Destek deneme'), ('20000000-0000-4000-a000-0000000057c3', 'Destek izleme deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000057c1', 'hq.support.manage'), ('20000000-0000-4000-a000-0000000057c3', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000057c3', '20000000-0000-4000-a000-0000000057c3');

create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000057' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.t(n int) returns uuid language sql as $$ select ('57000000-0000-4000-a000-00000000000' || n)::uuid $$;
create function pg_temp.assignee(n int) returns uuid language sql security definer as $$
  select assignee_id from private.support_tickets where id = ('57000000-0000-4000-a000-00000000000' || n)::uuid
$$;
create function pg_temp.mails(p_template text, uid text) returns int language sql security definer as $$
  select count(*)::int from private.outbox where template = p_template and status = 'pending'
    and recipient ->> 'user_id' = '00000000-0000-4000-a000-0000000057' || uid
$$;
create function pg_temp.events(p_topic text, p_type text) returns int language sql security definer as $$
  select count(*)::int from realtime.messages where topic = p_topic and payload ->> 'type' = p_type
    and payload ->> 'ticket' like '57000000-%' -- the live team has events of its own
$$;

set local role authenticated;

-- Opening, nobody to assign to
select pg_temp.as_user('a1');
select throws_ok($$select public.support_open(pg_temp.t(1), pg_temp.tid('st-test-a'), 'problem', 'normal', 'ab', 'x')$$, '22023', null, 'a ticket needs a subject');
select throws_ok($$select public.support_open(pg_temp.t(1), pg_temp.tid('st-test-b'), 'problem', 'normal', 'Konu', 'x')$$, '42501', null, 'not for another firm');
select lives_ok($$select public.support_open(pg_temp.t(1), pg_temp.tid('st-test-a'), 'problem', 'high', 'İzin bakiyesi yanlış', 'Bakiye sıfır görünüyor')$$, 'a panel user opens a ticket');
select public.support_open(pg_temp.t(1), pg_temp.tid('st-test-a'), 'problem', 'high', 'İzin bakiyesi yanlış', 'Bakiye sıfır görünüyor');
select is((select count(*)::int from public.support_list(pg_temp.tid('st-test-a'))), 1, 'a repeated request opens one ticket');
select is(pg_temp.assignee(1), null, 'without support staff it stays unassigned');

-- Assignment
reset role;
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000057c1', '20000000-0000-4000-a000-0000000057c1'),
  ('00000000-0000-4000-a000-0000000057c2', '20000000-0000-4000-a000-0000000057c1');
set local role authenticated;
select pg_temp.as_user('a1');
select public.support_send(pg_temp.t(1), false, '57000000-0000-4000-b000-000000000001', 'Ek bilgi');
select isnt(pg_temp.assignee(1), null, 'the next message finds somebody');
select public.support_open(pg_temp.t(2), pg_temp.tid('st-test-a'), 'question', 'normal', 'Rapor sorusu', 'Nasıl alırım');
select isnt(pg_temp.assignee(2), pg_temp.assignee(1), 'the second ticket goes to the other person');
select is(pg_temp.mails('support_assigned', 'c1') + pg_temp.mails('support_assigned', 'c2'), 2, 'each is told by e-mail');

-- Who sees it in the firm
select pg_temp.as_user('a2');
select is((select count(*)::int from public.support_list(pg_temp.tid('st-test-a'))), 0, 'a colleague has no ticket in the list');
select throws_ok($$select * from public.support_messages_of(pg_temp.t(1), false)$$, '42501', null, 'nor reads it');
select throws_ok($$select public.support_send(pg_temp.t(1), false, gen_random_uuid(), 'x')$$, '42501', null, 'nor writes to it');
select throws_ok($$select 1 from private.support_messages$$, '42501', null, 'the table itself is closed');
select pg_temp.as_user('a0');
select is((select count(*)::int from public.support_list(pg_temp.tid('st-test-a'))), 2, 'the owner sees every ticket of the firm');
select pg_temp.as_user('b0');
select throws_ok($$select * from public.support_list(pg_temp.tid('st-test-a'))$$, '42501', null, 'another firm has no list');
select throws_ok($$select * from public.support_messages_of(pg_temp.t(1), false)$$, '42501', null, 'and no messages');
select throws_ok($$select public.support_set_status(pg_temp.t(1), false, 'resolved')$$, '42501', null, 'and changes nothing');

-- The team
select throws_ok($$select * from public.support_list()$$, '42501', null, 'a firm does not get the list of the team');
select pg_temp.as_user('a1');
select throws_ok($$select * from public.support_messages_of(pg_temp.t(1), true)$$, '42501', null, 'nor the view of the team on its own ticket');
select throws_ok($$select * from public.hq_support_staff()$$, '42501', null, 'nor the names of the team');
select pg_temp.as_user('c0', 'aal2');
select throws_ok($$select * from public.support_list()$$, '42501', null, 'HQ without the permission sees nothing');
select pg_temp.as_user('c1', 'aal1');
select throws_ok($$select * from public.support_list()$$, '42501', null, 'nor without the second factor');
select pg_temp.as_user('c3', 'aal2');
select is((select count(*)::int from public.support_list() where tenant_id = pg_temp.tid('st-test-a')), 2, 'hq.support.view reads');
select throws_ok($$select public.support_send(pg_temp.t(1), true, gen_random_uuid(), 'x')$$, '42501', null, 'but does not answer');
select throws_ok($$select public.hq_support_assign(pg_temp.t(1), '00000000-0000-4000-a000-0000000057c1')$$, '42501', null, 'nor assign');

-- An answer
select pg_temp.as_user('c1', 'aal2');
select is((select unread from public.support_list() where id = pg_temp.t(1)), 2, 'the messages of the firm are unread');
select public.support_send(pg_temp.t(1), true, '57000000-0000-4000-b000-000000000002', 'Bakıyoruz');
select public.support_send(pg_temp.t(1), true, '57000000-0000-4000-b000-000000000003', 'Düzelttik');
select is((select status from public.support_list() where id = pg_temp.t(1)), 'waiting', 'an answer waits for the firm');
select is(pg_temp.mails('support_reply', 'a1'), 1, 'two unread answers are one e-mail');
select throws_ok($$select public.hq_support_assign(pg_temp.t(1), '00000000-0000-4000-a000-0000000057c3')$$, '22023', null, 'only somebody who may answer is assigned');

-- Internal notes
select public.support_send(pg_temp.t(1), true, '57000000-0000-4000-b000-000000000004', 'Gizli not', true);
select pg_temp.as_user('a1');
select is((select unread from public.support_list(pg_temp.tid('st-test-a')) where id = pg_temp.t(1)), 2, 'an internal note is not counted for the firm');
select is((select last ->> 'body' from public.support_list(pg_temp.tid('st-test-a')) where id = pg_temp.t(1)), 'Düzelttik', 'nor previewed');
select is((select count(*)::int from public.support_messages_of(pg_temp.t(1), false) where internal or event <> 'auto'), 0, 'nor listed, like the assignment');
select is((select count(*)::int from public.support_messages_of(pg_temp.t(1), false) where hq and author_name is not null), 0, 'the firm sees no names of the team');
select is((select count(*)::int from public.support_list(pg_temp.tid('st-test-a')) where assignee_id is not null or assignee_name is not null or waiting_since is not null), 0, 'nor who has the ticket');
select is(pg_temp.events('tenant:' || pg_temp.tid('st-test-a') || ':support:00000000-0000-4000-a000-0000000057a1', 'message'), 5, 'the firm hears of two tickets, one message and two answers, not of the note');
select is(pg_temp.events('hq:support', 'message'), 6, 'the team hears of the note too');
select throws_ok($$select public.support_send(pg_temp.t(1), false, gen_random_uuid(), 'x', true)$$, '42501', null, 'the firm writes no internal notes');

-- Reading drops the waiting e-mail
select public.support_mark_read(pg_temp.t(1), false, now() + interval '1 hour');
select is((select unread from public.support_list(pg_temp.tid('st-test-a')) where id = pg_temp.t(1)), 0, 'reading clears the count');
select is(pg_temp.mails('support_reply', 'a1'), 0, 'and the waiting e-mail');

-- Status
select lives_ok($$select public.support_set_status(pg_temp.t(1), false, 'resolved')$$, 'the firm says it is solved');
select throws_ok($$select public.support_set_status(pg_temp.t(1), false, 'closed')$$, '42501', null, 'only the team closes');
select lives_ok($$select public.support_rate(pg_temp.t(1), 5)$$, 'the opener rates a solved ticket');
select public.support_send(pg_temp.t(1), false, '57000000-0000-4000-b000-000000000005', 'Yine oldu');
select is((select status from public.support_list(pg_temp.tid('st-test-a')) where id = pg_temp.t(1)), 'open', 'a new message opens it again');
select pg_temp.as_user('c1', 'aal2');
select public.support_set_status(pg_temp.t(1), true, 'closed');
select pg_temp.as_user('a1');
select throws_ok($$select public.support_send(pg_temp.t(1), false, gen_random_uuid(), 'x')$$, '22023', null, 'nobody writes to a closed ticket');

-- Files
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('support-files',
  pg_temp.tid('st-test-a') || '/' || pg_temp.t(2) || '/57000000-0000-4000-c000-000000000001.pdf',
  '00000000-0000-4000-a000-0000000057a1', '{"mimetype": "application/pdf", "size": 10}');
select public.support_send(pg_temp.t(2), false, '57000000-0000-4000-b000-000000000006', null, false, jsonb_build_array(jsonb_build_object(
  'path', pg_temp.tid('st-test-a') || '/' || pg_temp.t(2) || '/57000000-0000-4000-c000-000000000001.pdf', 'name', 'ekran.pdf')));
select pg_temp.as_user('a2');
select is((select count(*)::int from storage.objects where bucket_id = 'support-files'), 0, 'a colleague does not open the file');
select throws_ok($$insert into storage.objects (bucket_id, name, owner_id) values ('support-files',
  pg_temp.tid('st-test-a') || '/' || pg_temp.t(2) || '/57000000-0000-4000-c000-000000000009.pdf', '00000000-0000-4000-a000-0000000057a2')$$, '42501', null, 'nor adds one');
select pg_temp.as_user('c1', 'aal2');
select is((select count(*)::int from storage.objects where bucket_id = 'support-files'), 1, 'the team opens it');
insert into storage.objects (bucket_id, name, owner_id, metadata) values ('support-files',
  pg_temp.tid('st-test-a') || '/' || pg_temp.t(2) || '/57000000-0000-4000-c000-000000000002.pdf',
  '00000000-0000-4000-a000-0000000057c1', '{"mimetype": "application/pdf", "size": 10}');
select public.support_send(pg_temp.t(2), true, '57000000-0000-4000-b000-000000000007', null, true, jsonb_build_array(jsonb_build_object(
  'path', pg_temp.tid('st-test-a') || '/' || pg_temp.t(2) || '/57000000-0000-4000-c000-000000000002.pdf', 'name', 'ic.pdf')));
select pg_temp.as_user('a1');
select is((select count(*)::int from storage.objects where bucket_id = 'support-files'), 1, 'the file of an internal note does not open for the firm');

-- Realtime topics
select ok(private.can_join_support_topic('tenant:' || pg_temp.tid('st-test-a') || ':support:00000000-0000-4000-a000-0000000057a1')
  and not private.can_join_support_topic('tenant:' || pg_temp.tid('st-test-a') || ':support:00000000-0000-4000-a000-0000000057a0')
  and not private.can_join_support_topic('hq:support'), 'the firm listens to its own events only');

-- A locked firm: the owner still gets in and still gets e-mail
reset role;
update public.tenants set status = 'locked' where id = pg_temp.tid('st-test-a');
set local role authenticated;
select pg_temp.as_user('a1');
select throws_ok($$select * from public.support_list(pg_temp.tid('st-test-a'))$$, '42501', null, 'a locked firm closes for its users');
select pg_temp.as_user('a0');
select lives_ok($$select public.support_open(pg_temp.t(3), pg_temp.tid('st-test-a'), 'billing', 'urgent', 'Hesap kilitli', 'Ödemeyi yaptık')$$, 'the owner of a locked firm opens a ticket');
select pg_temp.as_user('c2', 'aal2');
select public.support_send(pg_temp.t(2), true, gen_random_uuid(), 'Yanıt');
reset role;
update private.outbox set next_attempt_at = now() where template like 'support%';
select is((select count(*)::int from public.claim_outbox(100) where template = 'support_reply' and to_email = 'st-owner-a@example.invalid'), 1,
  'an answer goes to the owner when the opener is locked out');

-- Losing the role, and the file job
delete from public.hq_role_assignments where user_id in ('00000000-0000-4000-a000-0000000057c1', '00000000-0000-4000-a000-0000000057c2');
set local role authenticated;
select pg_temp.as_user('c3', 'aal2');
select is((select count(*)::int from public.support_list() where tenant_id = pg_temp.tid('st-test-a') and assignee_id is not null), 0, 'somebody who may no longer answer has no tickets');
reset role;
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'support-files';
delete from private.support_tickets where id = pg_temp.t(2);
select is((select count(*)::int from public.anonymized_tenant_files() where bucket_id = 'support-files'), 2, 'files of deleted tickets are handed to the file job');

-- Anonymization takes the tickets along
insert into public.hq_role_permissions values ('20000000-0000-4000-a000-0000000057c3', 'hq.tenants.manage');
update public.tenants set status = 'anonymization_ready' where id = pg_temp.tid('st-test-a');
set local role authenticated;
select pg_temp.as_user('c3', 'aal2');
select public.hq_anonymize_tenant(pg_temp.tid('st-test-a'), 'Deneme Gıda', 'Test');
reset role;
select is((select count(*)::int from private.support_tickets where id in (pg_temp.t(1), pg_temp.t(3)))
  + (select count(*)::int from private.support_messages where tenant_id = pg_temp.tid('st-test-a'))
  + (select count(*)::int from private.outbox where tenant_id = pg_temp.tid('st-test-a')), 0, 'anonymization deletes tickets, messages and waiting e-mail');

select * from finish();
rollback;
