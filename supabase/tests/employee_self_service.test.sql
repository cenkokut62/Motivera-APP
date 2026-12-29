-- Employees read policies, late joiners read old announcements, own photo. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(47);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000061a0', 'ss-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a1', 'ss-ayse@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a2', 'ss-emre@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a3', 'ss-gone@example.invalid'),
  ('00000000-0000-4000-a000-0000000061b0', 'ss-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ss-test-a', '00000000-0000-4000-a000-0000000061a0');
select create_tenant_with_owner('Başka Firma', 'ss-test-b', '00000000-0000-4000-a000-0000000061b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ss-test-a' and u.email in ('ss-ayse@example.invalid', 'ss-emre@example.invalid', 'ss-gone@example.invalid');
create function pg_temp.tid(slug text) returns uuid language sql as $$ select id from public.tenants where tenants.slug = $1 $$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

insert into public.organizations (id, tenant_id, name) values
  ('50000000-0000-4000-a000-0000000061a1', pg_temp.tid('ss-test-a'), 'İstanbul Fabrika'),
  ('50000000-0000-4000-a000-0000000061a2', pg_temp.tid('ss-test-a'), 'Bursa Depo');
insert into public.departments (id, organization_id, name) values
  ('51000000-0000-4000-a000-0000000061a1', '50000000-0000-4000-a000-0000000061a1', 'Üretim'),
  ('51000000-0000-4000-a000-0000000061a2', '50000000-0000-4000-a000-0000000061a2', 'Lojistik');
insert into public.positions (id, department_id, name) values
  ('52000000-0000-4000-a000-0000000061a1', '51000000-0000-4000-a000-0000000061a1', 'Operatör'),
  ('52000000-0000-4000-a000-0000000061a2', '51000000-0000-4000-a000-0000000061a2', 'Depo Sorumlusu');
insert into public.roles (id, tenant_id, name) values
  ('54000000-0000-4000-a000-0000000061a1', pg_temp.tid('ss-test-a'), 'Finans');

-- Already here when the announcements go out.
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('5a000000-0000-4000-a000-0000000061a9', '52000000-0000-4000-a000-0000000061a1', '100', 'Kemal', 'Arslan', current_date - 400, 'indefinite');

create temp table ids (k text primary key, v uuid);
grant all on ids to public;

-- Announcements are published before Ayşe and Emre join ----------------------------------------------------
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
insert into ids select 'all', public.save_announcement(pg_temp.tid('ss-test-a'), null, 'Yemekhane saatleri', 'Öğle 12.00.', 'all', '{}'::uuid[], '{}'::uuid[], true, 'general',
  p_poll => '{"question":"Uygun mu?","options":["Evet","Hayır"]}');
insert into ids select 'org', public.save_announcement(pg_temp.tid('ss-test-a'), null, 'Bakım günü', 'Cuma.', 'all', '{}'::uuid[], '{}'::uuid[], false, 'general');
insert into ids select 'old', public.save_announcement(pg_temp.tid('ss-test-a'), null, 'Eski', 'Bitti.', 'all', '{}'::uuid[], '{}'::uuid[], false, 'general');
insert into ids select 'draft', public.save_announcement(pg_temp.tid('ss-test-a'), null, 'Taslak', 'Henüz yok.', 'all', '{}'::uuid[], '{}'::uuid[], false, 'general');
select public.publish_announcement((select v from ids where k = 'all'));
select public.publish_announcement((select v from ids where k = 'org'));
select public.publish_announcement((select v from ids where k = 'old'));
select public.archive_announcement((select v from ids where k = 'old'));
reset role;
-- Narrow one to Lojistik after publishing, as if it had been written for that department.
update public.announcements set audience = 'departments' where id = (select v from ids where k = 'org');
insert into public.announcement_targets (announcement_id, tenant_id, department_id)
values ((select v from ids where k = 'org'), pg_temp.tid('ss-test-a'), '51000000-0000-4000-a000-0000000061a2');

insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('53000000-0000-4000-a000-0000000061a1', '52000000-0000-4000-a000-0000000061a1', '101', 'Ayşe', 'Kaplan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000061a1'),
  ('53000000-0000-4000-a000-0000000061a2', '52000000-0000-4000-a000-0000000061a2', '102', 'Emre', 'Doğan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000061a2');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type, status, leave_date, leave_reason, user_id) values
  ('53000000-0000-4000-a000-0000000061a3', '52000000-0000-4000-a000-0000000061a2', '103', 'Can', 'Öz', current_date - 100, 'indefinite', 'left', current_date, '03', '00000000-0000-4000-a000-0000000061a3');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select set_eq($$select title from public.my_announcements(pg_temp.tid('ss-test-a'))$$, array['Yemekhane saatleri'],
  'a late joiner sees what is published and meant for them, not drafts, archived ones or other departments');
