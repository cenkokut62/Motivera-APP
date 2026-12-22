-- Team chat: only the people in a conversation reach it. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000056a0', 'tc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000056a1', 'tc-ik@example.invalid'),
  ('00000000-0000-4000-a000-0000000056a2', 'tc-finans@example.invalid'),
  ('00000000-0000-4000-a000-0000000056a3', 'tc-mobil@example.invalid'),
  ('00000000-0000-4000-a000-0000000056b0', 'tc-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'tc-test-a', '00000000-0000-4000-a000-0000000056a0');
select create_tenant_with_owner('Başka Firma', 'tc-test-b', '00000000-0000-4000-a000-0000000056b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.tid('tc-test-a'), u.id from auth.users u
where u.email in ('tc-ik@example.invalid', 'tc-finans@example.invalid', 'tc-mobil@example.invalid');
insert into public.roles (tenant_id, name) values (pg_temp.tid('tc-test-a'), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, k from public.roles, unnest(array['panel.access', 'audit.view', 'settings.edit']) k
  where tenant_id = pg_temp.tid('tc-test-a') and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u::uuid, r.id from public.roles r,
    unnest(array['00000000-0000-4000-a000-0000000056a1', '00000000-0000-4000-a000-0000000056a2']) u
  where r.tenant_id = pg_temp.tid('tc-test-a') and r.name = 'Ofis';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000056' || uid,
    'role', 'authenticated')::text, true)
$$;
create temp table c (k text primary key, id uuid);
grant all on c to authenticated;
create function pg_temp.c(k text) returns uuid language sql as $$ select id from c where c.k = $1 $$;

set local role authenticated;

-- Direct conversation
select pg_temp.as_user('a1');
insert into c select 'direct', public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a2']::uuid[]);
select is((select count(*)::int from public.chat_people(pg_temp.tid('tc-test-a'))), 3, 'the owner and two panel users can be written to, not the mobile-only person');
select throws_ok($$select public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a3']::uuid[])$$, '22023', null, 'no conversation with somebody without panel access');
select throws_ok($$select public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056b0']::uuid[])$$, '22023', null, 'nor with another firm');
select throws_ok($$select public.chat_send(pg_temp.c('direct'), gen_random_uuid(), '  ')$$, '22023', null, 'an empty message is refused');
select lives_ok($$select public.chat_send(pg_temp.c('direct'), '56000000-0000-4000-a000-000000000001', 'İzin listesi hazır')$$, 'a message is sent');
select public.chat_send(pg_temp.c('direct'), '56000000-0000-4000-a000-000000000001', 'İzin listesi hazır');
select is((select count(*)::int from public.chat_messages_of(pg_temp.c('direct'))), 1, 'a repeated request does not send twice');
select is((select unread from public.chat_list(pg_temp.tid('tc-test-a'))), 0, 'own messages are not unread');

select pg_temp.as_user('a2');
select is(public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a1']::uuid[]), pg_temp.c('direct'), 'two people share one conversation');
select is((select unread from public.chat_list(pg_temp.tid('tc-test-a'))), 1, 'the other person has one unread message');
select public.chat_mark_read(pg_temp.c('direct'), (select created_at from public.chat_messages_of(pg_temp.c('direct'))));
select is((select unread from public.chat_list(pg_temp.tid('tc-test-a'))), 0, 'and none after reading');
select is((select count(*)::int from public.chat_search(pg_temp.tid('tc-test-a'), 'izin LİSTESİ')), 1, 'search follows Turkish capitals');
select throws_ok($$select public.chat_edit('56000000-0000-4000-a000-000000000001', 'x')$$, '42501', null, 'only the author edits');
select throws_ok($$select public.chat_delete('56000000-0000-4000-a000-000000000001')$$, '42501', null, 'only the author deletes');

-- Nobody else: the owner, a mobile-only person, another firm
select pg_temp.as_user('a0');
select throws_ok($$select * from public.chat_messages_of(pg_temp.c('direct'))$$, '42501', null, 'the firm owner cannot read a conversation of others');
select throws_ok($$select public.chat_send(pg_temp.c('direct'), gen_random_uuid(), 'x')$$, '42501', null, 'nor write to it');
select throws_ok($$select public.chat_remove(pg_temp.c('direct'), '00000000-0000-4000-a000-0000000056a1')$$, '42501', null, 'nor change it');
select is((select count(*)::int from public.chat_list(pg_temp.tid('tc-test-a'))) + (select count(*)::int from public.chat_search(pg_temp.tid('tc-test-a'), 'izin')), 0, 'nor find it');
select throws_ok($$select 1 from private.chat_messages$$, '42501', null, 'the table itself is closed');
select is((select count(*)::int from public.audit_log where table_name like 'chat%'), 0, 'the audit log says nothing about conversations');
select pg_temp.as_user('a3');
select throws_ok($$select * from public.chat_list(pg_temp.tid('tc-test-a'))$$, '42501', null, 'chat needs panel access');
select pg_temp.as_user('b0');
select throws_ok($$select * from public.chat_list(pg_temp.tid('tc-test-a'))$$, '42501', null, 'another firm has no list');
select throws_ok($$select * from public.chat_messages_of(pg_temp.c('direct'))$$, '42501', null, 'and no messages');

-- Files
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'chat-files', pg_temp.tid('tc-test-a') || '/' || pg_temp.c('direct') || '/56000000-0000-4000-a000-0000000000f1.pdf',
  '00000000-0000-4000-a000-0000000056a1', '{"mimetype": "application/pdf", "size": 1200}';
set local role authenticated;
select pg_temp.as_user('a2');
select throws_ok($$select public.chat_send(pg_temp.c('direct'), gen_random_uuid(), null, null, jsonb_build_array(jsonb_build_object('name', 'x.pdf',
  'path', pg_temp.tid('tc-test-a') || '/' || pg_temp.c('direct') || '/56000000-0000-4000-a000-0000000000f1.pdf')))$$, '22023', null, 'somebody else''s upload cannot be attached');
select pg_temp.as_user('a1');
select public.chat_send(pg_temp.c('direct'), '56000000-0000-4000-a000-000000000002', null, null, jsonb_build_array(jsonb_build_object('name', 'liste.pdf',
  'path', pg_temp.tid('tc-test-a') || '/' || pg_temp.c('direct') || '/56000000-0000-4000-a000-0000000000f1.pdf')));
select pg_temp.as_user('a2');
select is((select count(*)::int from storage.objects where bucket_id = 'chat-files'), 1, 'the other person opens the file');
select pg_temp.as_user('a0');
select is((select count(*)::int from storage.objects where bucket_id = 'chat-files'), 0, 'the owner does not');
select pg_temp.as_user('a1');
select public.chat_delete('56000000-0000-4000-a000-000000000002');
select ok((select deleted and body is null and files is null from public.chat_messages_of(pg_temp.c('direct')) limit 1), 'a deleted message keeps no content');
select pg_temp.as_user('a2');
select is((select count(*)::int from storage.objects where bucket_id = 'chat-files'), 0, 'and its file no longer opens');

-- Group
select pg_temp.as_user('a1');
insert into c select 'group', public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a0']::uuid[], 'Bordro');
select public.chat_send(pg_temp.c('group'), '56000000-0000-4000-a000-000000000003', 'Eski konu');
select public.chat_add(pg_temp.c('group'), array['00000000-0000-4000-a000-0000000056a2']::uuid[]);
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_messages_of(pg_temp.c('group')) where body = 'Eski konu'), 0, 'a new member does not see what was written before');
select throws_ok($$select public.chat_rename(pg_temp.c('group'), 'Yeni ad')$$, '42501', null, 'a member does not manage the group');
select lives_ok($$select public.chat_remove(pg_temp.c('group'), '00000000-0000-4000-a000-0000000056a2')$$, 'but may leave');
select throws_ok($$select * from public.chat_messages_of(pg_temp.c('group'))$$, '42501', null, 'and then reads nothing more');

-- Losing panel access
reset role;
delete from public.role_assignments where user_id = '00000000-0000-4000-a000-0000000056a1';
set local role authenticated;
select pg_temp.as_user('a1');
select throws_ok($$select * from public.chat_messages_of(pg_temp.c('group'))$$, '42501', null, 'without panel access the conversations close');
select pg_temp.as_user('a0');
select lives_ok($$select public.chat_rename(pg_temp.c('group'), 'Bordro 2027')$$, 'a group without a manager is managed by its members');
select pg_temp.as_user('a2');
select throws_ok($$select public.chat_send(pg_temp.c('direct'), gen_random_uuid(), 'x')$$, '22023', null, 'nobody is left to read a direct message');
select ok(private.can_join_chat_topic('tenant:' || pg_temp.tid('tc-test-a') || ':chat:00000000-0000-4000-a000-0000000056a2')
  and not private.can_join_chat_topic('tenant:' || pg_temp.tid('tc-test-a') || ':chat:00000000-0000-4000-a000-0000000056a0'), 'people listen to their own events only');

-- Retention
update public.tenants set chat_retention_months = 6 where id = pg_temp.tid('tc-test-a');
reset role;
update private.chat_messages set created_at = now() - interval '7 months' where id = '56000000-0000-4000-a000-000000000001';
update private.chat_messages set created_at = now() - interval '5 months' where id = '56000000-0000-4000-a000-000000000003';
select private.chat_cleanup();
select is((select count(*)::int from private.chat_messages where id = '56000000-0000-4000-a000-000000000001'), 0, 'messages past the firm''s period are deleted');
select is((select count(*)::int from private.chat_messages where id = '56000000-0000-4000-a000-000000000003'), 1, 'younger ones stay');
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'chat-files';
select is((select count(*)::int from public.anonymized_tenant_files() where bucket_id = 'chat-files'), 1, 'files without a message are handed to the file job');

select * from finish();
rollback;
