-- Team chat: only the people in a conversation reach it. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(64);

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
  select id, tenant_id, k from public.roles, unnest(array['panel.access', 'audit.view', 'settings.edit', 'chat.groups']) k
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

-- Group management
reset role;
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, '00000000-0000-4000-a000-0000000056a1', r.id from public.roles r
  where r.tenant_id = pg_temp.tid('tc-test-a') and r.name = 'Ofis';
set local role authenticated;
select pg_temp.as_user('a1');
insert into c select 'team', public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a0',
  '00000000-0000-4000-a000-0000000056a2']::uuid[], 'Puantaj');
select throws_ok($$select public.chat_add(pg_temp.c('direct'), array['00000000-0000-4000-a000-0000000056a0']::uuid[])$$, '42501', null, 'nobody is added to a direct conversation');
select throws_ok($$select public.chat_set_about(pg_temp.c('direct'), 'x')$$, '42501', null, 'which has no group details');
select throws_ok($$select public.chat_set_admin(pg_temp.c('team'), '00000000-0000-4000-a000-0000000056a1', false)$$, '22023', null, 'the last admin does not step down');

select pg_temp.as_user('a2');
select throws_ok($$select public.chat_set_about(pg_temp.c('team'), 'x')$$, '42501', null, 'details are for admins at first');
select throws_ok($$select public.chat_set_rules(pg_temp.c('team'), true)$$, '42501', null, 'so are the permissions');
select throws_ok($$select public.chat_set_admin(pg_temp.c('team'), '00000000-0000-4000-a000-0000000056a2', true)$$, '42501', null, 'and admin rights');
select throws_ok($$select public.chat_delete_group(pg_temp.c('team'))$$, '42501', null, 'and deleting');

select pg_temp.as_user('a1');
select lives_ok($$select public.chat_set_rules(pg_temp.c('team'), true, false, null)$$, 'an admin changes the permissions');
select pg_temp.as_user('a2');
select lives_ok($$select public.chat_set_about(pg_temp.c('team'), 'Ay sonu puantajı')$$, 'then a member edits the details');
select throws_ok($$select public.chat_send(pg_temp.c('team'), gen_random_uuid(), 'x')$$, '22023', null, 'but only admins write');
select throws_ok($$select public.chat_add(pg_temp.c('team'), array['00000000-0000-4000-a000-0000000056a0']::uuid[])$$, '42501', null, 'and only admins add');

select pg_temp.as_user('b0');
select throws_ok($$select public.chat_set_about(pg_temp.c('team'), 'x')$$, '42501', null, 'another firm changes nothing');
select throws_ok($$select public.chat_set_rules(pg_temp.c('team'), false)$$, '42501', null, 'no permission');
select throws_ok($$select public.chat_set_photo(pg_temp.c('team'))$$, '42501', null, 'no photo');
select throws_ok($$select public.chat_delete_group(pg_temp.c('team'))$$, '42501', null, 'and no delete');

-- Group photo: two uploads, the second replaces the first
reset role;
insert into storage.objects (bucket_id, name, owner_id, metadata, created_at)
select 'chat-files', pg_temp.tid('tc-test-a') || '/' || pg_temp.c('team') || '/56000000-0000-4000-a000-0000000000e' || n || '.webp',
  '00000000-0000-4000-a000-0000000056a1', '{"mimetype": "image/webp", "size": 900}', now() - interval '2 days'
from unnest(array[1, 2]) n;
set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_set_photo(pg_temp.c('team'), pg_temp.tid('tc-test-a') || '/' || pg_temp.c('team') || '/56000000-0000-4000-a000-0000000000e1.webp');
select public.chat_set_photo(pg_temp.c('team'), pg_temp.tid('tc-test-a') || '/' || pg_temp.c('team') || '/56000000-0000-4000-a000-0000000000e2.webp');
select throws_ok($$select public.chat_set_photo(pg_temp.c('team'), 'baska/yol.webp')$$, '22023', null, 'only a photo uploaded to this group');
select pg_temp.as_user('a2');
select is((select count(*)::int from storage.objects where name like '%0000000000e2.webp'), 1, 'members see the photo');
reset role;
select is((select string_agg(right(name, 7), ',') from public.anonymized_tenant_files() where name like '%' || pg_temp.c('team') || '/%'),
  'e1.webp', 'the replaced photo goes, the one in use stays');

