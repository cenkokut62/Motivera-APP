-- Team photos: HQ reads all, writes only one's own; nobody else sees them. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000063c1', 'av-hq@example.invalid'),
  ('00000000-0000-4000-a000-0000000063c2', 'av-hq2@example.invalid'),
  ('00000000-0000-4000-a000-0000000063a0', 'av-other@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'av-hq%@example.invalid';

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000063' || uid,
    'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;

set local role authenticated;
select pg_temp.as_user('c1');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('hq-avatars', '00000000-0000-4000-a000-0000000063c1')$$,
  'own photo');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('hq-avatars', '00000000-0000-4000-a000-0000000063c2')$$,
  '42501', null, 'not a colleague''s');
select pg_temp.as_user('c2');
select is((select count(*)::int from storage.objects where bucket_id = 'hq-avatars' and name like '%63c1'), 1, 'a colleague sees it');
select pg_temp.as_user('a0');
select is((select count(*)::int from storage.objects where bucket_id = 'hq-avatars'), 0, 'others see nothing');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('hq-avatars', '00000000-0000-4000-a000-0000000063a0')$$,
  '42501', null, 'others cannot add');

select * from finish();
rollback;
