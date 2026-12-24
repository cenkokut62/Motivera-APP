-- New trial firms go to the HQ people of the chosen roles in turn. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000074a0', 'aa-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000074c0', 'aa-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000074c1', 'aa-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000074c2', 'aa-hq-both@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'aa-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000074c1', 'Atama firma'), ('20000000-0000-4000-a000-0000000074c2', 'Atama firma ve destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000074c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000074c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000074c2', 'hq.automations.manage'), ('20000000-0000-4000-a000-0000000074c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000074c1', '20000000-0000-4000-a000-0000000074c1'),
  ('00000000-0000-4000-a000-0000000074c2', '20000000-0000-4000-a000-0000000074c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000074' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
update auth.users set last_sign_in_at = now() where email in ('aa-hq-firms@example.invalid', 'aa-hq-both@example.invalid');
-- Never signed in, has the role: passed over. c0 is signed in but has no role.
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000074c3', 'aa-hq-new@example.invalid');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000074c3');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000074c3', '20000000-0000-4000-a000-0000000074c1');
update public.hq_staff set created_at = now() - interval '2 days' where user_id = '00000000-0000-4000-a000-0000000074c1';

create function pg_temp.signup(slug text) returns void language sql security definer as $$
  insert into public.tenant_signups (tenant_id, owner_phone, email_domain, is_personal_email, employee_range, sector, title,
    referral_source, terms_version, terms_accepted_at, marketing_consent)
  select public.create_tenant_with_owner('Atama ' || slug, slug, '00000000-0000-4000-a000-0000000074a0'),
    '+90555' || lpad(floor(random() * 1e7)::int::text, 7, '0'), slug || '.invalid', false, '11-50', 'other', 'İK', null, 'test', now(), false
$$;
create function pg_temp.got(slug text) returns text language sql security definer as $$
  select right(c.owner_id::text, 2) from public.tenants t left join private.tenant_care c on c.tenant_id = t.id where t.slug = $1
$$;
create function pg_temp.roles() returns uuid[] language sql as $$
  select array['20000000-0000-4000-a000-0000000074c1', '20000000-0000-4000-a000-0000000074c2']::uuid[]
$$;

select pg_temp.signup('aa-off');
select is(pg_temp.got('aa-off'), null, 'off: nobody is chosen');

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok('select public.hq_auto_assign()', '42501', null, 'a firm may not read the setting');
select pg_temp.as_user('c1');
select throws_ok('select public.hq_auto_assign()', '42501', null, 'nor HQ without the permission');
select throws_ok('select public.hq_set_auto_assign(true, pg_temp.roles())', '42501', null, 'nor change it');
select pg_temp.as_user('c2');
select throws_ok($$select public.hq_set_auto_assign(true, '{}')$$, '22023', null, 'it is not switched on without a role');
select lives_ok('select public.hq_set_auto_assign(true, pg_temp.roles())', 'it is switched on for two roles');
select is((select array_agg(right(x ->> 'id', 2)) from jsonb_array_elements(public.hq_auto_assign() -> 'queue') x), '{c1,c2}'::text[],
  'the turn holds who signed in and may open firms');

reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.signup('aa-one');
select pg_temp.signup('aa-two');
select pg_temp.signup('aa-three');
select is(pg_temp.got('aa-one') || pg_temp.got('aa-two') || pg_temp.got('aa-three'), 'c1c2c1', 'firms go round in turn');
select is((select count(*)::int from private.outbox o join public.tenants t on t.id = o.tenant_id
  where t.slug like 'aa-%' and o.template = 'tenant_assigned'), 3, 'each is told by e-mail');
select is((select to_email from public.claim_outbox(100) where template = 'tenant_assigned' and tenant_slug = 'aa-two'),
  'aa-hq-both@example.invalid', 'at their own address');

-- A firm given by hand does not change the turn; it is kept on the timeline.
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000074c2', 'hq.tenants.care');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$ select id from public.tenants where tenants.slug = $1 $$;
set local role authenticated;
select pg_temp.as_user('c2');
select lives_ok($$select public.hq_set_tenant_care(pg_temp.tid('aa-one'), '00000000-0000-4000-a000-0000000074c2', '{}')$$, 'a firm is taken over by hand');
select is((select array_agg(x ->> 'by' order by x ->> 'at') from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('aa-one'))) x
  where x ->> 'kind' = 'assigned'), '{Otomatik atama,aa-hq-both@example.invalid}'::text[], 'the timeline holds both');
reset role;
select is((select count(*)::int from private.outbox o where o.tenant_id = pg_temp.tid('aa-one') and o.template = 'tenant_assigned'), 1,
  'nobody is told about what they did themselves');
select set_config('request.jwt.claims', '', true);
select pg_temp.signup('aa-four');
select is(pg_temp.got('aa-four'), 'c2', 'the turn goes on where it was');

-- The person leaves the team: the turn goes to who is left.
delete from public.hq_staff where user_id = '00000000-0000-4000-a000-0000000074c1';
select pg_temp.signup('aa-five');
select is(pg_temp.got('aa-five'), 'c2', 'who left is passed over');

-- A failure never stops a signup.
create function pg_temp.fail() returns trigger language plpgsql as $$ begin raise exception 'x'; end $$;
create trigger fail before insert on private.tenant_care for each row execute function pg_temp.fail();
select lives_ok($$select pg_temp.signup('aa-six')$$, 'a signup goes through when the choice fails');
select is(pg_temp.got('aa-six'), null, 'the firm stays without a person');

select * from finish();
rollback;
