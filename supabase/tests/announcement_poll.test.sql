-- Announcements: polls, secret and named. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000047a0', 'ap-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a1', 'ap-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a2', 'ap-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a3', 'ap-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a4', 'ap-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000047b0', 'ap-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ap-test-a', '00000000-0000-4000-a000-0000000047a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ap-test-a' and u.email in ('ap-gm@example.invalid', 'ap-mgr@example.invalid', 'ap-staff@example.invalid', 'ap-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ap-test-b', '00000000-0000-4000-a000-0000000047b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ap-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ap-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ap-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ap-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000047a2', (select id from public.departments where tenant_id = pg_temp.tid('ap-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a3', (select id from public.departments where tenant_id = pg_temp.tid('ap-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000047a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('ap-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('ap-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000047a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a2'),
  ('50000000-0000-4000-a000-0000000047a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000047a3'),
  ('50000000-0000-4000-a000-0000000047a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a4');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create temp table ctx (a1 uuid, a2 uuid);
grant all on ctx to public;
insert into ctx default values;
create function pg_temp.poll(a uuid, k text) returns text language sql as $$ select public.announcement_poll(a) ->> k $$;
grant execute on function pg_temp.poll(uuid, text) to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a0');
select throws_ok($$select public.save_announcement(pg_temp.tid('ap-test-a'), null, 'T', 'M', 'all', null, null, false, 'general', null, false, '{"question":"S","options":["A"," A "]}')$$, '22023', null, 'options must differ');
select throws_ok($$select public.save_announcement(pg_temp.tid('ap-test-a'), null, 'T', 'M', 'all', null, null, false, 'general', null, false, '{"question":" ","options":["A","B"]}')$$, '22023', null, 'a question is needed');
update ctx set a1 = public.save_announcement(pg_temp.tid('ap-test-a'), null, 'Yemek', 'Anket', 'all', null, null, false, 'general', null, false, '{"question":"Hangi gün?","options":["Salı","Perşembe"]}'),
  a2 = public.save_announcement(pg_temp.tid('ap-test-a'), null, 'Eğitim', 'Anket', 'employees', null, array[pg_temp.emp('ST'), pg_temp.emp('PR')], false, 'general', null, false, '{"question":"Konular?","options":["Excel","Dil","Satış"],"multiple":true,"anonymous":false}');
select public.save_announcement(pg_temp.tid('ap-test-a'), (select a1 from ctx), 'Yemek 2', 'Anket', 'all', null, null, false);
select is(pg_temp.poll((select a1 from ctx), 'question'), 'Hangi gün?', 'an old panel tab keeps the poll');
select public.publish_announcement(a1), public.publish_announcement(a2) from ctx;
select throws_ok($$select public.save_announcement(pg_temp.tid('ap-test-a'), (select a1 from ctx), 'T', 'M', 'all', null, null, false, 'general', null, false, '{}')$$, '22023', null, 'a published poll is frozen');

select pg_temp.as_user('00000000-0000-4000-a000-0000000047a3');
select is(public.announcement_poll((select a1 from ctx)) ->> 'can_vote' || coalesce(public.announcement_poll((select a1 from ctx)) ->> 'voters', '-'), 'true-', 'before voting there are no totals');
select throws_ok($$select public.vote_announcement((select a1 from ctx), '{1,2}')$$, '22023', null, 'one choice only');
select throws_ok($$select public.vote_announcement((select a1 from ctx), '{3}')$$, '22023', null, 'the option must exist');
select public.vote_announcement((select a1 from ctx), '{2}');
select throws_ok($$select public.vote_announcement((select a1 from ctx), '{1}')$$, '22023', null, 'one vote per person');
select is(public.announcement_poll((select a1 from ctx)) -> 'my_choices', 'null'::jsonb, 'a secret vote is not kept with the person');
select public.vote_announcement((select a2 from ctx), '{3,1}');
select is(public.announcement_poll((select a2 from ctx)) -> 'counts', '[1, 0, 1]'::jsonb, 'named: totals right after voting, several choices');
select throws_ok($$select * from public.announcement_poll_report((select a2 from ctx))$$, '42501', null, 'staff cannot see who chose what');

select pg_temp.as_user('00000000-0000-4000-a000-0000000047a2');
select throws_ok($$select public.vote_announcement((select a2 from ctx), '{1}')$$, '42501', null, 'only recipients vote');
select public.vote_announcement((select a1 from ctx), '{2}');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a0');
select is(public.announcement_poll((select a1 from ctx)) -> 'counts', 'null'::jsonb, 'secret: hidden from the manager below three votes');
select throws_ok($$select counts from public.announcement_polls$$, '42501', null, 'nor in the table');
select is((select count(*)::int from public.announcement_poll_votes), 1, 'the manager reads named votes only');
select throws_ok($$select * from public.announcement_poll_report((select a1 from ctx))$$, '42501', null, 'no name report for a secret poll');
select is((select full_name || choices::text from public.announcement_poll_report((select a2 from ctx))), 'Burak Yıldız{1,3}', 'a named poll shows who chose what');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a4');
select public.vote_announcement((select a1 from ctx), '{1}');
select is(public.announcement_poll((select a1 from ctx)) -> 'counts', '[1, 2]'::jsonb, 'secret: totals from the third vote on');
reset role;
select is((select count(*)::int from public.announcement_poll_votes where announcement_id = (select a1 from ctx) and choices is not null), 0, 'no secret choice is stored');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000047b0');
select throws_ok($$select public.announcement_poll((select a1 from ctx))$$, '42501', null, 'another firm sees nothing');
reset role;

select * from finish();
rollback;
