-- E-mail from HQ to firm owners: who may, the text, reminders, automation. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(45);

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-4000-a000-0000000085a0', 'fm-owner@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000085c1', 'fm-hq-view@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000085c2', 'fm-hq-all@example.invalid', now());
insert into public.hq_staff (user_id) select id from auth.users where email like 'fm-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000085c1', 'Posta gören'), ('20000000-0000-4000-a000-0000000085c2', 'Posta yazan');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000085c1', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000085c2', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000085c2', 'hq.tenants.mail'), ('20000000-0000-4000-a000-0000000085c2', 'hq.email_templates.edit'),
  ('20000000-0000-4000-a000-0000000085c2', 'hq.automations.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000085c1', '20000000-0000-4000-a000-0000000085c1'),
  ('00000000-0000-4000-a000-0000000085c2', '20000000-0000-4000-a000-0000000085c2');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', case when uid = '' then '' else jsonb_build_object('sub',
    '00000000-0000-4000-a000-0000000085' || uid, 'role', 'authenticated', 'aal', 'aal2')::text end, true)
$$;
create function pg_temp.firm(slug text, age int) returns uuid language plpgsql security definer as $$
declare v uuid := public.create_tenant_with_owner('Posta ' || slug, slug, '00000000-0000-4000-a000-0000000085a0');
begin
  update public.tenants set created_at = now() - make_interval(days => age), trial_ends_at = now() + interval '5 days' where id = v;
  insert into private.tenant_care (tenant_id, tags) values (v, '{fm-test}') on conflict (tenant_id) do update set tags = excluded.tags;
  return v;
end $$;
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
create function pg_temp.mails(slug text) returns int language sql security definer as $$
  select count(*)::int from private.outbox where template = 'firm_message' and tenant_id = pg_temp.tid($1)
$$;
create function pg_temp.tpl(k text) returns uuid language sql security definer as $$
  select id from public.firm_email_templates where system_key = k or title = k
$$;
create function pg_temp.send(key int, slug text, subject text, body text, tpl uuid default null) returns void language sql as $$
  select public.hq_send_firm_mail(('30000000-0000-4000-a000-00000000850' || key)::uuid, pg_temp.tid(slug), tpl, subject, body)
$$;

select pg_temp.firm('fm-one', 1);
select pg_temp.firm('fm-three', 3);
select pg_temp.firm('fm-five', 5);
select pg_temp.firm('fm-seven', 7);
select pg_temp.firm('fm-hidden', 3);
select pg_temp.firm('fm-locked', 7);
update public.tenants set setup_hidden_at = now() where slug = 'fm-hidden';
update public.tenants set status = 'locked' where slug = 'fm-locked';

-- Who may.
set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select public.hq_firm_mails(pg_temp.tid('fm-one'))$$, '42501', null, 'a firm may not read what HQ sent');
select throws_ok($$select pg_temp.send(1, 'fm-one', 'Konu', 'Metin')$$, '42501', null, 'nor send');
select is((select count(*)::int from public.firm_email_templates), 0, 'nor read the templates');
select pg_temp.as_user('c1');
select isnt((select count(*)::int from public.firm_email_templates), 0, 'HQ that opens firms reads the templates');
select throws_ok($$select pg_temp.send(1, 'fm-one', 'Konu', 'Metin')$$, '42501', null, 'but needs hq.tenants.mail to send');
select throws_ok($$insert into public.firm_email_templates (title, subject, body) values ('x', 'y', 'z')$$, '42501', null, 'and hq.email_templates.edit to add a template');
update public.firm_email_templates set title = 'Değişti';
reset role;
select is((select count(*)::int from public.firm_email_templates where title = 'Değişti'), 0, 'or to change one');

