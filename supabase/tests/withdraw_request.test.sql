-- Taking a request back: who and until when, what closes with it, and that nothing counts it afterwards. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'wr-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'wr-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'wr-manager@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'wr-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'wr-other@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'wr-test-a', '00000000-0000-4000-a000-0000000045a0');
select create_tenant_with_owner('Batı Gıda', 'wr-test-b', '00000000-0000-4000-a000-0000000045b0');
create function pg_temp.tid(s text default 'a') returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'wr-test-' || s
$$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid()
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000045' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a1', id, 'Genel Müdür' from public.departments where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id)
select '50000000-0000-4000-a000-0000000045a2', id, 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'::uuid from public.departments where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name, parent_position_id)
select '50000000-0000-4000-a000-0000000045a3', id, 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2'::uuid from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', '2020-01-02', 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', '2021-01-02', 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', '2022-01-02', 'indefinite', '00000000-0000-4000-a000-0000000045a3');

insert into private.push_tokens (token, user_id, platform)
values ('ExponentPushToken[wrtestwrtest1]', '00000000-0000-4000-a000-0000000045a2', 'ios');

-- a: manager; b: manager and GM, both; c: a wait. The read node is never reached: the leave calendar looks for it.
create function pg_temp.mkflow(n text, p_nodes jsonb) returns void language plpgsql as $f$
begin
  insert into public.flows (id, tenant_id, name) values (('30000000-0000-4000-a000-0000000045a' || n)::uuid, pg_temp.tid(), 'Akış ' || n);
  insert into public.flow_versions (id, tenant_id, flow_id, status, version, published_at, definition) values
    (('40000000-0000-4000-a000-0000000045a' || n)::uuid, pg_temp.tid(), ('30000000-0000-4000-a000-0000000045a' || n)::uuid, 'draft', null, null,
     jsonb_build_object('start', 'ilk',
       'form', '{"fields": [{"key": "tutar", "label": "Tutar", "type": "money"}]}'::jsonb,
       'nodes', p_nodes || '{"oku": {"type": "read", "source": "leave", "range": {"var": "input.tarih"}, "next": "ok"},
         "ok": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}'::jsonb));
  update public.flow_versions set status = 'published', version = 1, published_at = now()
  where id = ('40000000-0000-4000-a000-0000000045a' || n)::uuid;
end $f$;
select pg_temp.mkflow('1', '{"ilk": {"type": "approval", "approvers": [{"kind": "manager"}], "on_timeout": "reject", "approved": "ok", "rejected": "ret"}}');
select pg_temp.mkflow('2', jsonb_build_object('ilk', jsonb_build_object('type', 'approval', 'quorum', 'all', 'approved', 'ok', 'rejected', 'ret',
  'approvers', jsonb_build_array('{"kind": "manager"}'::jsonb, jsonb_build_object('kind', 'person', 'id', pg_temp.emp('GM'))))));
select pg_temp.mkflow('3', '{"ilk": {"type": "wait", "seconds": 60, "next": "ok"}}');
create function pg_temp.start(k text, n text, p_by text default 'a3') returns void language sql as $$
  select set_config('wr.' || k, private.flow_start(('30000000-0000-4000-a000-0000000045a' || n)::uuid, pg_temp.emp('ST'),
    ('00000000-0000-4000-a000-0000000045' || p_by)::uuid,
    '{"tutar": 5000, "tarih": {"from": "2027-03-01", "to": "2027-03-03"}}')::text, true)
$$;
create function pg_temp.run(k text) returns uuid language sql as $$ select current_setting('wr.' || k)::uuid $$;
create function pg_temp.appr(k text, no text) returns uuid language sql security definer as $$
  select id from public.flow_approvals where run_id = current_setting('wr.' || k)::uuid and approver_employee_id = pg_temp.emp(no)
$$;
create function pg_temp.can(k text) returns boolean language sql as $$
  select can_withdraw from public.my_requests(pg_temp.tid()) where id = current_setting('wr.' || k)::uuid
$$;

select pg_temp.start('a', '1');
select pg_temp.start('b', '2');
select pg_temp.start('c', '3');
select pg_temp.start('d', '1');
select pg_temp.start('e', '1');
select pg_temp.start('f', '1', 'a2');
insert into private.approval_links (token_hash, approval_id, expires_at) values (repeat('a', 64), pg_temp.appr('a', 'MD'), now() + interval '1 day');
insert into public.flow_exceptions (tenant_id, run_id, step_seq, node_id, employee_id, violations, due_at)
values (pg_temp.tid(), pg_temp.run('a'), 1, 'ilk', pg_temp.emp('ST'), '[]', now() + interval '1 day');

-- who
select ok(not has_function_privilege('anon', 'public.withdraw_request(uuid)', 'execute'), 'nobody without a session');
set local role authenticated;
select pg_temp.as_user('a2');
select throws_ok($$select public.withdraw_request(pg_temp.run('a'))$$, '42501', 'forbidden', 'the approver cannot take it back');
select throws_ok($$select public.withdraw_request(pg_temp.run('f'))$$, '42501', 'forbidden', 'nor someone who opened it for another person');
select pg_temp.as_user('b0');
select throws_ok($$select public.withdraw_request(pg_temp.run('a'))$$, '42501', 'forbidden', 'nor another firm');
select pg_temp.as_user('a3');
select throws_ok($$select public.withdraw_request(gen_random_uuid())$$, '42501', 'forbidden', 'an unknown request says the same');
select throws_ok($$select public.withdraw_request(pg_temp.run('f'))$$, '42501', 'forbidden', 'the owner did not open this one');
select is(pg_temp.can('f'), false, 'and the list says so');
select is(pg_temp.can('a'), true, 'their own open request can be taken back');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid(), '2027-03-01', '2027-03-31') where run_id = pg_temp.run('a')), 1, 'it stands in the leave calendar');

