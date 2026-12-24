-- System e-mail texts: who may, versions, back to the default, two editors. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-4000-a000-0000000086a0', 'et-owner@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086c1', 'et-hq-view@example.invalid', now()),
  ('00000000-0000-4000-a000-0000000086c2', 'et-hq-edit@example.invalid', now());
select public.create_tenant_with_owner('Şablon Deneme', 'et-firm', '00000000-0000-4000-a000-0000000086a0');
insert into public.hq_staff (user_id) select id from auth.users where email like 'et-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000086c1', 'Şablon görmeyen'), ('20000000-0000-4000-a000-0000000086c2', 'Şablon yazan');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000086c1', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000086c2', 'hq.email_templates.edit');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000086c1', '20000000-0000-4000-a000-0000000086c1'),
  ('00000000-0000-4000-a000-0000000086c2', '20000000-0000-4000-a000-0000000086c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000086' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
create function pg_temp.save(base bigint, html text, subject text default 'Konu') returns bigint language sql as $$
  select public.hq_save_email_template('zz_test', base, subject, html, case when html is not null then 'Metin' end)
$$;
-- What a mail that leaves now would use.
create function pg_temp.used() returns text language sql security definer as $$ select html from public.email_template('zz_test') $$;

-- Who may.
set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select * from public.hq_email_templates()$$, '42501', null, 'a firm owner may not read');
select throws_ok($$select pg_temp.save(null, '<p>x</p>')$$, '42501', null, 'nor save');
select throws_ok($$select * from public.email_template('zz_test')$$, '42501', null, 'the BFF function is closed to browsers');
select throws_ok($$select * from private.email_template_versions$$, '42501', null, 'and so is the table');
select throws_ok($$insert into private.email_template_versions (key) values ('zz_test')$$, '42501', null, 'for writing too');
select pg_temp.as_user('c1');
select throws_ok($$select * from public.hq_email_templates('zz_test')$$, '42501', null, 'HQ without the permission may not read');
select throws_ok($$select pg_temp.save(null, '<p>x</p>')$$, '42501', null, 'nor save');
select pg_temp.as_user('c2', 'aal1');
select throws_ok($$select pg_temp.save(null, '<p>x</p>')$$, '42501', null, 'the second factor is needed');

-- Versions.
select pg_temp.as_user('c2');
select is(pg_temp.used(), null, 'nothing saved: the default');
create temp table v as select pg_temp.save(null, '<p>bir</p>') as one, null::bigint as two;
select is(pg_temp.used(), '<p>bir</p>', 'a saved text is in use');
select throws_ok($$select pg_temp.save(null, '<p>öteki</p>')$$, '55000', null, 'an editor with an older version does not overwrite');
update v set two = pg_temp.save(one, '<p>iki</p>');
select is(pg_temp.used(), '<p>iki</p>', 'the newest text is in use');
select is(pg_temp.save((select two from v), '<p>iki</p>', ' Konu '), (select two from v), 'the same text adds no version');
select is((select array_agg(html order by id desc) from public.hq_email_templates('zz_test')), '{<p>iki</p>,<p>bir</p>}'::text[], 'the history is newest first');
select is((select author from public.hq_email_templates('zz_test') limit 1), 'et-hq-edit@example.invalid', 'and says who');
select lives_ok($$select pg_temp.save((select two from v), null, null)$$, 'back to the default');
select is(pg_temp.used(), null, 'the default is in use');
select is((select is_default from public.hq_email_templates() where key = 'zz_test'), true, 'the list says so');
select is((select count(*)::int from public.hq_email_templates('zz_test')), 3, 'older texts stay');

-- What a text may be.
create temp table l as select max(id) as id from public.hq_email_templates('zz_test');
select throws_ok($$select pg_temp.save((select id from l), '<p>x</p>', E'a\nb')$$, '23514', null, 'a subject is one line');
select throws_ok($$select pg_temp.save((select id from l), ' ')$$, '23514', null, 'an empty text is refused');
select throws_ok($$select pg_temp.save((select id from l), '<p>x</p>', null)$$, '23514', null, 'a half text is refused');
select throws_ok($$select pg_temp.save((select id from l), repeat('x', 100001))$$, '23514', null, 'so is a huge one');
reset role;
select is((select count(*)::int from public.audit_log where table_name = 'email_template_versions'
  and actor_user_id = '00000000-0000-4000-a000-0000000086c2'), 3, 'every version is in the audit log');

select * from finish();
rollback;
