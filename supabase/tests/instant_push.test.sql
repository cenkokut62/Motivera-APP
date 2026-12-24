-- A new push calls the BFF at once. Live DB, rolled back (pg_net sends only after a commit, so nothing leaves).
begin;

create extension if not exists pgtap with schema extensions;

select plan(13);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000071a0', 'ip-owner@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ip-test-a', '00000000-0000-4000-a000-0000000071a0');
create function pg_temp.tid() returns uuid language sql as $$ select id from public.tenants where slug = 'ip-test-a' $$;
create function pg_temp.queue(p_key text, p_channel text) returns void language sql as $$
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient)
  values (pg_temp.tid(), p_key, p_channel, 'test', '{}')
$$;
create temp table before as select coalesce(max(id), 0) as id from net.http_request_queue;
create function pg_temp.calls() returns int language sql as $$
  select count(*)::int from net.http_request_queue where id > (select id from before)
$$;

select pg_temp.queue('ip-1', 'email');
select is(pg_temp.calls(), 0, 'a mail does not call the push sender');
select pg_temp.queue('ip-' || n, 'push') from generate_series(2, 6) n;
select is(pg_temp.calls(), 1, 'five people in one transaction are one call');
select is((select url from net.http_request_queue where id > (select id from before)), 'https://api.motivera.app/v1/cron/push', 'it goes to the push route');
select ok((select public.push_key_ok(substr(headers ->> 'Authorization', 8)) from net.http_request_queue where id > (select id from before)),
  'the call carries the key the BFF accepts');
select ok(not public.push_key_ok('yanlis'), 'another key is refused');
select ok(not coalesce(public.push_key_ok(null), false), 'no key is refused');

-- the call fails: the push itself is still queued for the cron
select set_config('motivera.push_called', '', true);
drop extension pg_net;
select lives_ok($$select pg_temp.queue('ip-7', 'push')$$, 'without pg_net the work itself goes on');
select is((select status from private.outbox where idempotency_key = 'ip-7'), 'pending', 'and the push waits for the cron');

select public.finish_pushes(array(select id from private.outbox where idempotency_key in ('ip-1', 'ip-2', 'ip-3')));
select is((select count(*)::int from private.outbox where idempotency_key in ('ip-2', 'ip-3') and status = 'sent' and sent_at is not null), 2, 'a batch is marked as sent');
select is((select status from private.outbox where idempotency_key = 'ip-1'), 'pending', 'a mail is not marked with it');

set local role authenticated;
select throws_ok($$select public.push_key_ok('x')$$, '42501', null, 'signed-in users cannot try keys');
select throws_ok($$select public.finish_pushes('{}')$$, '42501', null, 'signed-in users cannot finish pushes');
reset role;
set local role anon;
select throws_ok($$select public.push_key_ok('x')$$, '42501', null, 'visitors cannot try keys');
reset role;

select * from finish();
rollback;
