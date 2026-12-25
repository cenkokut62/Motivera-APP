-- Webhook and document flow steps (doc §8.1). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000081a0', 'st-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000081a2', 'st-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000081a3', 'st-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000081b0', 'st-other@example.invalid');
select create_tenant_with_owner('Adım Gıda', 'st-test-a', '00000000-0000-4000-a000-0000000081a0');
select create_tenant_with_owner('Adım Yapı', 'st-test-b', '00000000-0000-4000-a000-0000000081b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'st-test-a' and u.email in ('st-mgr@example.invalid', 'st-staff@example.invalid');

create function pg_temp.tid() returns uuid language sql as $$
  select id from public.tenants where slug = 'st-test-a'
$$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.tid(), pg_temp.emp(text), pg_temp.as_user(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000081a1', d.id, 'Satış Müdürü' from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id) select
  '50000000-0000-4000-a000-0000000081a2', d.id, 'Satış Uzmanı', '50000000-0000-4000-a000-0000000081a1'
  from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000081a1', 'MD', 'Selin', 'Koç', current_date - 900, 'indefinite', '00000000-0000-4000-a000-0000000081a2');


-- Publishes a flow whose definition is given, started by hand unless said otherwise.
create function pg_temp.mkflow(n int, p_nodes jsonb, p_trigger jsonb default '{"kind": "manual"}') returns uuid
language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000810' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid(), 'Adım ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid(), v_flow, jsonb_build_object('start', 'a', 'trigger', p_trigger, 'nodes', p_nodes),
    'published', 1, now());
  return v_flow;
end $f$;
create function pg_temp.run(n int) returns public.flow_runs language sql security definer as $$
  select r.* from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
  where v.flow_id = ('30000000-0000-4000-a000-00000000810' || n)::uuid order by r.started_at desc limit 1
$$;
create function pg_temp.task(n int) returns uuid language sql security definer as $$
  select id from public.flow_tasks where run_id = (pg_temp.run(n)).id and status = 'pending' limit 1
$$;
create function pg_temp.start(n int, no text) returns uuid language sql as $$
  select private.flow_start(('30000000-0000-4000-a000-00000000810' || n)::uuid, pg_temp.emp(no), null, '{}')
$$;
grant execute on function pg_temp.run(int), pg_temp.task(int) to public;

insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000081a2', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite',
   '00000000-0000-4000-a000-0000000081a3');


grant execute on function pg_temp.start(int, text) to public;
create function pg_temp.hook() returns uuid language sql security definer as $$
  select id from private.webhook_endpoints where tenant_id = pg_temp.tid() and name = 'Muhasebe'
$$;
create function pg_temp.row(n int, ch text) returns private.outbox language sql security definer as $$
  select o.* from private.outbox o where o.run_id = (pg_temp.run(n)).id and o.channel = ch
$$;
create function pg_temp.bad(p_nodes jsonb) returns text language plpgsql security definer as $$
begin
  perform private.flow_validate(jsonb_build_object('start', 'a', 'nodes',
    p_nodes || '{"e": {"type": "end", "outcome": "completed"}}'::jsonb));
  return null;
exception when sqlstate '22023' then return 'refused';
end $$;
grant execute on function pg_temp.hook() to public;

-- Addresses: the owner only.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a0');
create temp table added as select public.add_webhook_endpoint(pg_temp.tid(), 'Muhasebe', 'https://hooks.example.com/motivera') as r;
grant select on added to public;
select ok((select r ->> 'secret' from added) like 'whsec_%', 'the owner adds an address and gets its secret');
select throws_ok($$select public.add_webhook_endpoint(pg_temp.tid(), 'b', 'http://hooks.example.com')$$, '22023', null, 'https only');
select throws_ok($$select public.add_webhook_endpoint(pg_temp.tid(), 'c', 'https://10.0.0.5/x')$$, '22023', null, 'no number address');
select throws_ok($$select public.add_webhook_endpoint(pg_temp.tid(), 'd', 'https://user:pw@hooks.example.com')$$, '22023', null, 'no credentials in it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a2');
select throws_ok($$select public.add_webhook_endpoint(pg_temp.tid(), 'e', 'https://hooks.example.com')$$, '42501', null, 'not anyone else');
select pg_temp.as_user('00000000-0000-4000-a000-0000000081b0');
select throws_ok($$select public.webhook_endpoints(pg_temp.tid())$$, '42501', null, 'another firm cannot list');
select throws_ok(format('select public.delete_webhook_endpoint(%L)', pg_temp.hook()), '42501', null, 'nor delete');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select private.unseal(tenant_id, secret) from private.webhook_endpoints where id = pg_temp.hook()),
  (select r ->> 'secret' from added), 'the secret is stored encrypted');

