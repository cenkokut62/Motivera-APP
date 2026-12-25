-- Emergency advances (doc §10): approval, encrypted documents, consent, access, reminders. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000028a0', 'em-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a1', 'em-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a2', 'em-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000028a3', 'em-staff@example.invalid');
select create_tenant_with_owner('Deneme Lojistik', 'em-test-a', '00000000-0000-4000-a000-0000000028a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'em-test-a' and u.email in ('em-gm@example.invalid', 'em-mgr@example.invalid', 'em-staff@example.invalid');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('em-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('em-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('em-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000028a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('em-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000028a2', (select id from public.departments where tenant_id = pg_temp.tid('em-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000028a1'),
  ('50000000-0000-4000-a000-0000000028a3', (select id from public.departments where tenant_id = pg_temp.tid('em-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000028a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000028a1', 'GM', 'Kemal', 'Arslan', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000028a1'),
  ('50000000-0000-4000-a000-0000000028a2', 'MD', 'Selin', 'Koç', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000028a2'),
  ('50000000-0000-4000-a000-0000000028a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000028a3');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create function pg_temp.sim(p_flow uuid, p_input jsonb) returns jsonb language sql as $$
  select public.test_flow(p_flow, (select definition from public.flow_versions where flow_id = p_flow), pg_temp.emp('ST'), p_input)
$$;
grant execute on function pg_temp.sim(uuid, jsonb) to public;
create temp table ctx (flow uuid);
grant all on ctx to public;


insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000028b0', 'em-other@example.invalid');
select create_tenant_with_owner('Deneme Yapı', 'em-test-b', '00000000-0000-4000-a000-0000000028b0');

-- Approves every pending approval of the run as whoever it waits for.
create function pg_temp.approve(p_flow uuid) returns void language plpgsql security definer as $$
declare a record;
begin
  for i in 1..3 loop
    for a in select ap.id, e.user_id from public.flow_approvals ap join public.flow_runs r on r.id = ap.run_id
      join public.flow_versions v on v.id = r.flow_version_id join public.employees e on e.id = ap.approver_employee_id
      where v.flow_id = p_flow and ap.status = 'pending' loop
      perform pg_temp.as_user(a.user_id::text);
      perform public.decide_approval(a.id, true);
    end loop;
  end loop;
end $$;
grant execute on function pg_temp.approve(uuid) to public;

update public.tenants set payroll_data_enabled = true where id = pg_temp.tid('em-test-a');
-- An HR person who manages advances but may not see special data.
insert into public.roles (id, tenant_id, name) values ('70000000-0000-4000-a000-0000000028a1', pg_temp.tid('em-test-a'), 'Avans sorumlusu');
insert into public.role_permissions (tenant_id, role_id, permission_key) values (pg_temp.tid('em-test-a'), '70000000-0000-4000-a000-0000000028a1', 'advances.manage');
insert into public.role_assignments (tenant_id, user_id, role_id) values (pg_temp.tid('em-test-a'), '00000000-0000-4000-a000-0000000028a2', '70000000-0000-4000-a000-0000000028a1');
create temp table ids (k text primary key, id uuid);
-- The same request cannot be filed twice within ten minutes: move earlier ones back.
create function pg_temp.age() returns void language sql security definer as $$
  update public.flow_runs set started_at = started_at - interval '11 minutes' where tenant_id = pg_temp.tid('em-test-a')
$$;
grant execute on function pg_temp.age() to public;
grant all on ids to public;
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
insert into ctx (flow) select public.create_policy_from_template(pg_temp.tid('em-test-a'), 'advance', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select flow from ctx)));
delete from ctx;
insert into ctx select public.create_flow_from_template(pg_temp.tid('em-test-a'), 'emergency_advance', null);
select lives_ok($$select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)))$$, 'the template publishes');
select public.set_employee_salary(pg_temp.emp('ST'), '2026-01-01', 'monthly', 'TRY', 40000, 55000);

select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select pg_temp.age();
insert into ids select 'over', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 50000, "taksit": 6, "aciklama": "Sel"}');
select pg_temp.age();
insert into ids select 'fast', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 30000, "taksit": 2, "aciklama": "Yangın"}');
select pg_temp.age();
insert into ids select 'run', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 30000, "taksit": 4, "aciklama": "Ev hasarı"}');
reset role;
select is((select outcome from public.flow_runs where id = (select id from ids where k = 'over')), 'rejected', 'above one net salary (P-23)');
select is((select outcome from public.flow_runs where id = (select id from ids where k = 'fast')), 'rejected', 'two parts would pass the monthly cap (P-18)');
select is((select string_agg(e.employee_no, ',') from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
  where a.run_id = (select id from ids where k = 'run')), 'GM', 'only the top manager approves');

