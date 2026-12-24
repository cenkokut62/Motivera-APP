-- HQ automation rules: who may, once per state, each action, the preview. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(33);

-- Firms of the live database stay out of the way: rules ask for the tag 'at-test'.
insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-4000-a000-0000000075a0', 'at-owner@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000075c1', 'at-hq-firms@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000075c2', 'at-hq-admin@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000075c3', 'at-hq-support@example.invalid', now());
insert into public.hq_staff (user_id) select id from auth.users where email like 'at-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000075c1', 'Oto firma'), ('20000000-0000-4000-a000-0000000075c2', 'Oto yönetim'),
  ('20000000-0000-4000-a000-0000000075c3', 'Oto yalnız otomasyon');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000075c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000075c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000075c2', 'hq.automations.manage'),
  ('20000000-0000-4000-a000-0000000075c3', 'hq.automations.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000075c1', '20000000-0000-4000-a000-0000000075c1'),
  ('00000000-0000-4000-a000-0000000075c2', '20000000-0000-4000-a000-0000000075c2'),
  ('00000000-0000-4000-a000-0000000075c3', '20000000-0000-4000-a000-0000000075c3');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', case when uid = '' then '' else jsonb_build_object('sub',
    '00000000-0000-4000-a000-0000000075' || uid, 'role', 'authenticated', 'aal', 'aal2')::text end, true)
$$;
create function pg_temp.firm(slug text, tags text[] default '{at-test}') returns uuid language plpgsql security definer as $$
declare v uuid := public.create_tenant_with_owner('Oto ' || slug, slug, '00000000-0000-4000-a000-0000000075a0');
begin
  insert into public.tenant_signups (tenant_id, owner_phone, email_domain, is_personal_email, employee_range, sector, title,
    referral_source, terms_version, terms_accepted_at, marketing_consent)
  values (v, '+90555' || lpad(floor(random() * 1e7)::int::text, 7, '0'), slug || '.invalid', false, '11-50', 'textile', 'İK', null, 'test', now(), false);
  insert into private.tenant_care (tenant_id, tags) values (v, tags) on conflict (tenant_id) do update set tags = excluded.tags;
  return v;
end $$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.rule(event text, threshold int, actions jsonb, conditions jsonb default '{}', name text default 'Kural')
returns jsonb language sql as $$
  select jsonb_build_object('name', name, 'event', event, 'threshold', threshold, 'actions', actions,
    'conditions', '{"tags": ["AT-test"]}'::jsonb || conditions)
$$;
create function pg_temp.runs(p_rule uuid) returns int language sql security definer as $$
  select count(*)::int from private.automation_runs where rule_id = p_rule and not skipped
$$;
create function pg_temp.tick() returns void language sql security definer as $$ select private.run_automations() $$;
create function pg_temp.ends(slug text, days int) returns void language sql security definer as $$
  update public.tenants set trial_ends_at = now() + make_interval(days => days) where tenants.slug = $1
$$;
create temp table ids (k text primary key, id uuid);
grant all on ids to authenticated;

update private.auto_assign_settings set enabled = false, role_ids = array['20000000-0000-4000-a000-0000000075c1']::uuid[];
select pg_temp.firm('at-one');
select pg_temp.firm('at-two');
select pg_temp.ends('at-one', 3);
select pg_temp.ends('at-two', 20);

-- Who may.
set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select public.hq_automations()', '42501', null, 'a firm may not read the rules');
select pg_temp.as_user('c1');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('at_risk', null, '{"tag": "x"}'), true, true)$$, '42501', null, 'nor HQ without the permission write them');
select pg_temp.as_user('c3');
select throws_ok($$select public.hq_preview_automation(null, pg_temp.rule('at_risk', null, '{"tag": "x"}'))$$, '42501', null, 'firm names need hq.tenants.view too');

