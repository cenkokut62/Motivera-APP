-- Congratulating a colleague: fixed messages, once per celebration, only the receiver reads, one push an hour. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'cg-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'cg-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a2', 'cg-manager@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a3', 'cg-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'cg-other@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'cg-test-a', '00000000-0000-4000-a000-0000000046a0');
select create_tenant_with_owner('Batı Gıda', 'cg-test-b', '00000000-0000-4000-a000-0000000046b0');
create function pg_temp.tid(s text default 'a') returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'cg-test-' || s
$$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000046' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a1', id, 'Genel Müdür' from public.departments where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id)
select '50000000-0000-4000-a000-0000000046a2', id, 'Satış Müdürü', '50000000-0000-4000-a000-0000000046a1'::uuid from public.departments where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id)
select '50000000-0000-4000-a000-0000000046a3', id, 'Satış Uzmanı', '50000000-0000-4000-a000-0000000046a2'::uuid from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000046a1', 'GM', 'Kemal', 'Arslan', '2020-01-02', 'indefinite', '00000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a2', 'MD', 'Selin', 'Koç', '2021-01-02', 'indefinite', '00000000-0000-4000-a000-0000000046a2'),
  ('50000000-0000-4000-a000-0000000046a3', 'ST', 'Burak', 'Yıldız', '2022-01-02', 'indefinite', '00000000-0000-4000-a000-0000000046a3');

create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
insert into public.positions (id, department_id, name, parent_position_id)
select '50000000-0000-4000-a000-0000000046a4', id, 'Operatör', '50000000-0000-4000-a000-0000000046a1'::uuid from public.departments where tenant_id = pg_temp.tid();
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000046a4', 'cg-new@example.invalid');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
values ('50000000-0000-4000-a000-0000000046a4', 'NW', 'Ayşe', 'Kaya', pg_temp.today() - 2, 'indefinite', '00000000-0000-4000-a000-0000000046a4');
-- Nobody else is celebrated by chance: the hire dates stand 100 days away from today.
update public.employees set hire_date = pg_temp.today() - 465 where tenant_id = pg_temp.tid() and employee_no in ('GM', 'MD');
update public.employees set hire_date = (pg_temp.today() - interval '3 years')::date, avatar_path = tenant_id || '/' || id || '.webp'
where id = pg_temp.emp('ST');
update public.employees set avatar_path = tenant_id || '/' || id || '.webp' where id = pg_temp.emp('MD');
insert into public.employee_personal (employee_id, tenant_id, mobile_phone, birth_date)
values (pg_temp.emp('ST'), pg_temp.tid(), '+905550004601', (pg_temp.today() - interval '30 years')::date);
insert into private.push_tokens (token, user_id, platform)
values ('ExponentPushToken[cgtestcgtest1]', '00000000-0000-4000-a000-0000000046a3', 'ios');
create function pg_temp.say(no text, k text, m text) returns void language sql as $$
  select public.congratulate(pg_temp.tid(), pg_temp.emp(no), k, m)
$$;
create function pg_temp.pushes() returns int language sql security definer as $$
  select count(*)::int from private.outbox where tenant_id = pg_temp.tid() and template = 'congratulation'
$$;

select ok(not has_table_privilege('authenticated', 'private.congratulations', 'select, insert, update, delete'), 'the table is closed to clients');
select ok(not has_function_privilege('anon', 'public.congratulate(uuid, uuid, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.my_congratulations(uuid)', 'execute'), 'nobody without a session');
set local role authenticated;
select pg_temp.as_user('b0');
select throws_ok($$select pg_temp.say('ST', 'birthday', 'congrats')$$, '42501', 'forbidden', 'another firm cannot send');
select throws_ok($$select * from public.my_congratulations(pg_temp.tid())$$, '42501', 'forbidden', 'nor read');
select pg_temp.as_user('a2');
select ok(not private.avatar_congratulated_me(pg_temp.tid() || '/' || pg_temp.emp('ST') || '.webp'), 'no photo opens without a congratulation');
select lives_ok($$select pg_temp.say('ST', 'birthday', 'happy_birthday')$$, 'a colleague congratulates');
select lives_ok($$select pg_temp.say('ST', 'birthday', 'congrats')$$, 'a second time passes silently');
select is((select congratulated || ':' || congratulation_count from public.celebrations(pg_temp.tid()) where kind = 'birthday'), 'true:1', 'and counts once');
select is((select congratulated || ':' || congratulation_count from public.celebrations(pg_temp.tid()) where kind = 'anniversary'), 'false:0', 'the anniversary is its own celebration');
select lives_ok($$select pg_temp.say('ST', 'anniversary', 'congrats')$$, 'so it can be congratulated too');
select throws_ok($$select pg_temp.say('ST', 'birthday', 'welcome')$$, '22023', null, 'a message of another celebration is refused');
select throws_ok($$select pg_temp.say('ST', 'birthday', 'Nice olsun')$$, '22023', null, 'free text too');
select throws_ok($$select pg_temp.say('ST', 'birthday', null)$$, '22023', null, 'and no message');
select throws_ok($$select pg_temp.say('ST', 'hire', 'welcome')$$, '22023', 'Bu kişi bugün kutlanmıyor', 'a celebration the person does not have');
select throws_ok($$select pg_temp.say('ST', null, 'congrats')$$, '22023', null, 'no kind');
select throws_ok($$select pg_temp.say('GM', 'birthday', 'congrats')$$, '22023', 'Bu kişi bugün kutlanmıyor', 'someone who is not celebrated today');
select throws_ok($$select public.congratulate(pg_temp.tid(), gen_random_uuid(), 'birthday', 'congrats')$$, '22023', 'Bu kişi bugün kutlanmıyor', 'an unknown person');
select lives_ok($$select pg_temp.say('NW', 'hire', 'welcome')$$, 'a new hire is welcomed');
select is((select count(*)::int from public.my_congratulations(pg_temp.tid())), 0, 'the sender does not read them');
select pg_temp.as_user('a1');
select pg_temp.say('ST', 'birthday', 'best_wishes');
select is((select congratulated || ':' || congratulation_count from public.celebrations(pg_temp.tid()) where kind = 'hire'), 'false:1', 'others see the count, not a mark of their own');