select ok((select read_at is null and acked_at is null from public.my_announcements(pg_temp.tid('ss-test-a'))), 'unread at first');
select is((select count(*)::int from public.notifications where kind = 'announcement'), 0, 'no notification for an old announcement');
select is((public.announcement_poll((select v from ids where k = 'all')) ->> 'can_vote')::boolean, true, 'the open poll can be answered');
select throws_ok(format('select * from public.open_announcement(%L)', (select v from ids where k = 'org')), '42501', null, 'not in the audience: closed');
select throws_ok(format('select * from public.open_announcement(%L)', (select v from ids where k = 'old')), '42501', null, 'archived: closed');
select throws_ok(format('select * from public.announcement_poll(%L)', (select v from ids where k = 'draft')), '42501', null, 'draft poll: closed');
select throws_ok(format('select public.ack_announcement(%L)', (select v from ids where k = 'org')), '42501', null, 'cannot confirm outside the audience');
select isnt((select read_at from public.open_announcement((select v from ids where k = 'all'))), null, 'opening marks it read');
select lives_ok(format('select public.vote_announcement(%L, array[1])', (select v from ids where k = 'all')), 'a late joiner votes');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a2');
select is((select count(*)::int from public.my_announcements(pg_temp.tid('ss-test-a'))), 2, 'the department announcement reaches its own late joiner');
select lives_ok(format('select public.ack_announcement(%L)', (select v from ids where k = 'all')), 'confirming without opening first works');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a3');
select is((select count(*)::int from public.my_announcements(pg_temp.tid('ss-test-a'))), 0, 'someone who left sees nothing');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061b0');
select is((select count(*)::int from public.my_announcements(pg_temp.tid('ss-test-a'))), 0, 'another firm sees nothing');
select throws_ok(format('select * from public.open_announcement(%L)', (select v from ids where k = 'all')), '42501', null, 'another firm cannot open it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
select is((select recipients || '/' || read || '/' || acked from public.list_announcements(pg_temp.tid('ss-test-a')) where title = 'Yemekhane saatleri'),
  '1/0/0', 'late readers stay out of the read rate');
select is((select string_agg(full_name || ':' || late || ':' || (read_at is not null), ',' order by full_name)
  from public.announcement_report((select v from ids where k = 'all')) where late), 'Ayşe Kaplan:true:true,Emre Doğan:true:true', 'the report sets them apart');
select is((select count(*)::int from public.announcement_report((select v from ids where k = 'org')) where late and read_at is null), 1,
  'a late joiner who has not opened it is listed too');
select is(public.remind_announcement((select v from ids where k = 'all')), 1, 'a reminder goes to the first recipients only');
reset role;
select is((select count(*)::int from public.notifications where kind like 'announcement%' and employee_id::text like '53000000%61a_'), 0,
  'no reminder for late joiners');

-- Policies ----------------------------------------------------------------------------------------------------
set local role authenticated;
insert into ids select 'pol', id from (select public.create_policy_from_template(pg_temp.tid('ss-test-a'), 'advance', 'Avans Yönetmeliği') as id) x;
reset role;
insert into ids select 'v1', id from public.policy_versions where policy_id = (select v from ids where k = 'pol');
insert into public.policy_parameters (tenant_id, policy_version_id, code, label, type, value, sort)
values (pg_temp.tid('ss-test-a'), (select v from ids where k = 'v1'), 'X-1', 'Karar rolü', 'role', '"54000000-0000-4000-a000-0000000061a1"', 99);
insert into public.policy_parameter_overrides (parameter_id, organization_id, tenant_id, value)
select id, '50000000-0000-4000-a000-0000000061a2', tenant_id, '45' from public.policy_parameters
where policy_version_id = (select v from ids where k = 'v1') and code = 'P-02';

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select is((select count(*)::int from public.my_policies(pg_temp.tid('ss-test-a'))), 0, 'a draft is not listed');
select throws_ok(format('select public.open_policy(%L)', (select v from ids where k = 'pol')), '42501', null, 'a draft cannot be opened');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
select is(public.publish_policy_version((select v from ids where k = 'v1')), 1, 'published');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select is((select data ->> 'policy_id' from public.notifications where kind = 'policy_published'), (select v::text from ids where k = 'pol'),
  'the employee is told, with the policy id');
select is((select count(*)::int from public.policies), 0, 'the tables stay closed without policies.view');
select is((select name || version from public.my_policies(pg_temp.tid('ss-test-a'))), 'Avans Yönetmeliği1', 'the published version is listed');
select is(jsonb_path_query_first(public.open_policy((select v from ids where k = 'pol')), '$.rules[*] ? (@.code == "P-02").value')::text, '90', 'the firm value');
select ok((select read_at is not null from public.notifications where kind = 'policy_published'), 'opening reads the notification');
select is(jsonb_path_query_first(public.open_policy((select v from ids where k = 'pol')), '$.rules[*] ? (@.code == "X-1").value') #>> '{}', 'Finans', 'a role shows its name');
select throws_ok(format('select public.ack_policy(%L, 1)', (select v from ids where k = 'pol')), '22023', null, 'no confirmation asked');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a2');
select is(jsonb_path_query_first(public.open_policy((select v from ids where k = 'pol')), '$.rules[*] ? (@.code == "P-02").value')::text, '45', 'the value of the own organization');

select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
update public.policies set require_ack = true where id = (select v from ids where k = 'pol');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select throws_ok(format('select public.ack_policy(%L, 2)', (select v from ids where k = 'pol')), '55000', null, 'a wrong version is refused');
select throws_ok(format('select public.ack_policy(%L, null)', (select v from ids where k = 'pol')), '55000', null, 'no version is refused');
select lives_ok(format('select public.ack_policy(%L, 1)', (select v from ids where k = 'pol')), 'confirmed');
select isnt((select acked_at from public.my_policies(pg_temp.tid('ss-test-a'))), null, 'the list shows it');
select throws_ok(format('select * from public.policy_ack_report(%L)', (select v from ids where k = 'pol')), '42501', null, 'an employee cannot read the report');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
select is((select count(*)::int from public.policy_ack_report((select v from ids where k = 'pol')) where acked_at is not null), 1, 'the manager sees who confirmed');
select public.publish_policy_version(public.create_policy_draft((select v from ids where k = 'pol')));
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select is((select acked_at from public.my_policies(pg_temp.tid('ss-test-a'))), null, 'a new version asks again');
select throws_ok(format('select public.ack_policy(%L, 1)', (select v from ids where k = 'pol')), '55000', null, 'the old version cannot be confirmed any more');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061b0');
select throws_ok(format('select public.open_policy(%L)', (select v from ids where k = 'pol')), '42501', null, 'another firm cannot open it');
select is((select count(*)::int from public.policy_acks), 0, 'another firm reads no confirmations');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a0');
update public.policies set employee_visible = false where id = (select v from ids where k = 'pol');
select pg_temp.as_user('00000000-0000-4000-a000-0000000061a1');
select throws_ok(format('select public.open_policy(%L)', (select v from ids where k = 'pol')), '42501', null, 'a closed policy cannot be opened');

-- Own photo ----------------------------------------------------------------------------------------------------
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', '%s/53000000-0000-4000-a000-0000000061a1.jpg')$$, pg_temp.tid('ss-test-a')),
  'the own photo can be uploaded');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('avatars', '%s/53000000-0000-4000-a000-0000000061a2.jpg')$$, pg_temp.tid('ss-test-a')),
  '42501', null, 'a colleague''s photo cannot');
select lives_ok(format($$select public.set_my_avatar('53000000-0000-4000-a000-0000000061a1', '%s/53000000-0000-4000-a000-0000000061a1.jpg')$$, pg_temp.tid('ss-test-a')),
  'the card points at it');
select throws_ok(format($$select public.set_my_avatar('53000000-0000-4000-a000-0000000061a1', '%s/53000000-0000-4000-a000-0000000061a2.jpg')$$, pg_temp.tid('ss-test-a')),
  '22023', null, 'the own card cannot point at a colleague''s file');
select throws_ok($$select public.set_my_avatar('53000000-0000-4000-a000-0000000061a2', null)$$, '42501', null, 'a colleague''s photo cannot be removed');

reset role;
select * from finish();
rollback;