-- What is refused.
select pg_temp.as_user('c2');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('trial_ending', 90, '{"tag": "x"}'), true, true)$$, '22023', null, 'days out of range');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('at_risk', null, '{}'), true, true)$$, '22023', null, 'nothing to do');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('at_risk', null, '{"sms": 1}'), true, true)$$, '22023', null, 'an unknown action');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('at_risk', null, '{"assign": "00000000-0000-4000-a000-0000000075c3"}'), true, true)$$, '22023', null, 'a person who may not open firms');
select throws_ok($$select public.hq_save_automation(null, pg_temp.rule('at_risk', null, '{"email": {"owner": false, "roles": []}}'), true, true)$$, '22023', null, 'a mail to nobody');

-- The preview, then all four actions.
insert into ids select 'trial', public.hq_save_automation(null, pg_temp.rule('trial_ending', 7,
  '{"assign": "turn", "tag": "Deneme bitiyor", "task": {"title": "Fiyat için ara", "days": 1, "to": "owner"}, "email": {"owner": true, "roles": ["20000000-0000-4000-a000-0000000075c2", "20000000-0000-4000-a000-0000000075c3"]}}',
  '{"owner": "none", "sectors": ["textile"], "plans": ["none"]}'), false, true);
select is(public.hq_preview_automation((select id from ids where k = 'trial'), pg_temp.rule('trial_ending', 7, '{"tag": "x"}')) - 'firms',
  '{"total": 1, "waiting": 1}'::jsonb, 'the preview counts the firm that is in the state');
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'trial')), 0, 'off: nothing happens');
select is(public.hq_save_automation(id, pg_temp.rule('trial_ending', 7,
  '{"assign": "turn", "tag": "Deneme bitiyor", "task": {"title": "Fiyat için ara", "days": 1, "to": "owner"}, "email": {"owner": true, "roles": ["20000000-0000-4000-a000-0000000075c2", "20000000-0000-4000-a000-0000000075c3"]}}',
  '{"owner": "none", "sectors": ["textile"], "plans": ["none"]}'), true, true), id, 'it is switched on for firms already there') from ids where k = 'trial';
select pg_temp.tick();
reset role;
select is((select results from private.automation_runs where tenant_id = pg_temp.tid('at-one') and rule_id = (select id from ids where k = 'trial')),
  '{"assign": "done", "tag": "done", "task": "done", "email": 2}'::jsonb, 'all four actions are done');
select is((select right(owner_id::text, 2) || array_to_string(tags, ',') from private.tenant_care where tenant_id = pg_temp.tid('at-one')),
  'c1at-test,Deneme bitiyor', 'the firm has a person in turn and the tag');
select is((select right(assignee_id::text, 2) || (due_on - (now() at time zone 'Europe/Istanbul')::date) from private.tenant_tasks where tenant_id = pg_temp.tid('at-one')),
  'c11', 'the task goes to that person for tomorrow');
select is((select array_agg(template || right(recipient ->> 'user_id', 2) order by template) from private.outbox where tenant_id = pg_temp.tid('at-one')),
  '{automation_alertc2,tenant_assignedc1}'::text[], 'each is told once; who may not open firms gets no mail');
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'trial')), 1, 'once per state, though its own work changed the condition');

-- Leaves the state, comes back: again. The person stays.
select pg_temp.ends('at-one', 20);
select pg_temp.tick();
select pg_temp.ends('at-one', 3);
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'trial')), 1, 'the condition counts when it comes back');
set local role authenticated;
select pg_temp.as_user('c2');
insert into ids select 'keep', public.hq_save_automation(null, pg_temp.rule('trial_ending', 7,
  '{"assign": "00000000-0000-4000-a000-0000000075c2", "tag": "deneme BİTİYOR"}'), true, true);
select pg_temp.tick();
select pg_temp.ends('at-one', 20);
select pg_temp.tick();
select pg_temp.ends('at-one', 3);
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'keep')), 2, 'back in the state: it works again');
reset role;
select is((select results ->> 'assign' from private.automation_runs where rule_id = (select id from ids where k = 'keep') limit 1), 'kept',
  'a person already chosen is kept');

