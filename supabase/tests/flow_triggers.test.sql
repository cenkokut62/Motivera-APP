-- Flow triggers (doc §8.1, decisions 2026-12-25). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(28);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000079a0', 'tr-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000079a2', 'tr-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000079a3', 'tr-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000079b0', 'tr-other@example.invalid');
select create_tenant_with_owner('Tetik Gıda', 'tr-test-a', '00000000-0000-4000-a000-0000000079a0');
select create_tenant_with_owner('Tetik Yapı', 'tr-test-b', '00000000-0000-4000-a000-0000000079b0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'tr-test-a' and u.email in ('tr-mgr@example.invalid', 'tr-staff@example.invalid');

create function pg_temp.tid() returns uuid language sql as $$
  select id from public.tenants where slug = 'tr-test-a'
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
select '50000000-0000-4000-a000-0000000079a1', d.id, 'Satış Müdürü' from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id) select
  '50000000-0000-4000-a000-0000000079a2', d.id, 'Satış Uzmanı', '50000000-0000-4000-a000-0000000079a1'
  from public.departments d where d.tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000079a1', 'MD', 'Selin', 'Koç', current_date - 900, 'indefinite', '00000000-0000-4000-a000-0000000079a2');

-- Flow n: one manager approval, started as p_trigger says.
create function pg_temp.mkflow(n int, p_trigger jsonb) returns void language plpgsql as $f$
declare v_flow uuid := ('30000000-0000-4000-a000-00000000790' || n)::uuid;
begin
  insert into public.flows (id, tenant_id, name) values (v_flow, pg_temp.tid(), 'Tetik ' || n);
  insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
  values (pg_temp.tid(), v_flow, jsonb_build_object('start', 'onay', 'trigger', p_trigger, 'nodes', '{
    "onay": {"type": "approval", "approvers": [{"kind": "manager"}], "approved": "ok", "rejected": "ret"},
    "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}'::jsonb),
    'published', 1, now());
end $f$;
select pg_temp.mkflow(1, '{"kind": "hired"}');
select pg_temp.mkflow(2, '{"kind": "status", "status": "on_leave"}');
select pg_temp.mkflow(3, '{"kind": "date", "field": "contract_end_date", "offset_days": -30}');
select pg_temp.mkflow(4, '{"kind": "manual"}');

create function pg_temp.queued(n int) returns bigint language sql as $$
  select count(*) from private.flow_starts where flow_id = ('30000000-0000-4000-a000-00000000790' || n)::uuid
$$;

-- A new person is queued, not started inside the save.
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, contract_end_date, user_id) values
  ('50000000-0000-4000-a000-0000000079a2', 'ST', 'Burak', 'Yıldız', current_date, 'fixed_term', current_date + 20,
   '00000000-0000-4000-a000-0000000079a3');
select is(pg_temp.queued(1), 1::bigint, 'a new card queues the hire flow');
select is((select count(*) from public.flow_runs where tenant_id = pg_temp.tid()), 0::bigint, 'nothing runs inside the save');

select set_config('motivera.import', '1', true);
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
values ('50000000-0000-4000-a000-0000000079a2', 'IM', 'Ece', 'Aktar', current_date, 'indefinite');
select set_config('motivera.import', '0', true);
select is(pg_temp.queued(1), 1::bigint, 'an imported card does not');

select is(private.flow_start_tick(), 1, 'the tick starts it');
select is((select trigger || ':' || status from public.flow_runs where subject_employee_id = pg_temp.emp('ST')), 'hired:waiting',
  'the run says what started it and waits for the manager');
select is((select count(*) from public.notifications where employee_id = pg_temp.emp('ST')), 0::bigint, 'its subject is told nothing');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000079a3');
select is((select count(*) from public.my_requests(pg_temp.tid())), 0::bigint, 'and does not see it in their requests');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok(format($$set local role authenticated; select pg_temp.as_user('00000000-0000-4000-a000-0000000079a3');
  select * from public.request_timeline(%L)$$, (select id from public.flow_runs where subject_employee_id = pg_temp.emp('ST'))),
  '42501', 'forbidden', 'nor its history');
reset role;
select set_config('request.jwt.claims', '', true);

-- The approval ends the run; the subject still hears nothing.
select private.flow_apply_decision(a.id, false, null, false) from public.flow_approvals a where a.tenant_id = pg_temp.tid() and a.status = 'pending';
select is((select count(*) from public.notifications where employee_id = pg_temp.emp('ST')), 0::bigint, 'not even the outcome');

-- Status change
update public.employees set status = 'on_leave' where id = pg_temp.emp('ST');
select is(pg_temp.queued(2), 1::bigint, 'a status change queues its flow');
update public.employees set status = 'active' where id = pg_temp.emp('ST');
update public.employees set status = 'on_leave' where id = pg_temp.emp('ST');
select is(pg_temp.queued(2), 1::bigint, 'once a day');

-- Dates
select private.queue_date_flow_starts(current_date - 11);
select is(pg_temp.queued(3), 0::bigint, 'too early: nothing');
select private.queue_date_flow_starts(current_date);
select private.queue_date_flow_starts(current_date + 1);
select is(pg_temp.queued(3), 1::bigint, '30 days before, once, even when run again');
update public.flows set enabled = false where id = '30000000-0000-4000-a000-000000007903';
select private.flow_start_tick();
select is((select count(*) from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
  where v.flow_id = '30000000-0000-4000-a000-000000007903'), 0::bigint, 'a flow switched off meanwhile does not start');

