-- Flow step "Bildirim gönder" and the outcome notice (doc §8.4, §12).
-- Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(19);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000033a0', 'fm-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000033a1', 'fm-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000033a2', 'fm-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000033a3', 'fm-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000033b0', 'fm-owner-b@example.invalid');
select create_tenant_with_owner('Uç Gıda', 'fm-test-a', '00000000-0000-4000-a000-0000000033a0');
select create_tenant_with_owner('Dış Gıda', 'fm-test-b', '00000000-0000-4000-a000-0000000033b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'fm-test-a' and u.email in ('fm-gm@example.invalid', 'fm-mgr@example.invalid', 'fm-staff@example.invalid');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('fm-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('fm-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('fm-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000033a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('fm-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000033a2', (select id from public.departments where tenant_id = pg_temp.tid('fm-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000033a1'),
  ('50000000-0000-4000-a000-0000000033a3', (select id from public.departments where tenant_id = pg_temp.tid('fm-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000033a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000033a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000033a1'),
  ('50000000-0000-4000-a000-0000000033a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000033a2'),
  ('50000000-0000-4000-a000-0000000033a3', 'ST', 'Burak', 'Yıldız', current_date, 'indefinite', '00000000-0000-4000-a000-0000000033a3');


create function pg_temp.mk(n int, p_def jsonb) returns uuid language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000330' || n)::uuid;
begin
  perform private.flow_validate(p_def);
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid('fm-test-a'), 'Akış ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid('fm-test-a'), v_flow, p_def, 'published', 1, now());
  return private.flow_start(v_flow, pg_temp.emp('ST'), null, '{}');
end $f$;
create function pg_temp.msg(p_node jsonb) returns jsonb language sql as $$
  select jsonb_build_object('start', 'm', 'nodes', jsonb_build_object(
    'm', '{"type": "notify", "channel": "app", "title": "Bilginize", "next": "son"}'::jsonb || p_node,
    'son', '{"type": "end", "outcome": "completed"}'::jsonb))
$$;
create function pg_temp.told(p_run uuid) returns text language sql as $$
  select string_agg(e.employee_no || ':' || n.kind || coalesce(':' || (n.data ->> 'decision'), ''), ',' order by e.employee_no, n.kind)
  from public.notifications n join public.employees e on e.id = n.employee_id where n.run_id = p_run
$$;
insert into private.push_tokens (token, user_id, platform)
values ('ExponentPushToken[fm33abcdefghij]', '00000000-0000-4000-a000-0000000033a3', 'ios');

-- the step
select set_config('fm.r1', pg_temp.mk(1, pg_temp.msg(jsonb_build_object('text', ' Talebiniz alındı. ', 'recipients',
  jsonb_build_array('{"kind": "subject"}'::jsonb, '{"kind": "manager"}'::jsonb,
    jsonb_build_object('kind', 'person', 'id', pg_temp.emp('MD'))))))::text, true);
select is(pg_temp.told(current_setting('fm.r1')::uuid), 'MD:flow_message,ST:flow_message,ST:request_completed',
  'everyone named hears once, and the requester hears the end');
select is((select data from public.notifications where run_id = current_setting('fm.r1')::uuid and kind = 'flow_message' and employee_id = pg_temp.emp('ST')),
  '{"heading": "Bilginize", "text": "Talebiniz alındı.", "own": true, "flow_name": "Akış 1", "subject_name": "Burak Yıldız"}'::jsonb, 'the words of the firm');
select ok((select not data ? 'own' from public.notifications where run_id = current_setting('fm.r1')::uuid and employee_id = pg_temp.emp('MD')),
  'for others it is not their own request');
select is((select data from private.outbox where run_id = current_setting('fm.r1')::uuid and channel = 'push' and template = 'flow_message'),
  '{"own": true}'::jsonb, 'the text stays out of the push queue');
select is(pg_temp.told(pg_temp.mk(2, pg_temp.msg('{"recipients": [{"kind": "department_head"}]}'))),
  'ST:request_completed', 'nobody found: the flow goes on');

-- what the check refuses
select throws_ok($$select private.flow_validate(pg_temp.msg('{"recipients": []}'))$$, '22023', null, 'no recipient');
select throws_ok($$select private.flow_validate(pg_temp.msg('{"recipients": [{"kind": "role"}]}'))$$, '22023', null, 'role not chosen');
select throws_ok($$select private.flow_validate(pg_temp.msg('{"recipients": [{"kind": "subject"}], "title": " "}'))$$, '22023', null, 'no title');
select throws_ok($$select private.flow_validate(pg_temp.msg('{"recipients": [{"kind": "subject"}], "title": {"var": "input.x"}}'))$$, '22023', null, 'a value is not a title');
select lives_ok($$select private.flow_validate(pg_temp.msg('{"channel": "email", "template": "x", "to": {"var": "vars.email"}}'))$$, 'old steps stay valid');

-- the outcome
select is(pg_temp.told(pg_temp.mk(4, '{"start": "e", "nodes": {"e": {"type": "end", "outcome": "approved"}}}')),
  'ST:approval_decided:approved', 'approved without an approval step');
select is(pg_temp.told(pg_temp.mk(5, '{"start": "k", "nodes": {"k": {"type": "rules", "checks": [{"id": "S-1", "label": "Şart", "ok": false}], "pass": "e", "reject": "e"}, "e": {"type": "end", "outcome": "rejected"}}}')),
  'ST:rules_rejected', 'a failed rule already said it');
select set_config('fm.r6', pg_temp.mk(6, '{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "e", "rejected": "r"}, "e": {"type": "end", "outcome": "approved"}, "r": {"type": "end", "outcome": "rejected"}}}')::text, true);
select private.flow_apply_decision((select id from public.flow_approvals where run_id = current_setting('fm.r6')::uuid), true, null, false);
select is(pg_temp.told(current_setting('fm.r6')::uuid), 'MD:approval_requested,ST:approval_decided:approved', 'an approval is told once');
select set_config('fm.r7', pg_temp.mk(7, '{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "r", "rejected": "r"}, "r": {"type": "end", "outcome": "rejected"}}}')::text, true);
select private.flow_apply_decision((select id from public.flow_approvals where run_id = current_setting('fm.r7')::uuid), true, null, false);
select is(pg_temp.told(current_setting('fm.r7')::uuid), 'MD:approval_requested,ST:approval_decided:rejected',
  'approved first, rejected in the end: only the end is told');
select set_config('fm.r8', pg_temp.mk(8, '{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "p", "rejected": "r"}, "p": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "e", "rejected": "r"}, "e": {"type": "end", "outcome": "approved"}, "r": {"type": "end", "outcome": "rejected"}}}')::text, true);
select private.flow_apply_decision((select id from public.flow_approvals where run_id = current_setting('fm.r8')::uuid), true, null, false);
select is(pg_temp.told(current_setting('fm.r8')::uuid), 'MD:approval_requested,MD:approval_requested', 'nothing is told between two approvals');
select private.flow_apply_decision((select id from public.flow_approvals where run_id = current_setting('fm.r8')::uuid and status = 'pending'), false, null, true);
select is((select jsonb_agg(data - 'flow_name' - 'subject_name') from public.notifications where run_id = current_setting('fm.r8')::uuid and employee_id = pg_temp.emp('ST')),
  '[{"decision": "rejected", "auto": true}]'::jsonb, 'the second approval says no: told once, with who decided');
select set_config('fm.r9', pg_temp.mk(9, '{"start": "o", "nodes": {"o": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "e", "rejected": "e"}, "e": {"type": "end", "outcome": "completed"}}}')::text, true);
select private.flow_apply_decision((select id from public.flow_approvals where run_id = current_setting('fm.r9')::uuid), false, null, false);
select is(pg_temp.told(current_setting('fm.r9')::uuid), 'MD:approval_requested,ST:approval_decided:rejected', 'a neutral end still tells the answer');

update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('MD');
select is(pg_temp.told(pg_temp.mk(3, pg_temp.msg('{"recipients": [{"kind": "manager"}]}'))),
  'ST:request_completed', 'people who left hear nothing');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000033b0');
select is((select count(*)::int from public.notifications), 0, 'another firm reads none of it');
reset role;

select * from finish();
rollback;