-- Firms already there are left alone when HQ says so.
set local role authenticated;
select pg_temp.as_user('c2');
insert into ids select 'later', public.hq_save_automation(null, pg_temp.rule('trial_ending', 7, '{"tag": "Sonra"}'), true, false);
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'later')), 0, 'the firm that was there is left alone');
select pg_temp.ends('at-two', 5);
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'later')), 1, 'the next one is not');

-- Single moments count from now on.
insert into ids select 'new', public.hq_save_automation(null, pg_temp.rule('new_firm', null, '{"task": {"title": "Hoş geldin araması", "days": 0, "to": "none"}}'), true, true);
insert into ids select 'low', public.hq_save_automation(null, pg_temp.rule('low_rating', 2, '{"tag": "Memnuniyetsiz"}'), true, true);
reset role;
update private.automation_rules set enabled_at = now() + interval '1 second' where id = (select id from ids where k = 'new');
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'new')), 0, 'firms from before do not count as new');
update private.automation_rules set enabled_at = now() where id = (select id from ids where k = 'new');
insert into private.support_tickets (id, tenant_id, opened_by, subject, category, priority, status, rating, rated_at, resolved_at)
values ('30000000-0000-4000-a000-000000007501', pg_temp.tid('at-two'), '00000000-0000-4000-a000-0000000075a0', 'Giriş sorunu', 'problem', 'normal', 'resolved', 1, null, now());
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'new')), 2, 'new ones do');
select is(pg_temp.runs((select id from ids where k = 'low')), 0, 'an old rating does not count');
select pg_temp.as_user('a0');
select private.support_rate('30000000-0000-4000-a000-000000007501', 2);
select pg_temp.as_user('');
select pg_temp.tick();
select is(pg_temp.runs((select id from ids where k = 'low')), 1, 'a new low rating does');

-- Full tags, a failing rule, a locked firm.
update private.tenant_care set tags = array['at-test', '2', '3', '4', '5', '6', '7', '8', '9', '10'] where tenant_id = pg_temp.tid('at-two');
insert into private.automation_rules (name, event, threshold, conditions, actions, enabled_at) values
  ('Bozuk', 'at_risk', null, '{"tags": ["at-test"]}', '{"tag": "x", "task": {"title": "Ara", "days": "bozuk", "to": "none"}}', now()),
  ('Dolu', 'at_risk', null, '{"tags": ["at-test"]}', '{"tag": "On bir", "email": {"owner": false, "roles": ["20000000-0000-4000-a000-0000000075c2"]}}', now());
update public.tenants set status = 'locked' where slug = 'at-two';
select pg_temp.tick();
select is((select error || coalesce(results::text, '') from private.automation_runs where rule_name = 'Bozuk'), '22P02', 'a failure is kept with its code');
select is((select results from private.automation_runs where rule_name = 'Dolu'), '{"tag": "full", "email": 1}'::jsonb, 'and does not stop the next rule; an 11th tag is reported');
select is((select count(*)::int from public.claim_outbox(100) where template = 'automation_alert' and tenant_slug = 'at-two'), 2, 'mails about a locked firm go out');

-- The page, the timeline, the end.
set local role authenticated;
select pg_temp.as_user('c2');
select is((select (x ->> 'runs') || (x ->> 'failed') from jsonb_array_elements(public.hq_automations() -> 'rules') x where x ->> 'name' = 'Bozuk'), '11',
  'the page shows runs and failures');
select is((select count(*)::int from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('at-two'))) x where x ->> 'kind' = 'automation'), 6,
  'the timeline shows the six rules that worked, not the failed one');
select lives_ok($$select public.hq_delete_automation((select id from ids where k = 'keep'))$$, 'a rule is deleted');
reset role;
select is((select count(*)::int from private.automation_runs where tenant_id = pg_temp.tid('at-one') and rule_id is null), 2, 'what it did stays');
select is((select count(*)::int from public.audit_log where table_name = 'automation_rules' and action = 'delete' and tenant_id is null
  and record_id = (select id::text from ids where k = 'keep')), 1, 'in the audit log of HQ only');

select * from finish();
rollback;