-- By hand
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000079a0');
select lives_ok($$select public.start_flow_for('30000000-0000-4000-a000-000000007904', pg_temp.emp('ST'))$$, 'the owner starts one by hand');
select throws_ok($$select public.start_flow_for('30000000-0000-4000-a000-000000007904', pg_temp.emp('ST'))$$, '23505', null, 'not twice while it runs');
select throws_ok($$select public.start_flow_for('30000000-0000-4000-a000-000000007901', pg_temp.emp('ST'))$$, '22023', null, 'only manual flows');
select pg_temp.as_user('00000000-0000-4000-a000-0000000079a3');
select throws_ok($$select public.start_flow_for('30000000-0000-4000-a000-000000007904', pg_temp.emp('MD'))$$, '42501', 'forbidden', 'staff cannot');
select pg_temp.as_user('00000000-0000-4000-a000-0000000079b0');
select throws_ok($$select public.start_flow_for('30000000-0000-4000-a000-000000007904', pg_temp.emp('MD'))$$, '42501', 'forbidden', 'nor another firm');
reset role;
select set_config('request.jwt.claims', '', true);

-- An old hire date is not a new person; an import through create_employee is not either.
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
values ('50000000-0000-4000-a000-0000000079a2', 'OLD', 'Ali', 'Eski', current_date - 400, 'indefinite');
select is(pg_temp.queued(1), 1::bigint, 'an old hire date queues nothing');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000079a0');
select lives_ok($$select public.create_employee(jsonb_build_object('position_id', '50000000-0000-4000-a000-0000000079a2',
  'employee_no', 'XL', 'first_name', 'Can', 'last_name', 'Aktarım', 'hire_date', current_date, 'contract_type', 'indefinite',
  'imported', true), '{"mobile_phone": "+905321117900"}')$$, 'an imported card saves');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.queued(1), 1::bigint, 'and queues nothing');
select set_config('motivera.import', '0', true);

-- A changed day count starts nothing again for the same date.
update public.flows set enabled = true where id = '30000000-0000-4000-a000-000000007903';
update public.flow_versions set definition = jsonb_set(definition, '{trigger,offset_days}', '-45')
where flow_id = '30000000-0000-4000-a000-000000007903';
select private.queue_date_flow_starts(current_date);
select is(pg_temp.queued(3), 1::bigint, 'a new day count is not a new start');

-- A message step still reaches the subject, without pointing at the run.
select pg_temp.mkflow(5, '{"kind": "manual"}');
update public.flow_versions set definition = '{"start": "m", "trigger": {"kind": "manual"}, "nodes": {
  "m": {"type": "notify", "channel": "app", "recipients": [{"kind": "subject"}], "title": "Haber", "next": "e"},
  "e": {"type": "end", "outcome": "completed"}}}' where flow_id = '30000000-0000-4000-a000-000000007905';
select private.flow_start('30000000-0000-4000-a000-000000007905', pg_temp.emp('ST'), null, '{}');
select ok((select count(*) = 1 and bool_and(run_id is null and not data ? 'flow_name' and not data ? 'own')
  from public.notifications where employee_id = pg_temp.emp('ST') and kind = 'flow_message'), 'the message arrives bare');

-- Five failures leave a failed run the firm can see.
select pg_temp.mkflow(6, '{"kind": "hired"}');
update public.flow_versions set definition = '{"start": "c", "trigger": {"kind": "hired"}, "nodes": {
  "c": {"type": "compute", "assign": {"x": {"param": "YOK"}}, "next": "e"}, "e": {"type": "end", "outcome": "completed"}}}'
where flow_id = '30000000-0000-4000-a000-000000007906';
insert into private.flow_starts (tenant_id, flow_id, employee_id, kind, key, attempts)
values (pg_temp.tid(), '30000000-0000-4000-a000-000000007906', pg_temp.emp('ST'), 'hired', 'hired', 4);
select private.flow_start_tick();
select ok((select count(*) = 1 from public.flow_runs r join private.outbox o on o.run_id = r.id and o.template = 'flow_failed'
  join private.flow_starts s on s.run_id = r.id and s.done_at is not null
  where r.status = 'failed' and s.flow_id = '30000000-0000-4000-a000-000000007906'), 'a failed run and its mail');

-- Publishing rules
select throws_ok($$select private.flow_validate('{"start": "s", "trigger": {"kind": "manual"}, "form": {"fields": [{"key": "a", "label": "A", "type": "text"}]},
  "nodes": {"s": {"type": "end", "outcome": "completed"}}}')$$, '22023', null, 'no form on a flow that is not a request');
select throws_ok($$select private.flow_validate('{"start": "s", "trigger": {"kind": "date", "field": "birth_date", "offset_days": 1},
  "nodes": {"s": {"type": "end", "outcome": "completed"}}}')$$, '22023', null, 'only the listed dates');
select lives_ok($$select private.flow_validate('{"start": "s", "trigger": {"kind": "status", "status": "left"},
  "nodes": {"s": {"type": "end", "outcome": "completed"}}}')$$, 'a status flow publishes');

select * from finish();
rollback;
