-- HQ on many firms at once: owner, tags, tasks and mail; closed to firms and to HQ without the permission. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(26);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000074a0', 'bf-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000074c1', 'bf-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000074c2', 'bf-hq-all@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'bf-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000074c1', 'Toplu gören'), ('20000000-0000-4000-a000-0000000074c2', 'Toplu yapan');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000074c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000074c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000074c2', 'hq.tenants.care'),
  ('20000000-0000-4000-a000-0000000074c2', 'hq.tenants.mail');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000074c1', '20000000-0000-4000-a000-0000000074c1'),
  ('00000000-0000-4000-a000-0000000074c2', '20000000-0000-4000-a000-0000000074c2');
create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000074' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
select create_tenant_with_owner('Toplu Bir', 'bf-one', '00000000-0000-4000-a000-0000000074a0');
select create_tenant_with_owner('Toplu İki', 'bf-two', '00000000-0000-4000-a000-0000000074a0');
create function pg_temp.ids() returns uuid[] language sql security definer as $$
  select array_agg(id order by slug) from public.tenants where slug in ('bf-one', 'bf-two')
$$;
create function pg_temp.tags(p_slug text) returns text language sql security definer as $$
  select array_to_string(c.tags, ',') from private.tenant_care c join public.tenants t on t.id = c.tenant_id where t.slug = p_slug
$$;
create function pg_temp.owners() returns integer language sql security definer as $$
  select count(*)::int from private.tenant_care where tenant_id = any (pg_temp.ids())
    and owner_id = '00000000-0000-4000-a000-0000000074c2'
$$;
create function pg_temp.mails() returns integer language sql security definer as $$
  select count(*)::int from private.outbox where tenant_id = any (pg_temp.ids()) and template = 'firm_message'
$$;
create function pg_temp.mail(p_key text) returns text language sql as $$
  select format('select public.hq_bulk_firm_mail(%L, pg_temp.ids(), null, ''{{firma}} için'', ''Merhaba {{ad}}'')', p_key)
$$;
insert into private.tenant_care (tenant_id, tags) values ((pg_temp.ids())[1], '{Pilot}')
  on conflict (tenant_id) do update set tags = excluded.tags, owner_id = null;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, ''x'', null)', '42501', null, 'a firm owner may not tag firms');
select throws_ok(pg_temp.mail('74000000-0000-4000-a000-000000000001'), '42501', null, 'nor write to them');
select throws_ok('select public.hq_care_staff()', '42501', null, 'nor read the HQ team');
select is(private.can_join_hq_tenants_topic('hq:tenants'), false, 'nor listen to firm changes');
select pg_temp.as_user('c1');
select throws_ok('select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, ''x'', null)', '42501', null, 'seeing firms is not enough to tag');
select throws_ok('select public.hq_bulk_tenant_task(pg_temp.ids(), ''Ara'', current_date, null)', '42501', null, 'nor to add tasks');
select throws_ok(pg_temp.mail('74000000-0000-4000-a000-000000000001'), '42501', null, 'nor to write');
select is(private.can_join_hq_tenants_topic('hq:tenants'), true, 'but it is enough to listen');
select is(private.can_join_hq_tenants_topic('hq:support'), false, 'to this topic only');
select pg_temp.as_user('c2', 'aal1');
select throws_ok('select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, ''x'', null)', '42501', null, 'nothing without the second factor');
select throws_ok(pg_temp.mail('74000000-0000-4000-a000-000000000001'), '42501', null, 'no mail either');

select pg_temp.as_user('c2');
select throws_ok('select public.hq_bulk_tenant_care(''{}'', false, null, ''x'', null)', '22023', null, 'at least one firm');
select lives_ok('select public.hq_bulk_tenant_care(pg_temp.ids(), true, ''00000000-0000-4000-a000-0000000074c2'', null, null)', 'one person for both firms');
select is(pg_temp.owners(), 2, 'both have the person');
select is(pg_temp.tags('bf-one'), 'Pilot', 'the tags stay');
select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, 'Fuar', null);
select is(pg_temp.tags('bf-one') || ' ' || pg_temp.tags('bf-two'), 'Pilot,Fuar Fuar', 'a tag joins the ones there');
select is(pg_temp.owners(), 2, 'the person stays');
select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, null, 'pilot');
select is(pg_temp.tags('bf-one') || ' ' || pg_temp.tags('bf-two'), 'Fuar Fuar', 'a tag leaves where it is, whatever its case');

select public.hq_bulk_tenant_task(pg_temp.ids(), 'Fuar sonrası ara', current_date, '00000000-0000-4000-a000-0000000074c2');
select is((select count(*)::int from jsonb_array_elements(public.hq_my_tenant_tasks()) x where x ->> 'title' = 'Fuar sonrası ara'), 2, 'a task for each firm');

select is(public.hq_bulk_firm_mail('74000000-0000-4000-a000-000000000001', pg_temp.ids(),
    (select id from public.firm_email_templates where system_key = 'setup_reminder'), '{{firma}} için', 'Merhaba {{ad}}'),
  '{"sent": 2, "skipped": 0}', 'both firms get the mail');
select is(pg_temp.mails(), 2, 'one mail for each');
select lives_ok(pg_temp.mail('74000000-0000-4000-a000-000000000001'), 'a retry is fine');
select is(pg_temp.mails(), 2, 'and writes to nobody twice');
reset role;
select is((select count(*)::int from private.outbox where tenant_id = any (pg_temp.ids()) and template = 'firm_message' and data ->> 'html' like '%{{metin}}%'), 2, 'the mails carry the design of the template');
create temp table told as select count(*)::int as n from realtime.messages where topic = 'hq:tenants';
select set_config('motivera.hq_told', '', true);
set local role authenticated;
select public.hq_bulk_tenant_care(pg_temp.ids(), false, null, 'Yeni', null);
reset role;
select is((select count(*)::int from realtime.messages where topic = 'hq:tenants') - (select n from told), 1, 'open HQ pages are told once');
select set_config('motivera.hq_told', '', true);
update public.tenants set name = name where false;
select is((select count(*)::int from realtime.messages where topic = 'hq:tenants') - (select n from told), 1, 'and not when nothing changed');

select * from finish();
rollback;
