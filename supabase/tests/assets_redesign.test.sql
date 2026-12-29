-- Zimmet redesign: bulk handover and return, history, leavers, warranty. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'ar-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'ar-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'ar-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'ar-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a4', 'ar-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'ar-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ar-test-a', '00000000-0000-4000-a000-0000000045a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ar-test-a' and u.email in ('ar-gm@example.invalid', 'ar-mgr@example.invalid', 'ar-staff@example.invalid', 'ar-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ar-test-b', '00000000-0000-4000-a000-0000000045b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ar-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ar-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ar-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ar-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000045a2', (select id from public.departments where tenant_id = pg_temp.tid('ar-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a3', (select id from public.departments where tenant_id = pg_temp.tid('ar-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('ar-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('ar-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000045a3'),
  ('50000000-0000-4000-a000-0000000045a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (a1 uuid, a2 uuid, b1 uuid);
grant all on ctx to public;
insert into ctx default values;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045b0');
update ctx set b1 = public.save_asset(pg_temp.tid('ar-test-b'), null, 'B-1', 'Yabancı kalem', null, null, null);
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
update ctx set a1 = public.save_asset(pg_temp.tid('ar-test-a'), null, 'Z-1', 'Dizüstü', 'Bilgisayar', null, null, date '2027-01-14'),
  a2 = public.save_asset(pg_temp.tid('ar-test-a'), null, 'Z-2', 'Telefon', 'Telefon', null, null);
select is((select warranty_until from public.list_assets(pg_temp.tid('ar-test-a')) where id = (select a1 from ctx)), date '2027-01-14', 'warranty is kept');
select throws_ok($$select public.assign_assets(array[(select a1 from ctx), (select b1 from ctx)], pg_temp.emp('ST'), null)$$, '42501', null, 'another firm''s item refuses the call');
select is((select count(*)::int from public.list_assets(pg_temp.tid('ar-test-a')) where status = 'assigned'), 0, 'and nothing of it was handed over');
select is(public.assign_assets(array[(select a1 from ctx), (select a2 from ctx)], pg_temp.emp('ST'), null), 2, 'two items go out at once');

select throws_ok($$select public.return_assets((select jsonb_agg(jsonb_build_object('id', assignment_id, 'condition', 'damaged', 'note', ' ')) from public.list_assets(pg_temp.tid('ar-test-a')) where assignment_id is not null))$$, '22023', null, 'damaged needs a note');
reset role;
-- A database-level write: reset role leaves the last user's claims behind.
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'leaving', leave_date = current_date + 10 where id = pg_temp.emp('ST');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select is((select count(*)::int from public.asset_leavers(pg_temp.tid('ar-test-a'))), 2, 'a person who is leaving counts');
select is((public.overview(pg_temp.tid('ar-test-a')) -> 'firm' ->> 'assets_with_leavers')::int, 2, 'the start page says the same');
select is(public.return_assets((select jsonb_agg(jsonb_build_object('id', assignment_id, 'condition', 'missing', 'note', 'Şarj aleti yok')) from public.list_assets(pg_temp.tid('ar-test-a')) where assignment_id is not null)), 2, 'both come back');
select results_eq($$select holder_name, return_condition from public.asset_history((select a1 from ctx))$$, $$values ('Burak Yıldız', 'missing')$$, 'the history keeps who and how');

select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select throws_ok($$select * from public.asset_history((select a1 from ctx))$$, '42501', null, 'staff cannot read an item''s history');
select is((select count(*)::int from public.employee_assets(pg_temp.emp('ST')) where return_condition = 'missing'), 2, 'the person sees how their items went back');
reset role;

select * from finish();
rollback;