-- Switch off and no text: the request stands, nothing can be uploaded.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select is((select public.advance_document_state((select id from ids where k = 'run')) ->> 'can_upload'), 'false', 'closed by default');
select throws_ok($$select public.add_advance_document((select id from ids where k = 'run'), 'application/pdf', 'JVBERi0x', 1)$$, '55000', null, 'no upload while closed');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select public.publish_legal_text(pg_temp.tid('em-test-a'), 'advance_consent', repeat('Belge işlenmesine açık rıza metni. ', 3));
reset role;
update public.tenants set special_data_enabled = true where id = pg_temp.tid('em-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select throws_ok($$select public.add_advance_document((select id from ids where k = 'run'), 'application/pdf', 'JVBERi0x', null)$$, '55000', null, 'consent comes first');
select throws_ok($$select public.add_advance_document((select id from ids where k = 'run'), 'text/html', 'JVBERi0x', 1)$$, '22023', null, 'only pdf and photos');
select throws_ok($$select public.add_advance_document((select id from ids where k = 'run'), 'application/pdf', '<svg>', 1)$$, '22023', null, 'only base64');
insert into ids select 'doc', public.add_advance_document((select id from ids where k = 'run'), 'application/pdf', 'JVBERi0x', 1);
select is((select public.open_advance_document((select id from ids where k = 'doc')) ->> 'content'), 'JVBERi0x', 'the person opens their own');
reset role;
select ok((select position(convert_to('JVBERi0x', 'utf8') in content) = 0 from private.advance_documents), 'stored encrypted');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a1');
select is((select (s ->> 'status') || ' ' || jsonb_array_length(s -> 'documents') from public.advance_document_state((select id from ids where k = 'run')) s), 'uploaded 0', 'the approver sees a status only');
reset role;
insert into ids select 'appr', id from public.flow_approvals where run_id = (select id from ids where k = 'run');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a1');
select is((select public.advance_document_state((select id from ids where k = 'appr')) ->> 'status'), 'uploaded', 'also by approval id');
select throws_ok($$select public.open_advance_document((select id from ids where k = 'doc'))$$, '42501', null, 'the approver cannot open it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a2');
select throws_ok($$select public.open_advance_document((select id from ids where k = 'doc'))$$, '42501', null, 'managing advances is not enough');
select throws_ok($$select * from private.advance_documents$$, '42501', null, 'no direct reads');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028b0');
select throws_ok($$select public.open_advance_document((select id from ids where k = 'doc'))$$, '42501', null, 'another firm cannot open it');
select is((select public.advance_document_state((select id from ids where k = 'run'))), null, 'nor see the status');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select is((select public.open_advance_document((select id from ids where k = 'doc')) ->> 'mime'), 'application/pdf', 'the special-data permission opens it');
reset role;
select ok(exists (select 1 from public.audit_log where table_name = 'advance_documents' and action = 'reveal'), 'the opening is audited');
update public.tenants set special_data_enabled = false where id = pg_temp.tid('em-test-a');
set local role authenticated;
select throws_ok($$select public.open_advance_document((select id from ids where k = 'doc'))$$, '42501', null, 'switch off closes it');
reset role;
update public.tenants set special_data_enabled = true where id = pg_temp.tid('em-test-a');

set local role authenticated;
select pg_temp.approve((select flow from ctx));
reset role;
create temp table adv as select * from public.advances where run_id = (select id from ids where k = 'run');
grant select on adv to public;
select is((select kind || ' ' || installments || ' ' || (doc_due_on = current_date + 7)::text from adv), 'emergency 4 true', 'record with due date');
select is((select (private.flow_read(r, '{"type":"read","source":"advance","fields":{"n":"open"}}') ->> 'n')::int
  from public.flow_runs r where r.id = (select id from ids where k = 'over')), 0, 'not counted as an open salary advance');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select is((select doc_status from public.advance_list(pg_temp.tid('em-test-a'))), 'uploaded', 'the list shows it');
reset role;
select is(private.run_advance_documents(current_date + 6), 0, 'no reminder with a document');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select public.withdraw_advance_consent(pg_temp.tid('em-test-a'));
reset role;
select is((select count(*)::int from private.advance_documents), 0, 'withdrawal deletes the files');
select is(private.run_advance_documents(current_date + 6), 1, 'reminded');
select is(private.run_advance_documents(current_date + 6), 0, 'not twice a day');
select private.run_advance_documents(current_date + 9);
select ok(exists (select 1 from public.notifications where kind = 'advance_document' and (data ->> 'team')::boolean
  and employee_id = pg_temp.emp('MD')), 'overdue reaches who manages advances');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select throws_ok($$select public.mark_advance_document_seen((select id from adv))$$, '42501', null, 'not on their own');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a2');
select lives_ok($$select public.mark_advance_document_seen((select id from adv))$$, 'seen in hand, without any upload or consent');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select throws_ok($$select public.add_advance_document((select id from ids where k = 'run'), 'application/pdf', 'JVBERi0x', 1)$$, '55000', null, 'nothing more after seen');
reset role;
select is(private.run_advance_documents(current_date + 12), 0, 'reminders stop');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select public.pay_advance((select id from adv), current_date, null);
select is((select count(*)::int from public.advance_installments where advance_id = (select id from adv)), 4, 'deduction plan');

select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select pg_temp.age();
insert into ids select 'no', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 5000, "aciklama": "Onarım"}');
select public.add_advance_document((select id from ids where k = 'no'), 'image/png', 'iVBORw0K', 1);
reset role;
insert into ids select 'ap', id from public.flow_approvals where run_id = (select id from ids where k = 'no') and status = 'pending';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a1');
select public.decide_approval((select id from ids where k = 'ap'), false, 'Uygun değil');
reset role;
select is((select count(*)::int from private.advance_documents), 0, 'a rejected request keeps no file');

