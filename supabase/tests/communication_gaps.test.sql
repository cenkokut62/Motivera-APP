-- Announcement file, chat reactions and mentions, help articles.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000043a0', 'cg-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a1', 'cg-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a2', 'cg-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a3', 'cg-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000043b0', 'cg-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cg-test-a', '00000000-0000-4000-a000-0000000043a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'cg-test-a' and u.email in ('cg-gm@example.invalid', 'cg-mgr@example.invalid', 'cg-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'cg-test-b', '00000000-0000-4000-a000-0000000043b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('cg-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cg-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cg-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000043a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('cg-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000043a2', (select id from public.departments where tenant_id = pg_temp.tid('cg-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000043a1'),
  ('50000000-0000-4000-a000-0000000043a3', (select id from public.departments where tenant_id = pg_temp.tid('cg-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000043a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000043a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000043a1'),
  ('50000000-0000-4000-a000-0000000043a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000043a2'),
  ('50000000-0000-4000-a000-0000000043a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000043a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;





insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-0000000043a1', pg_temp.tid('cg-test-a'), 'Panel');
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid('cg-test-a'), '60000000-0000-4000-a000-0000000043a1', 'panel.access');
insert into public.role_assignments (tenant_id, user_id, role_id)
select pg_temp.tid('cg-test-a'), u.id, '60000000-0000-4000-a000-0000000043a1' from auth.users u
where u.email in ('cg-mgr@example.invalid', 'cg-staff@example.invalid');

create temp table ctx (chat uuid, note uuid);
grant all on ctx to public;
insert into ctx default values;

insert into private.push_tokens (user_id, token, platform)
values ('00000000-0000-4000-a000-0000000043a3', 'ExponentPushToken[cgtestcgtestcgtest0001]', 'ios');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a2');
update ctx set chat = public.chat_start(pg_temp.tid('cg-test-a'), array['00000000-0000-4000-a000-0000000043a3']::uuid[]);
select public.chat_send((select chat from ctx), '70000000-0000-4000-a000-000000004301', 'Merhaba @Burak Yıldız');
reset role;
select is((select count(*)::int from public.notifications where kind = 'chat_mention' and employee_id = pg_temp.emp('ST')), 1, 'the mentioned person is told');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a2');
select public.chat_send((select chat from ctx), '70000000-0000-4000-a000-000000004302', 'Bakar mısın', null, '[]',
  array['00000000-0000-4000-a000-0000000043a3']::uuid[]);
reset role;
select is((select count(*)::int from public.notifications where kind = 'chat_mention' and employee_id = pg_temp.emp('ST')), 2,
  'and by id, without the name in the text');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select lives_ok($$select public.chat_react('70000000-0000-4000-a000-000000004301', 'done')$$, 'a member reacts');
select is((select count from public.chat_reactions_of((select chat from ctx), '-infinity') where mine), 1, 'counted');
select public.chat_react('70000000-0000-4000-a000-000000004301', 'done');
select is((select count(*)::int from public.chat_reactions_of((select chat from ctx), '-infinity')), 0, 'again takes it back');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043b0');
select throws_ok($$select public.chat_react('70000000-0000-4000-a000-000000004301', 'done')$$, '42501', null, 'another firm cannot react');

-- help articles: everyone reads, only HQ support writes
select throws_ok($$insert into public.help_articles (title, body) values ('x', 'y')$$, '42501', null, 'a firm cannot write one');
reset role;
insert into public.help_articles (title, body) values ('İzin nasıl açılır', 'Taleplerim sayfasından.');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from public.help_articles where title = 'İzin nasıl açılır'), 1, 'staff read it');

-- announcement file
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
update ctx set note = public.save_announcement(pg_temp.tid('cg-test-a'), null, 'Yemek listesi', 'Ektedir.', 'all', null, null, false);
reset role;
insert into storage.objects (bucket_id, name) select 'announcement-files', pg_temp.tid('cg-test-a') || '/' || note || '/liste.pdf' from ctx;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000043b0');
select throws_ok($$select public.set_announcement_file((select note from ctx), null, null)$$, '42501', null, 'another firm cannot touch it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select lives_ok($$select public.set_announcement_file((select note from ctx), pg_temp.tid('cg-test-a') || '/' || (select note from ctx) || '/liste.pdf', 'Liste.pdf')$$, 'attached');
select is((select name from public.announcement_file((select note from ctx))), 'Liste.pdf', 'the manager opens it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from public.announcement_file((select note from ctx))), 0, 'a draft is not readable by staff');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select public.publish_announcement((select note from ctx));
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a3');
select is((select count(*)::int from public.announcement_file((select note from ctx))), 1, 'a recipient opens it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000043a0');
select throws_ok($$select public.set_announcement_file((select note from ctx), null, null)$$, '22023', null,
  'a published announcement keeps its file');
reset role;
select is((select count(*)::int from private.outbox where channel = 'push' and template = 'chat_mention'
  and tenant_id = pg_temp.tid('cg-test-a')), 0, 'a mention sends no push');

update private.chat_members set last_read_at = now() - interval '5 hours' where tenant_id = pg_temp.tid('cg-test-a');
update private.chat_messages set created_at = now() - interval '2 hours' where tenant_id = pg_temp.tid('cg-test-a');
select ok(private.run_chat_unread() > 0, 'unread for an hour sends a mail');
select is(private.run_chat_unread(), 0, 'once a day');

select * from finish();
rollback;
