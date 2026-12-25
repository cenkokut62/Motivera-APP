-- The ready library: who changes it, and the two new templates copy into a firm. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000035a0', 'tl-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000035c0', 'tl-hq@example.invalid');
select create_tenant_with_owner('Deneme Otel', 'tl-test-a', '00000000-0000-4000-a000-0000000035a0');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000035c0');
insert into public.hq_role_assignments (user_id, role_id)
select '00000000-0000-4000-a000-0000000035c0', r.id from public.hq_roles r where r.name = 'Yönetici';
create function pg_temp.tid() returns uuid language sql security definer as $$ select id from public.tenants where slug = 'tl-test-a' $$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
grant execute on all functions in schema pg_temp to public;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000035a0');
select lives_ok($$select public.create_flow_from_template(pg_temp.tid(), 'general_request', null)$$, 'general request copies');
select lives_ok($$select public.create_flow_from_template(pg_temp.tid(), 'asset_return', null)$$, 'asset return copies');
select throws_ok($$select public.hq_save_template('flow', 'general_request', '{"name": "x", "summary": "y"}')$$, '42501', null,
  'a firm cannot change the library');
select throws_ok($$select public.hq_save_sector_departments('hospitality', array['x'])$$, '42501', null, 'nor the suggestions');
select throws_ok($$update public.flow_templates set hidden = true$$, '42501', null, 'nor the table');

select pg_temp.as_user('00000000-0000-4000-a000-0000000035c0');
select lives_ok($$select public.hq_save_template('flow', 'general_request',
  '{"name": "Serbest talep", "summary": "Yönetici onaylar.", "sectors": ["hospitality"], "hidden": false, "sort": 5}')$$, 'HQ changes a template');
select is((select name || ' ' || array_to_string(sectors, ',') from public.flow_templates where key = 'general_request'),
  'Serbest talep hospitality', 'saved');
select lives_ok($$select public.hq_save_template('policy', 'advance', '{"name": "Avans Yönetmeliği", "summary": "Avans kuralları.", "sectors": []}')$$, 'and a policy template');
select is((select sectors from public.policy_templates where key = 'advance'), null, 'no sector means every firm');
select lives_ok($$select public.hq_save_sector_departments('hospitality', array['Spa', ' ', 'Mutfak'])$$, 'suggestions saved');
select is((select array_to_string(names, ',') from public.sector_departments where sector = 'hospitality'), 'Spa,Mutfak', 'blank dropped');
select is((select name from public.flows where tenant_id = pg_temp.tid() and name = 'Genel talep'), null, 'HQ does not read the firm''s copy');
reset role;
select is((select name from public.flows where tenant_id = pg_temp.tid() and name = 'Genel talep'), 'Genel talep', 'and the copy keeps its name');

select * from finish();
rollback;