-- Templates.
set local role authenticated;
select pg_temp.as_user('c2');
select lives_ok($$insert into public.firm_email_templates (title, subject, body) values ('Deneme şablonu', '{{firma}} için', 'Merhaba {{ad}}')$$, 'a template is added');
select throws_ok($$insert into public.firm_email_templates (title, subject, body) values ('x', 'y', 'Merhaba {{soyad}}')$$, '23514', null, 'an unknown field is refused');
select throws_ok($$insert into public.firm_email_templates (title, subject, body) values ('x', E'a\nb', 'z')$$, '23514', null, 'a subject is one line');
select lives_ok($$update public.firm_email_templates set html = '<h1>{{konu}}</h1><p>{{metin}}</p><a href="{{panel}}">{{firma}}, {{ad}}</a>'
  where title = 'Deneme şablonu'$$, 'a design is added');
create function pg_temp.html(h text) returns text language sql as $$
  select format('update public.firm_email_templates set html = %L where title = ''Deneme şablonu''', '<p>{{metin}}</p>' || h) $$;
select throws_ok($$update public.firm_email_templates set html = '<p>x</p>' where title = 'Deneme şablonu'$$, '23514', null, 'a design needs the text');
select throws_ok(pg_temp.html('<script>x</script>'), '23514', null, 'no script');
select throws_ok(pg_temp.html('<form action="https://x.test">'), '23514', null, 'no form');
select throws_ok(pg_temp.html('<img src="https://x.test/a.png" onerror="x">'), '23514', null, 'no handler');
select throws_ok(pg_temp.html('<a href="javascript:x">'), '23514', null, 'no javascript link');
select throws_ok(pg_temp.html('<a href=http://x.test>'), '23514', null, 'no plain http link');
select throws_ok(pg_temp.html('{{soyad}}'), '23514', null, 'no unknown field');
select ok(private.firm_html_ok('{{metin}}<a href="https://x.test">x</a><a href=''{{panel}}''>y</a>'), 'https and panel links are fine');
delete from public.firm_email_templates where system_key = 'setup_reminder';
select isnt(pg_temp.tpl('setup_reminder'), null, 'the reminder cannot be deleted');

-- By hand.
select pg_temp.send(1, 'fm-one', '{{firma}} hakkında', E'Merhaba {{ad}},\nnasılsınız?', pg_temp.tpl('Deneme şablonu'));
select pg_temp.send(1, 'fm-one', 'İkinci tıklama', 'Metin');
select is(pg_temp.mails('fm-one'), 1, 'the same key sends once');
select is((select m - 'id' - 'at' - 'by' from jsonb_array_elements(public.hq_firm_mails(pg_temp.tid('fm-one')) -> 'mails') m),
  jsonb_build_object('title', 'Deneme şablonu', 'subject', 'Posta fm-one hakkında', 'source', 'staff', 'rule', null, 'status', 'pending', 'designed', true,
    'body', E'Merhaba ' || (public.hq_firm_mails(pg_temp.tid('fm-one')) ->> 'name') || E',\nnasılsınız?'), 'the history shows the filled text');
create function pg_temp.sent(slug text) returns jsonb language sql as $$
  select public.hq_firm_mail_html(pg_temp.tid(slug), (public.hq_firm_mails(pg_temp.tid(slug)) #>> '{mails,0,id}')::uuid) $$;
select is(pg_temp.sent('fm-one') - 'name', jsonb_build_object('firm', 'Posta fm-one',
  'html', '<h1>{{konu}}</h1><p>{{metin}}</p><a href="{{panel}}">{{firma}}, {{ad}}</a>'), 'and the design it went with');
select pg_temp.as_user('a0');
select throws_ok($$select public.hq_firm_mail_html(pg_temp.tid('fm-one'), gen_random_uuid())$$, '42501', null, 'which a firm may not read');
select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.send(2, 'fm-one', 'Konu', 'Merhaba {{soyad}}')$$, '22023', null, 'an unknown field is not sent');
select ok(exists (select 1 from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('fm-one'))) e
  where e ->> 'kind' = 'mail' and e ->> 'text' = 'Posta fm-one hakkında'), 'it is on the timeline');
select lives_ok($$select pg_temp.send(3, 'fm-locked', 'Konu', 'Metin')$$, 'a locked firm can be written to');
reset role;
create temp table claimed as select * from public.claim_outbox(100);
select ok((select not data ? 'html' from claimed where template = 'firm_message' and tenant_slug = 'fm-locked'), 'a mail without a template has no design');
select is((select to_email from claimed where template = 'firm_message' and tenant_slug = 'fm-locked'), 'fm-owner@example.invalid',
  'and the mail leaves for the owner');

