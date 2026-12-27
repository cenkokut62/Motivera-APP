-- Chat: record cards and quick replies. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000058a0', 'cn-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a1', 'cn-ik@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a2', 'cn-finans@example.invalid'),
  ('00000000-0000-4000-a000-0000000058a3', 'cn-mobil@example.invalid'),
  ('00000000-0000-4000-a000-0000000058b0', 'cn-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'cn-test-a', '00000000-0000-4000-a000-0000000058a0');
select create_tenant_with_owner('Başka Firma', 'cn-test-b', '00000000-0000-4000-a000-0000000058b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.tid('cn-test-a'), u.id from auth.users u
where u.email in ('cn-ik@example.invalid', 'cn-finans@example.invalid', 'cn-mobil@example.invalid');
insert into public.roles (tenant_id, name) values (pg_temp.tid('cn-test-a'), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, unnest(array['panel.access', 'chat.groups']) from public.roles where tenant_id = pg_temp.tid('cn-test-a') and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select r.tenant_id, u::uuid, r.id from public.roles r,
    unnest(array['00000000-0000-4000-a000-0000000058a1', '00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']) u
  where r.tenant_id = pg_temp.tid('cn-test-a') and r.name = 'Ofis';

insert into public.organizations (tenant_id, name) values (pg_temp.tid('cn-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('cn-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000058a1', d.id, 'Uzman' from public.departments d where d.tenant_id = pg_temp.tid('cn-test-a');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select '50000000-0000-4000-a000-0000000058a1', v.no, v.first, 'Deneme', date '2025-01-01', 'indefinite',
  ('00000000-0000-4000-a000-0000000058' || v.u)::uuid
from (values ('A1', 'İpek', 'a1'), ('A2', 'Selin', 'a2'), ('A3', 'Burak', 'a3')) v(no, first, u);

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000058' || uid,
    'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;
create temp table c (k text primary key, id uuid);
grant all on c to authenticated;
create function pg_temp.c() returns uuid language sql as $$ select id from c where k = 'group' $$;
create function pg_temp.m(n int) returns uuid language sql as $$ select ('58000000-0000-4000-a000-00000000000' || n)::uuid $$;
grant execute on function pg_temp.c(), pg_temp.m(int) to authenticated;

-- A request by a1 waiting for a2, a document for everybody and a published announcement.
insert into public.flows (tenant_id, name) values (pg_temp.tid('cn-test-a'), 'Seyahat avansı');
insert into public.flow_versions (tenant_id, flow_id, status, version, definition, published_at)
select tenant_id, id, 'published', 1, '{"start": "ok", "form": {"fields": [{"key": "tutar", "label": "Tutar", "type": "money"}]}, "nodes": {"ok": {"type": "end", "outcome": "approved"}}}', now()
from public.flows where tenant_id = pg_temp.tid('cn-test-a');
insert into public.flow_runs (id, tenant_id, flow_version_id, subject_employee_id, started_by, status, current_node,
  trigger, context)
select '00000000-0000-4000-a000-0000000058f1', e.tenant_id, v.id, e.id, e.user_id, 'waiting', 'ok', 'form', '{"input": {"tutar": 12500}}'
from public.employees e join public.flow_versions v on v.tenant_id = e.tenant_id
where e.user_id = '00000000-0000-4000-a000-0000000058a1' and e.tenant_id = pg_temp.tid('cn-test-a');
insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level)
select e.tenant_id, '00000000-0000-4000-a000-0000000058f1', 1, 'ok', e.id, 1 from public.employees e
where e.user_id = '00000000-0000-4000-a000-0000000058a2' and e.tenant_id = pg_temp.tid('cn-test-a');
insert into public.company_documents (id, tenant_id, title, requires_ack)
values ('00000000-0000-4000-a000-0000000058d1', pg_temp.tid('cn-test-a'), 'Satış hedefleri', true);
insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes)
values ('00000000-0000-4000-a000-0000000058d1', pg_temp.tid('cn-test-a'), 1,
  pg_temp.tid('cn-test-a')::text || '/' || gen_random_uuid()::text || '.pdf', 'h.pdf', 10);

-- One announcement for a2 only.
insert into public.announcements (id, tenant_id, title, body, audience, status, published_at)
values ('00000000-0000-4000-a000-0000000058e1', pg_temp.tid('cn-test-a'), 'Yılbaşı tatili', 'x', 'employees',
  'published', now());
insert into public.announcement_targets (tenant_id, announcement_id, employee_id)
select e.tenant_id, '00000000-0000-4000-a000-0000000058e1', e.id from public.employees e
where e.user_id in ('00000000-0000-4000-a000-0000000058a1', '00000000-0000-4000-a000-0000000058a2')
  and e.tenant_id = pg_temp.tid('cn-test-a');

create function pg_temp.card(n int) returns table (kind text, ref_id uuid, title text) language sql as $f$
  select k.kind, k.ref_id, k.info ->> 'title' from public.chat_cards_of(pg_temp.c()) k where k.message_id = pg_temp.m(n)
$f$;

set local role authenticated;
select pg_temp.as_user('a1');
insert into c select 'group', public.chat_start(pg_temp.tid('cn-test-a'),
  array['00000000-0000-4000-a000-0000000058a2', '00000000-0000-4000-a000-0000000058a3']::uuid[], 'Satış');

select public.chat_card_send(pg_temp.c(), pg_temp.m(1), 'request', '00000000-0000-4000-a000-0000000058f1');
select lives_ok($$ select public.chat_card_send(pg_temp.c(), pg_temp.m(1), 'request',
  '00000000-0000-4000-a000-0000000058f1') $$, 'a retry is quiet');
select is((select title from pg_temp.card(1)), 'Seyahat avansı', 'the requester sees it');
select pg_temp.as_user('a2');
select ok((select info ->> 'approval_id' is not null from public.chat_cards_of(pg_temp.c())
  where message_id = pg_temp.m(1)), 'the approver may decide');
select is((select info -> 'values' -> 0 ->> 'value' from public.chat_cards_of(pg_temp.c())
  where message_id = pg_temp.m(1)), '12500', 'and sees the amount');
select pg_temp.as_user('a3');
select is((select array[kind, ref_id::text, title] from pg_temp.card(1)), array['request', null, null],
  'anyone else only learns that a request was shared');
select is((select body from public.chat_messages_of(pg_temp.c()) where id = pg_temp.m(1)), 'Bir talep paylaştı',
  'and the text says nothing about it');
select throws_ok($$ select public.chat_card_send(pg_temp.c(), pg_temp.m(2), 'request',
  '00000000-0000-4000-a000-0000000058f1') $$, '42501', null, 'nobody shares what they cannot open');
select throws_ok($$ select private.chat_card_info(pg_temp.tid('cn-test-a'), 'request',
  '00000000-0000-4000-a000-0000000058f1') $$, '42501', null, 'the resolver is not callable');

select pg_temp.as_user('a1');
select public.chat_card_send(pg_temp.c(), pg_temp.m(3), 'document', '00000000-0000-4000-a000-0000000058d1', 'Bakın');
select pg_temp.as_user('a3');
select is((select title from pg_temp.card(3)), 'Satış hedefleri', 'a document for everybody is open to all');
select is((select array[info ->> 'file_name', info ->> 'version', (info ->> 'file_path' is not null)::text]
  from public.chat_cards_of(pg_temp.c()) where message_id = pg_temp.m(3)), array['h.pdf', '1', 'true'],
  'with what reading it in the chat needs');
reset role;
update public.company_documents set status = 'archived' where id = '00000000-0000-4000-a000-0000000058d1';
set local role authenticated;
select pg_temp.as_user('a3');
select is((select title from pg_temp.card(3)), null, 'and closed again once it is archived');

select pg_temp.as_user('a1');
select public.chat_card_send(pg_temp.c(), pg_temp.m(5), 'announcement', '00000000-0000-4000-a000-0000000058e1');
select pg_temp.as_user('a2');
select is((select title from pg_temp.card(5)), 'Yılbaşı tatili', 'a targeted reader sees the announcement');
select pg_temp.as_user('a3');
select is((select title from pg_temp.card(5)), null, 'others do not');

select pg_temp.as_user('b0');
select throws_ok($$ select * from public.chat_cards_of(pg_temp.c()) $$, '42501', null, 'another firm cannot read');
select throws_ok($$ select public.chat_card_send(pg_temp.c(), pg_temp.m(4), 'document',
  '00000000-0000-4000-a000-0000000058d1') $$, '42501', null, 'nor send');

select pg_temp.as_user('a1');
select public.chat_delete(pg_temp.m(1));
select is((select count(*)::int from pg_temp.card(1)), 0, 'deleting the message takes the card');

-- Quick replies
select public.chat_quick_reply_add(pg_temp.tid('cn-test-a'), '  Bakıyorum, döneceğim. ');
select is((select body from public.chat_quick_replies_of(pg_temp.tid('cn-test-a'))), 'Bakıyorum, döneceğim.', 'mine');
select throws_ok($$ select public.chat_quick_reply_add(pg_temp.tid('cn-test-a'), ' ') $$, '22023', null, 'not empty');
select pg_temp.as_user('a2');
select is((select count(*)::int from public.chat_quick_replies_of(pg_temp.tid('cn-test-a'))), 0, 'and only mine');
reset role;
create temp table q on commit drop as select id from private.chat_quick_replies
  where tenant_id = pg_temp.tid('cn-test-a');
grant select on q to public;
set local role authenticated;
select pg_temp.as_user('a2');
select public.chat_quick_reply_delete((select id from q));
select pg_temp.as_user('a1');
select is((select count(*)::int from public.chat_quick_replies_of(pg_temp.tid('cn-test-a'))), 1,
  'nobody else deletes it');
select pg_temp.as_user('b0');
select throws_ok($$ select * from public.chat_quick_replies_of(pg_temp.tid('cn-test-a')) $$, '42501', null,
  'another firm sees none');
select throws_ok($$ select public.chat_quick_reply_add(pg_temp.tid('cn-test-a'), 'x') $$, '42501', null, 'nor adds');

select * from finish();
rollback;