-- A full 5 MB file through the real functions, as the person; one byte more is refused.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select pg_temp.age();
select throws_ok($$select public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 1000, "taksit": 7, "aciklama": "Fazla taksit"}')$$, null, null, 'no more parts than P-25');
insert into ids select 'big', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 1000, "aciklama": "Büyük dosya"}');
create temp table t0 as select clock_timestamp() as at;
grant select on t0 to public;
select throws_ok($$select public.add_advance_document((select id from ids where k = 'big'), 'image/png', repeat('A', 6990512), 1)$$, '22023', null, 'above 5 MB');
insert into ids select 'bigdoc', public.add_advance_document((select id from ids where k = 'big'), 'image/png', repeat('A', 6990507) || '=', 1);
select is((select length(public.open_advance_document((select id from ids where k = 'bigdoc')) ->> 'content')), 6990508, 'a 5 MB file goes in and comes out');
select ok((select clock_timestamp() - at < interval '8 seconds' from t0), 'within the API time limit');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a2');
select throws_ok($$select public.remove_advance_document((select id from ids where k = 'bigdoc'))$$, '42501', null, 'managing advances cannot delete it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a0');
select lives_ok($$select public.remove_advance_document((select id from ids where k = 'bigdoc'))$$, 'the special-data editor deletes it');
reset role;

-- No salary to measure against: the request still reaches the approver.
update public.tenants set payroll_data_enabled = false where id = pg_temp.tid('em-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a3');
select pg_temp.age();
insert into ids select 'nopay', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 500000, "taksit": 2, "aciklama": "Maaş kapalı"}');
reset role;
update public.tenants set payroll_data_enabled = true where id = pg_temp.tid('em-test-a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a2');
select pg_temp.age();
insert into ids select 'norec', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 500000, "taksit": 2, "aciklama": "Maaş yok"}');
reset role;
select is((select string_agg(coalesce(r.outcome, r.status), ',' order by i.k) from public.flow_runs r join ids i on i.id = r.id where i.k in ('nopay', 'norec')), 'waiting,waiting', 'no salary does not reject');

-- Nobody above the requester: never their own approver; the deputy takes it, else the request is refused aloud.
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a1');
select pg_temp.age();
select throws_ok($$select public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 1000, "aciklama": "Vekilsiz"}')$$, '22023', null, 'top manager without a deputy');
reset role;
update public.employees set deputy_employee_id = pg_temp.emp('MD') where id = pg_temp.emp('GM');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000028a1');
insert into ids select 'gm', public.start_request(pg_temp.tid('em-test-a'), (select flow from ctx), '{"tutar": 1000, "aciklama": "Vekilli"}');
reset role;
select is((select string_agg(e.employee_no, ',') from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
  where a.run_id = (select id from ids where k = 'gm')), 'MD', 'the deputy approves the top manager');

update public.tenants set status = 'anonymized' where id = pg_temp.tid('em-test-a');
select is((select count(*)::int from private.advance_documents where tenant_id = pg_temp.tid('em-test-a')), 0, 'anonymization leaves no file');

select * from finish();
rollback;
