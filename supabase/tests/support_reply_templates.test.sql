-- Reply templates of the support team: who reads and writes them. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000005aa0', 'sr-owner@example.invalid'),
  ('00000000-0000-4000-a000-000000005ac0', 'sr-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-000000005ac1', 'sr-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-000000005ac2', 'sr-hq-manage@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'sr-test', '00000000-0000-4000-a000-000000005aa0');
insert into public.hq_staff (user_id) select id from auth.users where email like 'sr-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-000000005ac1', 'Şablon izleme deneme'), ('20000000-0000-4000-a000-000000005ac2', 'Şablon yönetme deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-000000005ac1', 'hq.support.view'), ('20000000-0000-4000-a000-000000005ac2', 'hq.support.manage');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-000000005ac1', '20000000-0000-4000-a000-000000005ac1'),
  ('00000000-0000-4000-a000-000000005ac2', '20000000-0000-4000-a000-000000005ac2');
create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-000000005a' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
delete from public.support_reply_templates;
set local role authenticated;

select pg_temp.as_user('c2', 'aal2');
select lives_ok($$insert into public.support_reply_templates (title, body) values ('Çözüldü', 'Merhaba {{ad}}')$$, 'the support team writes templates');
select throws_ok($$insert into public.support_reply_templates (title, body) values (' ', 'x')$$, '23514', null, 'a template needs a title');
select throws_ok($$insert into public.support_reply_templates (title, body) values ('x', ' ')$$, '23514', null, 'and a text');
select isnt_empty($$update public.support_reply_templates set body = 'Merhaba' returning 1$$, 'and changes them');
select pg_temp.as_user('c2');
select is_empty($$select 1 from public.support_reply_templates$$, 'not without the second factor');
select pg_temp.as_user('c1', 'aal2');
select is((select count(*)::int from public.support_reply_templates), 1, 'the view permission reads them');
select throws_ok($$insert into public.support_reply_templates (title, body) values ('x', 'x')$$, '42501', null, 'but adds none');
select is_empty($$update public.support_reply_templates set body = 'x' returning 1$$, 'changes none');
select is_empty($$delete from public.support_reply_templates returning 1$$, 'and deletes none');
select pg_temp.as_user('a0');
select is_empty($$select 1 from public.support_reply_templates$$, 'a firm reads none');
select throws_ok($$insert into public.support_reply_templates (title, body) values ('x', 'x')$$, '42501', null, 'and adds none');

select * from finish();
rollback;