-- the receiver
select pg_temp.as_user('a3');
select throws_ok($$select pg_temp.say('ST', 'birthday', 'congrats')$$, '22023', 'Kendinize tebrik gönderemezsiniz', 'nobody congratulates themself');
select results_eq($$select first_name || ':' || kind || ':' || message from public.my_congratulations(pg_temp.tid()) order by 1$$,
  array['Kemal:birthday:best_wishes', 'Selin:anniversary:congrats', 'Selin:birthday:happy_birthday'], 'the receiver reads who sent what');
select ok(private.avatar_congratulated_me(pg_temp.tid() || '/' || pg_temp.emp('MD') || '.webp'), 'and sees the sender''s photo');
select ok(not private.avatar_congratulated_me(pg_temp.tid() || '/' || pg_temp.emp('NW') || '.webp'), 'but no other photo');
select ok(not exists (select 1 from public.celebrations(pg_temp.tid()) c where to_jsonb(c)::text ~ extract(year from pg_temp.today() - interval '30 years')::text
  and c.kind = 'birthday'), 'no year of birth comes back');
reset role;
select is((select count(*)::int from public.notifications where kind = 'congratulation' and employee_id = pg_temp.emp('ST')), 3, 'every one is in the app');
select is(pg_temp.pushes(), 1, 'the phone rings once');
select is((select data from private.outbox where tenant_id = pg_temp.tid() and template = 'congratulation'), '{"celebration": "birthday"}'::jsonb, 'the push carries no name and no message');

-- a hire stays a week on the list, one congratulation covers it
update private.congratulations set created_at = now() - interval '1 day' where employee_id = pg_temp.emp('NW');
set local role authenticated;
select pg_temp.as_user('a2');
select pg_temp.say('NW', 'hire', 'best_wishes');
select is((select congratulated || ':' || congratulation_count from public.celebrations(pg_temp.tid()) where kind = 'hire'), 'true:1', 'once per hire, not once a day');
select pg_temp.as_user('a4');
select is((select count(*)::int from public.my_congratulations(pg_temp.tid())), 0, 'yesterday''s is not today''s');
reset role;

-- an hour later the phone rings again; a switched off group stays silent
update private.outbox set created_at = created_at - interval '2 hours', idempotency_key = idempotency_key || ':old'
where tenant_id = pg_temp.tid() and template = 'congratulation';
insert into public.notifications (tenant_id, employee_id, kind) values (pg_temp.tid(), pg_temp.emp('ST'), 'congratulation');
select is(pg_temp.pushes(), 2, 'after an hour a push goes again');
insert into private.push_mutes (user_id, topic) values ('00000000-0000-4000-a000-0000000046a3', 'celebrations');
delete from private.outbox where tenant_id = pg_temp.tid() and template = 'congratulation';
insert into public.notifications (tenant_id, employee_id, kind) values (pg_temp.tid(), pg_temp.emp('ST'), 'congratulation');
select is(pg_temp.pushes(), 0, 'the celebrations group switches it off');

-- retention and a person who left
update private.congratulations set created_at = now() - interval '91 days' where employee_id = pg_temp.emp('NW');
select private.notifications_cleanup();
select is((select count(*)::int from private.congratulations where tenant_id = pg_temp.tid()), 3, 'they go after 90 days');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = pg_temp.today(), leave_reason = '03' where id = pg_temp.emp('GM');
set local role authenticated;
select pg_temp.as_user('a1');
select throws_ok($$select pg_temp.say('ST', 'anniversary', 'congrats')$$, '42501', 'forbidden', 'someone who left cannot send');

select * from finish();
rollback;
