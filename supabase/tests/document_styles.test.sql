-- Document style of a firm. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000056a0', 'ds-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000056a1', 'ds-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000056a2', 'ds-mobile@example.invalid'),
  ('00000000-0000-4000-a000-0000000056b0', 'ds-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ds-test-a', '00000000-0000-4000-a000-0000000056a0');
select create_tenant_with_owner('Başka Firma', 'ds-test-b', '00000000-0000-4000-a000-0000000056b0');
create temp table ids as select slug as k, id from public.tenants where slug in ('ds-test-a', 'ds-test-b');
grant select on ids to authenticated;
create function pg_temp.tid(k text) returns uuid language sql as $$ select id from ids where ids.k = $1 $$;
insert into public.tenant_members (tenant_id, user_id) values
  (pg_temp.tid('ds-test-a'), '00000000-0000-4000-a000-0000000056a1'), (pg_temp.tid('ds-test-a'), '00000000-0000-4000-a000-0000000056a2');
insert into public.roles (tenant_id, name) values (pg_temp.tid('ds-test-a'), 'Panel');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'panel.access' from public.roles where tenant_id = pg_temp.tid('ds-test-a') and name = 'Panel';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000056a1', id from public.roles where tenant_id = pg_temp.tid('ds-test-a') and name = 'Panel';
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.tenant_document_styles'::regclass), 'row security is on');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000056a0');
select lives_ok($$insert into public.tenant_document_styles (tenant_id, footer_text) values (pg_temp.tid('ds-test-a'), 'Alt yazı')$$, 'the owner saves a style');
select lives_ok($$update public.tenant_document_styles set accent = '#1F6F5C', logo_position = 'center'$$, 'and changes it');
select throws_ok($$update public.tenant_document_styles set accent = 'red'$$, '23514', null, 'only the listed colours');
select throws_ok($$update public.tenant_document_styles set footer_text = repeat('a', 241)$$, '23514', null, 'the footer has a limit');
select throws_ok($$insert into public.tenant_document_styles (tenant_id) values (pg_temp.tid('ds-test-b'))$$, '42501', null, 'not for another firm');

select pg_temp.as_user('00000000-0000-4000-a000-0000000056a1');
select is((select footer_text from public.tenant_document_styles), 'Alt yazı', 'a panel user reads it');
update public.tenant_document_styles set footer_text = 'X';
select is((select footer_text from public.tenant_document_styles), 'Alt yazı', 'but does not change it');

select pg_temp.as_user('00000000-0000-4000-a000-0000000056a2');
select is((select count(*)::int from public.tenant_document_styles), 0, 'a member without panel.access reads nothing');
select pg_temp.as_user('00000000-0000-4000-a000-0000000056b0');
select is((select count(*)::int from public.tenant_document_styles), 0, 'another firm reads nothing');
update public.tenant_document_styles set footer_text = 'B';
reset role;
select is((select footer_text from public.tenant_document_styles where tenant_id = pg_temp.tid('ds-test-a')), 'Alt yazı', 'nor writes it');

select * from finish();
rollback;