-- Mentions: the id decides, not the text
set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_send(pg_temp.c('team'), '56000000-0000-4000-a000-000000000009', '@biri bakar mısın', null, '[]',
  array['00000000-0000-4000-a000-0000000056a2', '00000000-0000-4000-a000-0000000056a3']::uuid[]);
reset role;
select is((select mentions from private.chat_messages where id = '56000000-0000-4000-a000-000000000009'),
  array['00000000-0000-4000-a000-0000000056a2']::uuid[], 'only members are mentioned');
set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_delete('56000000-0000-4000-a000-000000000009');
reset role;
select is((select mentions from private.chat_messages where id = '56000000-0000-4000-a000-000000000009'), null,
  'a deleted message forgets whom it mentioned');

-- Leaving hands the group on
set local role authenticated;
select pg_temp.as_user('a1');
select public.chat_remove(pg_temp.c('team'), '00000000-0000-4000-a000-0000000056a1');
select pg_temp.as_user('a2');
select ok((select manageable or exists (select 1 from jsonb_array_elements(members) m where (m ->> 'manager')::boolean)
  from public.chat_list(pg_temp.tid('tc-test-a')) where id = pg_temp.c('team')), 'somebody is admin after the last one leaves');
select pg_temp.as_user('a0');
select is((select count(*)::int from public.chat_list(pg_temp.tid('tc-test-a')) l, jsonb_array_elements(l.members) m
  where l.id = pg_temp.c('team') and (m ->> 'manager')::boolean), 1, 'exactly one');
reset role;
insert into c select 'heir', user_id from private.chat_members where conversation_id = pg_temp.c('team') and is_manager;
set local role authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.c('heir'), 'role', 'authenticated')::text, true);
select lives_ok($$select public.chat_delete_group(pg_temp.c('team'))$$, 'who may delete the group');
select is((select count(*)::int from public.chat_list(pg_temp.tid('tc-test-a')) where id = pg_temp.c('team')), 0, 'and it is gone');

-- Retention
update public.tenants set chat_retention_months = 6 where id = pg_temp.tid('tc-test-a');
reset role;
update private.chat_messages set created_at = now() - interval '7 months' where id = '56000000-0000-4000-a000-000000000001';
update private.chat_messages set created_at = now() - interval '5 months' where id = '56000000-0000-4000-a000-000000000003';
select private.chat_cleanup();
select is((select count(*)::int from private.chat_messages where id = '56000000-0000-4000-a000-000000000001'), 0, 'messages past the firm''s period are deleted');
select is((select count(*)::int from private.chat_messages where id = '56000000-0000-4000-a000-000000000003'), 1, 'younger ones stay');
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'chat-files';
select is((select count(*)::int from public.anonymized_tenant_files() where bucket_id = 'chat-files'), 3, 'files without a message are handed to the file job, a deleted group''s photos too');

-- Without chat.groups: direct conversations only.
reset role;
delete from public.role_permissions where tenant_id = pg_temp.tid('tc-test-a') and permission_key = 'chat.groups';
set local role authenticated;
select pg_temp.as_user('a1');
select throws_ok($$select public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a2']::uuid[], 'Yeni grup')$$, '42501', null, 'no group without chat.groups');
select lives_ok($$select public.chat_start(pg_temp.tid('tc-test-a'), array['00000000-0000-4000-a000-0000000056a2']::uuid[])$$, 'a direct conversation still opens');

select * from finish();
rollback;
