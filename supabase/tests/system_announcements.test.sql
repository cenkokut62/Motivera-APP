-- Announcements from HQ to firms: who writes, which firm sees them, reading. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-4000-a000-0000000086a1', 'sa-owner1@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086a2', 'sa-owner2@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086a3', 'sa-nobody@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086c1', 'sa-hq-view@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086c2', 'sa-hq-all@example.invalid', now());
insert into public.hq_staff (user_id) select id from auth.users where email like 'sa-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000086c1', 'Duyuru görmeyen'), ('20000000-0000-4000-a000-0000000086c2', 'Duyuru yazan');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000086c1', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000086c2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000086c2', 'hq.announcements.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000086c1', '20000000-0000-4000-a000-0000000086c1'),
  ('00000000-0000-4000-a000-0000000086c2', '20000000-0000-4000-a000-0000000086c2');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', case when uid = '' then '' else jsonb_build_object('sub',
    '00000000-0000-4000-a000-0000000086' || uid, 'role', 'authenticated',
    'aal', case when uid like 'c%' then 'aal2' else 'aal1' end)::text end, true)
$$;
create function pg_temp.tid(s text) returns uuid language sql security definer as $$ select id from public.tenants where slug = s $$;
create function pg_temp.aid(n int) returns uuid language sql as $$ select ('30000000-0000-4000-a000-00000000860' || n)::uuid $$;
create function pg_temp.save(n int, title text, firms uuid[], publish boolean, until timestamptz default null, kind text default 'feature')
returns void language sql as $$
  select public.hq_save_system_announcement(pg_temp.aid(n), kind, title, 'Metin', until, firms, publish)
$$;
-- Only the rows of this test: real announcements may exist.
create function pg_temp.news(firm text) returns text language sql as $$
  select coalesce(string_agg(n.title || case when n.important then '!' else '' end || case when n.seen then ' okundu' else '' end, ', ' order by n.title), '')
  from public.system_news(pg_temp.tid(firm)) n where n.id::text like '30000000-0000-4000-a000-0000000086%'
$$;

select public.create_tenant_with_owner('Duyuru Bir', 'sa-one', '00000000-0000-4000-a000-0000000086a1');
select public.create_tenant_with_owner('Duyuru İki', 'sa-two', '00000000-0000-4000-a000-0000000086a2');
update public.tenants set created_at = now() - interval '5 days' where slug in ('sa-one', 'sa-two');

set local role authenticated;
select pg_temp.as_user('c1');
select throws_ok($$ select public.hq_system_announcements() $$, '42501', null, 'HQ without the permission cannot list');
select throws_ok($$ select pg_temp.save(1, 'A', null, true) $$, '42501', null, 'HQ without the permission cannot write');
select throws_ok($$ select public.hq_delete_system_announcement(pg_temp.aid(1)) $$, '42501', null, 'HQ without the permission cannot delete');
select pg_temp.as_user('a1');
select throws_ok($$ select pg_temp.save(1, 'A', null, true) $$, '42501', null, 'a firm owner cannot write');
select throws_ok($$ select * from private.system_announcements $$, '42501', null, 'the table is closed to people');