-- Setup reminder.
select private.remind_setup();
select private.remind_setup();
select is(pg_temp.mails('fm-three'), 1, 'day 3: reminded once');
select is((select data ->> 'html' from private.outbox where template = 'firm_message' and tenant_id = pg_temp.tid('fm-three')),
  (select html from public.firm_email_templates where system_key = 'setup_reminder'), 'with the design of the template');
select is(pg_temp.mails('fm-seven'), 1, 'day 7: reminded once');
select is(pg_temp.mails('fm-five'), 0, 'day 5: not');
select is(pg_temp.mails('fm-hidden'), 0, 'not when the owner hid the list');
select is(pg_temp.mails('fm-locked'), 1, 'not when locked');
update public.tenants set created_at = now() - interval '4 days' where slug = 'fm-three';
update private.outbox set created_at = now() - interval '3 days' where template = 'firm_message';
select private.remind_setup();
select is(pg_temp.mails('fm-three'), 1, 'the next day does not repeat it');
update public.tenants set created_at = now() - interval '7 days' where slug = 'fm-three';
select private.remind_setup();
select is(pg_temp.mails('fm-three'), 2, 'day 7 is the second and last');

-- Automation.
set local role authenticated;
select pg_temp.as_user('c2');
create temp table rule as select public.hq_save_automation(null, jsonb_build_object('name', 'Düşük puan', 'event', 'low_rating', 'threshold', 2,
  'conditions', '{"tags": ["fm-test"]}'::jsonb, 'actions', jsonb_build_object('firm_email', pg_temp.tpl('Deneme şablonu'))), true, true) as id;
select throws_ok($$select public.hq_save_automation(null, '{"name": "x", "event": "at_risk", "threshold": null, "conditions": {},
  "actions": {"firm_email": "00000000-0000-4000-a000-000000000000"}}', true, true)$$, '22023', null, 'a rule needs an existing template');
select throws_ok($$delete from public.firm_email_templates where title = 'Deneme şablonu'$$, '23503', null, 'a template in use cannot be deleted');
reset role;
insert into private.support_tickets (id, tenant_id, opened_by, subject, category, priority, status, rating, rated_at, resolved_at)
select ('30000000-0000-4000-a000-00000000851' || n)::uuid, pg_temp.tid('fm-five'), '00000000-0000-4000-a000-0000000085a0', 'Kayıt ' || n,
  'problem', 'normal', 'resolved', 1, now() + interval '1 second', now() from generate_series(1, 2) n;
select private.run_automations();
select is(pg_temp.mails('fm-five'), 1, 'two low ratings, one mail in 30 days');
select is((select array_agg(results ->> 'firm_email' order by results ->> 'firm_email') from private.automation_runs
  where tenant_id = pg_temp.tid('fm-five')), '{done,recent}'::text[], 'the second run says why');
select is((select data ->> 'subject' from private.outbox where template = 'firm_message' and tenant_id = pg_temp.tid('fm-five')), 'Posta fm-five için', 'with the filled subject');
select ok((select data ->> 'html' like '<h1>%' from private.outbox where template = 'firm_message' and tenant_id = pg_temp.tid('fm-five')), 'and the design');

-- Setup complete: the reminder is refused, other mails are not.
create or replace function private.setup_state(p_tenant_id uuid) returns table (step text, done boolean)
language sql stable security definer set search_path = '' as $$ select 'profile', true $$;
set local role authenticated;
select pg_temp.as_user('c2');
select throws_ok($$select pg_temp.send(4, 'fm-one', 'Konu', 'Metin', pg_temp.tpl('setup_reminder'))$$, '55000', null, 'no reminder for a finished setup');
select lives_ok($$select pg_temp.send(5, 'fm-one', 'Konu', 'Metin')$$, 'a free text still goes');

select * from finish();
rollback;
