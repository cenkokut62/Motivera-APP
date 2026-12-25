-- Own sessions and remote sign-out (doc §22.3). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000077a0', 'ses-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000077b0', 'ses-b@example.invalid');
insert into auth.sessions (id, user_id, created_at, updated_at, user_agent, not_after) values
  ('00000000-0000-4000-a000-000000007701', '00000000-0000-4000-a000-0000000077a0', now(), now(), 'here', null),
  ('00000000-0000-4000-a000-000000007702', '00000000-0000-4000-a000-0000000077a0', now() - interval '1 day', now() - interval '1 day', 'phone', null),
  ('00000000-0000-4000-a000-000000007703', '00000000-0000-4000-a000-0000000077a0', now(), now(), 'laptop', null),
  ('00000000-0000-4000-a000-000000007704', '00000000-0000-4000-a000-0000000077a0', now(), now(), 'over', now() - interval '1 hour'),
  ('00000000-0000-4000-a000-000000007705', '00000000-0000-4000-a000-0000000077b0', now(), now(), 'other person', null);
create function pg_temp.as_session(u text, s text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000077' || u,
    'role', 'authenticated', 'session_id', '00000000-0000-4000-a000-0000000077' || s)::text, true)
$$;
create function pg_temp.sid(s text) returns uuid language sql as $$ select ('00000000-0000-4000-a000-0000000077' || s)::uuid $$;
create function pg_temp.sessions(u text) returns int language sql security definer as $$
  select count(*)::int from auth.sessions where user_id = ('00000000-0000-4000-a000-0000000077' || u)::uuid
$$;
create function pg_temp.tokens() returns int language sql security definer as $$
  select count(*)::int from private.push_tokens where user_id = '00000000-0000-4000-a000-0000000077a0'
$$;

set local role authenticated;
select pg_temp.as_session('a0', '02');
select public.register_push_token('ExponentPushToken[sessionPhone000]', 'ios');
select pg_temp.as_session('a0', '01');
select is((select string_agg(user_agent, ',' order by user_agent) from public.my_sessions()), 'here,laptop,phone',
  'own open sessions only, the expired one left out');
select is((select user_agent from public.my_sessions() where is_current), 'here', 'this one is marked');
select is((select user_agent from public.my_sessions() limit 1), 'here', 'and comes first');
select ok(not public.end_session(pg_temp.sid('01')), 'this session cannot be ended from the list');
select ok(not public.end_session(pg_temp.sid('05')), 'nor another person''s');
select ok(not public.end_session(null), 'no id ends nothing');
select is(pg_temp.sessions('a0') + pg_temp.sessions('b0'), 5, 'nothing was deleted');
select ok(public.end_session(pg_temp.sid('03')), 'another device is signed out');
select is(pg_temp.sessions('a0'), 3, 'only that one');
select is(pg_temp.tokens(), 1, 'the phone keeps its push token');
select is(public.end_other_sessions(), 2, 'all others at once, the expired one too');
select is(pg_temp.sessions('a0'), 1, 'this one stays');
select is(pg_temp.tokens(), 0, 'signed-out devices get no more pushes');
select is(pg_temp.sessions('b0'), 1, 'the other person is untouched');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000077a0", "role": "authenticated"}', true);
select throws_ok($$select public.end_other_sessions()$$, '42501', null, 'without a known session nothing is ended');
reset role;
set local role anon;
select throws_ok($$select * from public.my_sessions()$$, '42501', null, 'signed out: nothing');
reset role;

select * from finish();
rollback;