-- taking it back
select lives_ok($$select public.withdraw_request(pg_temp.run('a'))$$, 'the owner takes it back');
select is((select status || ':' || coalesce(outcome, '-') || ':' || can_withdraw from public.my_requests(pg_temp.tid()) where id = pg_temp.run('a')), 'cancelled:-:false', 'the list shows it');
select throws_ok($$select public.withdraw_request(pg_temp.run('a'))$$, '22023', 'Bu talep zaten geri çekildi', 'only once');
select is((select count(*)::int from public.leave_calendar(pg_temp.tid(), '2027-03-01', '2027-03-31') where run_id = pg_temp.run('a')), 0, 'it left the leave calendar');
select is((select string_agg(kind || ':' || coalesce(detail ->> 'status', ''), ',' order by at) from public.request_timeline(pg_temp.run('a')) where kind in ('finished', 'exception_expired', 'exception_cancelled')), 'finished:cancelled', 'its story ends with it');
select is((select count(*)::int from public.my_exceptions(pg_temp.tid())), 0, 'no exception offer is left');
reset role;
select ok((select ended_at is not null from public.flow_runs where id = pg_temp.run('a')), 'it has an end time');
select is((select status || ':' || (due_at is null) from public.flow_approvals where id = pg_temp.appr('a', 'MD')), 'cancelled:true', 'the approval is closed');
select is((select status from public.flow_exceptions where run_id = pg_temp.run('a')), 'cancelled', 'the offer is closed');
select results_eq($$select template from private.outbox where run_id = pg_temp.run('a') and status = 'pending'$$, array['request_withdrawn'], 'the approval mail and push stay home, the news goes');
select is((select string_agg(e.employee_no || ':' || (n.data ->> 'subject_name'), ',') from public.notifications n join public.employees e on e.id = n.employee_id
  where n.kind = 'request_withdrawn' and n.run_id = pg_temp.run('a')), 'MD:Burak Yıldız', 'the approver is told in the app');