-- What may not leave.
select is(pg_temp.bad('{"a": {"type": "document", "title": "Yazı", "text": "Maaş {secret.net}", "next": "e"}}'), 'refused', 'no pay in a document');
select is(pg_temp.bad(jsonb_build_object('a', jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(),
  'fields', '["iban"]'::jsonb, 'next', 'e'))), 'refused', 'no field outside the list');
select is(pg_temp.bad(jsonb_build_object('a', jsonb_build_object('type', 'compute', 'assign', '{"x": 1}'::jsonb, 'next', 'q'),
  'q', '{"type": "ask", "assignee": [{"kind": "subject"}], "title": "s", "sla": {"hours": 1}, "fields": [{"key": "x", "label": "X", "type": "text"}], "next": "w"}'::jsonb,
  'w', jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(), 'fields', '["yanit.x"]'::jsonb, 'next', 'e'))),
  'refused', 'nor an answer a calculation also writes');
select is(pg_temp.bad('{"a": {"type": "notify", "channel": "webhook", "template": "x", "to": "x", "next": "e"}}'), 'refused', 'the old send step is closed');

-- A webhook: queued, the run goes on.
select pg_temp.mkflow(1, jsonb_build_object('a', jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(),
  'fields', '["ad_soyad", "departman"]'::jsonb, 'next', 'e'), 'e', '{"type": "end", "outcome": "completed"}'::jsonb));
