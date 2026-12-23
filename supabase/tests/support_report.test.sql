-- Solved tickets that close by themselves, and the support report. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000063a0', 'sr-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000063c0', 'sr-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000063c1', 'sr-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000063c2', 'sr-hq-manage@example.invalid');
select create_tenant_with_owner('Destek Raporu Deneme', 'sr-test', '00000000-0000-4000-a000-0000000063a0');
create function pg_temp.tid() returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'sr-test'
$$;
insert into public.hq_staff (user_id) select id from auth.users where email like 'sr-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000063c1', 'Rapor izleme deneme'), ('20000000-0000-4000-a000-0000000063c2', 'Rapor yönetme deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000063c1', 'hq.support.view'), ('20000000-0000-4000-a000-0000000063c2', 'hq.support.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000063c1', '20000000-0000-4000-a000-0000000063c1'),
  ('00000000-0000-4000-a000-0000000063c2', '20000000-0000-4000-a000-0000000063c2');
create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000063' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.t(n int) returns uuid language sql as $$ select ('63000000-0000-4000-a000-00000000000' || n)::uuid $$;
create function pg_temp.status(n int) returns text language sql security definer as $$
  select status from private.support_tickets where id = ('63000000-0000-4000-a000-00000000000' || n)::uuid
$$;
create function pg_temp.solved_ago(n int, p interval) returns void language sql security definer as $$
  update private.support_tickets set resolved_at = now() - p where id = ('63000000-0000-4000-a000-00000000000' || n)::uuid
$$;
create function pg_temp.firm() returns jsonb language sql as $$
  select f from jsonb_array_elements(public.hq_support_report(30) -> 'firms') f where f ->> 'name' = 'Destek Raporu Deneme'
$$;

set local role authenticated;

-- The setting
select pg_temp.as_user('a0');
select is_empty($$select 1 from public.support_settings$$, 'a firm does not read the settings');
select is(public.support_auto_close_days(), 7, 'but learns the days');
select throws_ok($$select public.hq_support_report(30)$$, '42501', null, 'and gets no report');
select pg_temp.as_user('c0', 'aal2');
select throws_ok($$select public.hq_support_report(30)$$, '42501', null, 'nor does HQ without the permission');
select pg_temp.as_user('c1', 'aal2');
select is((select count(*)::int from public.support_settings), 1, 'hq.support.view reads the settings');
select is_empty($$update public.support_settings set auto_close_days = 3 returning 1$$, 'but changes nothing');
select pg_temp.as_user('c2');
select is_empty($$update public.support_settings set auto_close_days = 3 returning 1$$, 'nor without the second factor');
select pg_temp.as_user('c2', 'aal2');
select throws_ok($$update public.support_settings set auto_close_days = 5$$, '23514', null, 'only the offered days');
select isnt_empty($$update public.support_settings set auto_close_days = 14 returning 1$$, 'hq.support.manage changes the days');

-- Closing
select pg_temp.as_user('a0');
select public.support_open(pg_temp.t(n), pg_temp.tid(), 'question', 'normal', 'Konu ' || n, 'Soru') from generate_series(1, 3) n;
select public.support_set_status(pg_temp.t(1), false, 'resolved');
select public.support_set_status(pg_temp.t(2), false, 'resolved');
reset role;
select ok((select resolved_at is not null from private.support_tickets where id = pg_temp.t(1)), 'solving sets the time');
select pg_temp.solved_ago(1, interval '15 days');
select pg_temp.solved_ago(2, interval '13 days');
select set_config('request.jwt.claims', '', true);
select private.support_auto_close();
select is(array[pg_temp.status(1), pg_temp.status(2), pg_temp.status(3)], array['closed', 'resolved', 'open'],
  'only the ticket solved long enough ago closes');
select ok((select resolved_at < now() - interval '14 days' from private.support_tickets where id = pg_temp.t(1)), 'and keeps the time it was solved');
set local role authenticated;
select pg_temp.as_user('a0');
select is((select count(*)::int from public.support_messages_of(pg_temp.t(1), false) where event = 'status' and body = 'auto_closed' and author_name is null), 1,
  'the firm reads that it closed by itself');
select public.support_send(pg_temp.t(2), false, gen_random_uuid(), 'Yine oldu');
reset role;
select is((select resolved_at from private.support_tickets where id = pg_temp.t(2)), null, 'a new message starts over');
update public.support_settings set auto_close_days = null;
update private.support_tickets set status = 'resolved' where id = pg_temp.t(2);
select pg_temp.solved_ago(2, interval '1 year');
select set_config('request.jwt.claims', '', true);
select private.support_auto_close();
select is(pg_temp.status(2), 'resolved', 'switched off, nothing closes');

-- The report: answers after 1, 3 and 10 hours have the median 3; a note and an automatic message are no answer
delete from private.support_messages where ticket_id in (pg_temp.t(1), pg_temp.t(2), pg_temp.t(3));
update private.support_tickets set created_at = now() - interval '2 days', rating = case id when pg_temp.t(1) then 5 when pg_temp.t(2) then 4 end
  where id in (pg_temp.t(1), pg_temp.t(2), pg_temp.t(3));
insert into private.support_messages (id, tenant_id, ticket_id, hq, internal, event, body, created_at)
select gen_random_uuid(), pg_temp.tid(), pg_temp.t(n), true, internal, event, 'x', now() - interval '2 days' + make_interval(hours => h)
from (values (1, 1, false, null), (1, 5, false, null), (2, 3, false, null), (3, 10, false, null),
  (3, 2, true, null), (2, 0, false, 'auto')) v(n, h, internal, event);
set local role authenticated;
select pg_temp.as_user('c1', 'aal2');
select is((pg_temp.firm() ->> 'opened')::int, 3, 'the firm opened three');
select is((pg_temp.firm() ->> 'answer')::int, 3 * 3600, 'the median first answer');
select is((pg_temp.firm() ->> 'rating')::numeric, 4.5, 'the average of the ratings given');
select ok((select (r ->> 'opened')::int >= 3 and (r -> 'ratings' ->> 4)::int >= 1 and (r ->> 'solved')::int >= 2
  from public.hq_support_report(30) r), 'the totals include them');
select is((select f from jsonb_array_elements(public.hq_support_report(1) -> 'firms') f where f ->> 'name' = 'Destek Raporu Deneme'), null,
  'a shorter period leaves them out');
select throws_ok($$select public.hq_support_report(0)$$, '22023', null, 'a period is needed');
select throws_ok($$select private.support_auto_close()$$, '42501', null, 'nobody runs the job by hand');

select * from finish();
rollback;