select is((select data - 'title' from private.outbox where run_id = pg_temp.run('a') and channel = 'push'), '{}'::jsonb, 'and the push carries no name');

-- decisions and timers that come after it
set local role authenticated;
select pg_temp.as_user('a2');
select throws_ok($$select public.decide_approval(pg_temp.appr('a', 'MD'), true)$$, '22023', 'Bu talep geri çekildi', 'a late approval is refused');
select is((select count(*)::int from public.my_approvals(pg_temp.tid()) where run_id = pg_temp.run('a')), 0, 'and it left the inbox');
reset role;
select throws_ok($$select public.approval_link_decide(repeat('a', 64), true)$$, '22023', 'Bu talep geri çekildi', 'the mail link too');
set local role authenticated;
select pg_temp.as_user('a3');
select lives_ok($$select public.withdraw_request(pg_temp.run('c'))$$, 'a request that waits for a time can be taken back');
reset role;
select ok((select done_at is not null from private.flow_jobs where run_id = pg_temp.run('c')), 'its timer is closed');
update private.flow_jobs set done_at = null, due_at = now() - interval '1 minute' where run_id = pg_temp.run('c');
select private.flow_tick();
select private.flow_approval_tick();
select private.flow_exception_tick();
select results_eq($$select status from public.flow_runs where id in (pg_temp.run('a'), pg_temp.run('c'))$$, array['cancelled', 'cancelled'], 'a timer cannot wake it');

-- after a decision
set local role authenticated;
select pg_temp.as_user('a2');
select public.decide_approval(pg_temp.appr('b', 'MD'), true);
select public.decide_approval(pg_temp.appr('d', 'MD'), true);
select pg_temp.as_user('a3');
select is(pg_temp.can('b'), false, 'one of two approvals is enough to keep it');
select throws_ok($$select public.withdraw_request(pg_temp.run('b'))$$, '22023', 'İlk onay kararı verildiği için bu talep geri çekilemez', 'and the action agrees');
select throws_ok($$select public.withdraw_request(pg_temp.run('d'))$$, '22023', 'Bu talep sonuçlandığı için geri çekilemez', 'a finished one stays');
reset role;
update public.flow_approvals set due_at = now() - interval '1 minute' where id = pg_temp.appr('e', 'MD');
select private.flow_approval_tick();
set local role authenticated;
select throws_ok($$select public.withdraw_request(pg_temp.run('e'))$$, '22023', null, 'an automatic decision counts too');
reset role;
-- a hand over is not a decision
select pg_temp.start('g', '1');
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03' where id = pg_temp.emp('MD');
select private.flow_hand_over(pg_temp.emp('MD'));
set local role authenticated;
select pg_temp.as_user('a3');
select is(pg_temp.can('g'), true, 'a hand over to another approver is not a decision');
select lives_ok($$select public.withdraw_request(pg_temp.run('g'))$$, 'so it can still be taken back');
reset role;
select is((select string_agg(e.employee_no, ',') from public.notifications n join public.employees e on e.id = n.employee_id
  where n.kind = 'request_withdrawn' and n.run_id = pg_temp.run('g')), 'GM', 'only the one still asked is told');

-- reports, and the duplicate check that lets the person send it again
set local role authenticated;
select pg_temp.as_user('a0');
select is((select count(*)::int from public.money_request_report(pg_temp.tid(), current_date - 1, current_date + 1) where state = 'cancelled'), 0, 'the money report leaves it out');
select isnt((select count(*)::int from public.money_request_report(pg_temp.tid(), current_date - 1, current_date + 1)), 0, 'and keeps the others');
reset role;
update public.tenants set status = 'locked' where id = pg_temp.tid();
set local role authenticated;
select pg_temp.as_user('a3');
select throws_ok($$select public.withdraw_request(pg_temp.run('b'))$$, '42501', 'forbidden', 'a locked firm changes nothing');

select * from finish();
rollback;