select pg_temp.start(1, 'ST');
select is((pg_temp.run(1)).status, 'completed', 'the run does not wait for the address');
select is((pg_temp.row(1, 'webhook')).data #>> '{event,fields,ad_soyad}', 'Burak Yıldız', 'the chosen values are queued');
select is((pg_temp.row(1, 'webhook')).data #>> '{event,fields,departman}', 'Satış', 'and nothing but them');
select is((select url from public.claim_hooks(50) h where h.id = (pg_temp.row(1, 'webhook')).id),
  'https://hooks.example.com/motivera', 'the sender gets the address');
select ok(public.finish_hook((pg_temp.row(1, 'webhook')).id), 'delivered');
select is((pg_temp.row(1, 'webhook')).status || (pg_temp.row(1, 'webhook')).data::text, 'sent{}', 'and the values are dropped');
select ok((select last_ok_at is not null from private.webhook_endpoints where id = pg_temp.hook()), 'the address shows it');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a0');
select throws_ok(format('select public.delete_webhook_endpoint(%L)', pg_temp.hook()), '22023', null, 'in use by a published flow');
reset role;
select set_config('request.jwt.claims', '', true);

-- A document: the run waits until the file is on the card.
select pg_temp.mkflow(2, '{"a": {"type": "document", "title": "Çalışma yazısı", "text": "{ad_soyad} {bugun}", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(2, 'ST');
select is((pg_temp.run(2)).status, 'waiting', 'the run waits for the file');
select ok(public.finish_hook((pg_temp.row(2, 'document')).id, null, false, 1200), 'made');
select ok(not public.finish_hook((pg_temp.row(2, 'document')).id, null, false, 1200), 'only once');
select private.flow_tick();
select is((select count(*)::int || ' ' || max(title) from public.employee_documents where employee_id = pg_temp.emp('ST')),
  '1 Çalışma yazısı', 'it is on the card');
select is((pg_temp.run(2)).status, 'completed', 'and the run is done');

-- Stopped or impossible.
select pg_temp.mkflow(3, '{"a": {"type": "document", "title": "Yazı", "text": "Metin", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}');
select pg_temp.start(3, 'ST');
update public.flow_runs set status = 'cancelled', ended_at = now() where id = (pg_temp.run(3)).id;
select ok(not public.finish_hook((pg_temp.row(3, 'document')).id, null, false, 10), 'a stopped run gets no document');
update public.flow_runs set started_at = now() - interval '1 hour' where id = (pg_temp.run(3)).id;
select pg_temp.start(3, 'ST');
select ok(public.finish_hook((pg_temp.row(3, 'document')).id, 'render', true), 'a final failure is recorded');
select is((pg_temp.run(3)).status, 'failed', 'and stops the run');


-- Publishing: the publisher needs the rights the steps would use.
select is(pg_temp.bad('{"a": {"type": "document", "title": "Yazı", "text": "Sayın {Unvan}", "next": "e"}}'), 'refused', 'a mistyped name is not printed');
select pg_temp.as_user('00000000-0000-4000-a000-0000000081b0');
set local role authenticated;
create temp table theirs as select public.add_webhook_endpoint((select id from public.tenants where slug = 'st-test-b'),
  'Muhasebe', 'https://other.example.com') as r;
grant select on theirs to public;
reset role;
select set_config('request.jwt.claims', '', true);
insert into public.roles (id, tenant_id, name) values ('60000000-0000-4000-a000-000000008101', pg_temp.tid(), 'Akışçı');
insert into public.role_permissions (tenant_id, role_id, permission_key)
select pg_temp.tid(), '60000000-0000-4000-a000-000000008101', k from unnest(array['flows.manage', 'flows.view']) k;
insert into public.role_assignments (tenant_id, user_id, role_id, scope_type)
values (pg_temp.tid(), '00000000-0000-4000-a000-0000000081a2', '60000000-0000-4000-a000-000000008101', 'tenant');
create function pg_temp.draft(n int, p_node jsonb) returns uuid language plpgsql security definer as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000810' || n)::uuid; v_id uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid(), 'Taslak ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status)
  values (pg_temp.tid(), v_flow, jsonb_build_object('start', 'a', 'trigger', '{"kind": "manual"}'::jsonb,
    'nodes', jsonb_build_object('a', p_node, 'e', '{"type": "end", "outcome": "completed"}'::jsonb)), 'draft')
  returning id into v_id;
  return v_id;
end $f$;
create temp table d as select
  pg_temp.draft(4, jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(), 'fields', '["ad_soyad"]'::jsonb, 'next', 'e')) as hook,
  pg_temp.draft(5, '{"type": "document", "title": "Yazı", "text": "{ad_soyad}", "next": "e"}') as doc,
  pg_temp.draft(6, jsonb_build_object('type', 'webhook', 'endpoint_id', (select r ->> 'id' from theirs), 'fields', '["ad_soyad"]'::jsonb, 'next', 'e')) as foreign_hook;
grant select on d to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a2');
select is((select count(*)::int || ' ' || coalesce(max(url), 'gizli') from public.webhook_endpoints(pg_temp.tid())), '1 gizli', 'others see a name, not the address');
select throws_ok($$select public.publish_flow_version((select hook from d))$$, '22023', null, 'sending card fields needs the right to read cards');
reset role;
insert into public.role_permissions (tenant_id, role_id, permission_key)
values (pg_temp.tid(), '60000000-0000-4000-a000-000000008101', 'employees.view');
set local role authenticated;
select lives_ok($$select public.publish_flow_version((select hook from d))$$, 'with it, published');
select throws_ok($$select public.publish_flow_version((select doc from d))$$, '22023', null, 'a document needs the right to add one');
select throws_ok($$select public.publish_flow_version((select foreign_hook from d))$$, '22023', null, 'not another firm''s address');
reset role;

-- A trial run sends and makes nothing.
select pg_temp.as_user('00000000-0000-4000-a000-0000000081a0');
create temp table before as select count(*) as n from private.outbox where tenant_id = pg_temp.tid();
create temp table trial as select private.flow_simulate('30000000-0000-4000-a000-000000008101',
  jsonb_build_object('start', 'a', 'nodes', jsonb_build_object(
    'a', jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(), 'fields', '["ad_soyad"]'::jsonb, 'next', 'b'),
    'b', '{"type": "document", "title": "Yazı", "text": "Metin", "next": "e"}'::jsonb,
    'e', '{"type": "end", "outcome": "completed"}'::jsonb)), pg_temp.emp('ST'), '{}') as r;
select is((select r ->> 'status' from trial), 'completed', 'the trial run reaches the end');
select is((select count(*) from private.outbox where tenant_id = pg_temp.tid()), (select n from before), 'and leaves nothing queued');
select set_config('request.jwt.claims', '', true);

-- What has left cannot be taken back, and nothing stays behind a closed firm.
select pg_temp.mkflow(7, jsonb_build_object('a', jsonb_build_object('type', 'webhook', 'endpoint_id', pg_temp.hook(),
  'fields', '["ad_soyad"]'::jsonb, 'next', 'b'), 'b', '{"type": "task", "assignee": [{"kind": "subject"}], "title": "Bak", "sla": {"hours": 2}, "next": "e"}'::jsonb,
  'e', '{"type": "end", "outcome": "completed"}'::jsonb));
select pg_temp.start(7, 'ST');
select isnt(private.withdraw_problem(pg_temp.run(7)), null, 'no withdrawal after a webhook');
update public.tenants set status = 'anonymized' where id = pg_temp.tid();
select is((select count(*) from private.outbox where tenant_id = pg_temp.tid() and channel in ('webhook', 'document'))
  + (select count(*) from private.webhook_endpoints where tenant_id = pg_temp.tid()), 0::bigint, 'anonymizing clears both');

select * from finish();
rollback;