select pg_temp.as_user('c2');
select throws_ok($$ select pg_temp.save(1, ' ', null, true) $$, '23514', null, 'a title is needed');
select throws_ok($$ select pg_temp.save(1, 'A', null, true, null, 'reklam') $$, '23514', null, 'only known kinds');
select throws_ok($$ select pg_temp.save(1, 'A', '{}', true) $$, '22023', null, 'chosen firms cannot be empty');
select throws_ok($$ select pg_temp.save(1, 'A', array[gen_random_uuid()], true) $$, '22023', null, 'an unknown firm is refused');
select pg_temp.save(1, 'Herkese', null, true);
select pg_temp.save(2, 'Birinciye', array[pg_temp.tid('sa-one'), pg_temp.tid('sa-one')], true);
select pg_temp.save(3, 'Taslak', null, false);
select pg_temp.save(4, 'Bakım', null, true, now() + interval '1 day', 'maintenance');
select pg_temp.as_user('a1');
select is(pg_temp.news('sa-one'), 'Bakım!, Birinciye, Herkese', 'the firm sees its own and the general ones, no draft');
select throws_ok($$ select * from public.system_news(pg_temp.tid('sa-two')) $$, '42501', null, 'not through another firm');
select pg_temp.as_user('a2');
select is(pg_temp.news('sa-two'), 'Bakım!, Herkese', 'another firm does not see the chosen one');
select lives_ok($$ select public.read_system_news(pg_temp.tid('sa-two'), array[pg_temp.aid(1), pg_temp.aid(2)]) $$, 'reading');
select is(pg_temp.news('sa-two'), 'Bakım!, Herkese okundu', 'read ones are not new any more');
select throws_ok($$ select public.read_system_news(pg_temp.tid('sa-one'), array[pg_temp.aid(2)]) $$, '42501', null, 'cannot read for another firm');
select pg_temp.as_user('a1');
select is(pg_temp.news('sa-one'), 'Bakım!, Birinciye, Herkese', 'reading is personal');
select pg_temp.as_user('a3');
select throws_ok($$ select * from public.system_news(pg_temp.tid('sa-one')) $$, '42501', null, 'without panel access nothing');

reset role;
select is((select count(*)::int from private.system_announcement_reads where announcement_id = pg_temp.aid(2)), 0,
  'the announcement of another firm was not marked');
update public.tenants set created_at = now() + interval '1 hour' where slug = 'sa-one';
set local role authenticated;
select pg_temp.as_user('a1');
select is(pg_temp.news('sa-one'), 'Bakım!, Birinciye okundu, Herkese okundu', 'for a newer firm old ones are history, the current one is not');

select pg_temp.as_user('c2');
select is((select jsonb_build_object('n', x -> 'readers', 'f', x -> 'firms') from jsonb_array_elements(public.hq_system_announcements()) x
  where x ->> 'id' = pg_temp.aid(1)::text), '{"n": 1, "f": null}', 'HQ sees how many read it');
select pg_temp.save(1, 'Herkese düzeltildi', array[pg_temp.tid('sa-two')], false);
select pg_temp.as_user('a2');
select is(pg_temp.news('sa-two'), 'Bakım!, Herkese düzeltildi okundu', 'an edit keeps it published and read');
select pg_temp.as_user('a1');
select is(pg_temp.news('sa-one'), 'Bakım!, Birinciye okundu', 'and the firm taken out does not see it');
select pg_temp.as_user('c2');
select public.hq_delete_system_announcement(pg_temp.aid(1));
select pg_temp.as_user('a2');
select is(pg_temp.news('sa-two'), 'Bakım!', 'a deleted one disappears');
reset role;
-- Statuses only move along the real path; here only the end counts.
alter table public.tenants disable trigger user;
update public.tenants set status = 'anonymized' where slug = 'sa-one';
alter table public.tenants enable trigger user;
set local role authenticated;
select pg_temp.as_user('c2');
select is((select x -> 'firms' from jsonb_array_elements(public.hq_system_announcements()) x where x ->> 'id' = pg_temp.aid(2)::text),
  '[]', 'chosen firms that are gone do not turn into every firm');
select pg_temp.save(5, 'İkisine', array[pg_temp.tid('sa-two')], true);
reset role;
update private.system_announcements set tenant_ids = array[pg_temp.tid('sa-one'), pg_temp.tid('sa-two')] where id = pg_temp.aid(5);
set local role authenticated;
select is((select jsonb_array_length(x -> 'firms') from jsonb_array_elements(public.hq_system_announcements()) x where x ->> 'id' = pg_temp.aid(5)::text),
  1, 'the editor gets only firms it can save again');
reset role;
select is((select count(*)::int from public.audit_log where table_name = 'system_announcements' and record_id = pg_temp.aid(1)::text), 3,
  'every change is in the HQ audit');

select * from finish();
rollback;
