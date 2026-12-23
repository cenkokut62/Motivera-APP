-- Overview (Özet). Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000047a0', 'as-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a1', 'as-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a2', 'as-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a3', 'as-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000047a4', 'as-prod@example.invalid'),
  ('00000000-0000-4000-a000-0000000047b0', 'as-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ov-test-a', '00000000-0000-4000-a000-0000000047a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ov-test-a' and u.email in ('as-gm@example.invalid', 'as-mgr@example.invalid', 'as-staff@example.invalid', 'as-prod@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ov-test-b', '00000000-0000-4000-a000-0000000047b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ov-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ov-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ov-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ov-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000047a2', (select id from public.departments where tenant_id = pg_temp.tid('ov-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a3', (select id from public.departments where tenant_id = pg_temp.tid('ov-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000047a2');
insert into public.departments (organization_id, name)
select id, 'Üretim' from public.organizations where tenant_id = pg_temp.tid('ov-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000047a4', d.id, 'Operatör' from public.departments d where d.tenant_id = pg_temp.tid('ov-test-a') and d.name = 'Üretim';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000047a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a1'),
  ('50000000-0000-4000-a000-0000000047a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a2'),
  ('50000000-0000-4000-a000-0000000047a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000047a3'),
  ('50000000-0000-4000-a000-0000000047a4', 'PR', 'Ayşe', 'Kaya', current_date, 'indefinite', '00000000-0000-4000-a000-0000000047a4');






create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;








create temp table ctx (j jsonb, n int);
grant all on ctx to public;
insert into ctx default values;
create temp table ids (st uuid);
grant all on ids to public;
insert into ids select pg_temp.emp('ST');
-- the manager's role holds the permissions we want to see in the firm part
insert into public.roles (tenant_id, name) values (pg_temp.tid('ov-test-a'), 'İK');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select r.id, r.tenant_id, k from public.roles r, unnest(array['checklists.manage', 'assets.manage', 'documents.manage']) k
  where r.tenant_id = pg_temp.tid('ov-test-a') and r.name = 'İK';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000047a1', id from public.roles where tenant_id = pg_temp.tid('ov-test-a') and name = 'İK';
-- something to count: a document that asks for confirmation, an asset out (not yet confirmed)
insert into public.company_documents (id, tenant_id, title, requires_ack, valid_until)
  values ('00000000-0000-4000-a000-0000000047d1', pg_temp.tid('ov-test-a'), 'El Kitabı', true, current_date + 5);
insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes)
  values ('00000000-0000-4000-a000-0000000047d1', pg_temp.tid('ov-test-a'), 1, pg_temp.tid('ov-test-a')::text || '/' || gen_random_uuid()::text || '.pdf', 'a.pdf', 10);
insert into public.assets (id, tenant_id, tag, name) values ('00000000-0000-4000-a000-0000000047e1', pg_temp.tid('ov-test-a'), 'Z-1', 'Dizüstü');
insert into public.asset_assignments (tenant_id, asset_id, employee_id) values (pg_temp.tid('ov-test-a'), '00000000-0000-4000-a000-0000000047e1', pg_temp.emp('ST'));

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a3');
update ctx set j = public.overview(pg_temp.tid('ov-test-a'));
select is((select (j -> 'me' ->> 'documents')::int from ctx), 1, 'the person sees one document to confirm');
select is((select (j -> 'me' ->> 'assets')::int from ctx), 1, 'and one asset to confirm');
select is(public.my_waiting(pg_temp.tid('ov-test-a')), (select j -> 'me' from ctx), 'the menu counts are those of the overview');
select throws_ok($$select public.tenant_storage(pg_temp.tid('ov-test-a'))$$, '42501', null, 'staff cannot read the storage use');
select is((select j -> 'firm' ? 'checklists_open' from ctx), false, 'a person without the permission gets no HR numbers');
select is((select j -> 'firm' ? 'on_leave' from ctx), true, 'but sees who is on leave');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a1');
update ctx set j = public.overview(pg_temp.tid('ov-test-a'));
select is((select (j -> 'firm' ->> 'documents_expiring')::int from ctx), 1, 'a document manager sees the expiring document');
select is((select (j -> 'firm' ->> 'documents_unconfirmed')::int from ctx), 4, 'and how many confirmations are missing');
select is((select (j -> 'firm' ->> 'assets_out')::int from ctx), 1, 'an asset manager sees assets out');
select is((select (j -> 'firm' ->> 'assets_unconfirmed')::int from ctx), 1, 'and receipts waiting');
select pg_temp.as_user('00000000-0000-4000-a000-0000000047b0');
select throws_ok($$select public.overview(pg_temp.tid('ov-test-a'))$$, '42501', null, 'another firm sees nothing');
select is(public.my_waiting(pg_temp.tid('ov-test-a')), null, 'and has nothing waiting there');
select throws_ok($$select public.tenant_storage(pg_temp.tid('ov-test-a'))$$, '42501', null, 'nor its storage use');
reset role;

-- Storage: own files only, support files left out, the limit only from a live subscription.
insert into storage.objects (bucket_id, name, metadata)
select b, pg_temp.tid(s)::text || '/' || gen_random_uuid(), jsonb_build_object('size', n)
from (values ('library', 'ov-test-a', 700), ('avatars', 'ov-test-a', 300), ('support-files', 'ov-test-a', 5000),
  ('library', 'ov-test-b', 9000)) x (b, s, n);
insert into public.plans (name, monthly_price, yearly_price, storage_gb, polar_monthly_product_id, polar_yearly_product_id)
  values ('Ov Test Paket', 8900, 89000, 5, 'ov-prod-m', 'ov-prod-y');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000047a0');
select is(public.tenant_storage(pg_temp.tid('ov-test-a')), '{"used_bytes": 1000, "limit_gb": null}'::jsonb,
  'the owner sees the size of the firm''s own files, without a limit before a subscription');
reset role;
select apply_polar_subscription(pg_temp.tid('ov-test-a'), 'ov-sub', 'ov-prod-m', 5, 'active', now() + interval '1 month', false, now() - interval '2 minutes');
set local role authenticated;
select is((public.tenant_storage(pg_temp.tid('ov-test-a')) ->> 'limit_gb')::int, 5, 'the limit comes from the package');
reset role;
select apply_polar_subscription(pg_temp.tid('ov-test-a'), 'ov-sub', 'ov-prod-m', 5, 'canceled', null, false, now() - interval '1 minute');
set local role authenticated;
select is(public.tenant_storage(pg_temp.tid('ov-test-a')) ->> 'limit_gb', null, 'an ended subscription gives no limit');
set local role anon;
select throws_ok($$select public.my_waiting(pg_temp.tid('ov-test-a'))$$, '42501', null, 'signed-out visitors cannot ask');
reset role;

select * from finish();
rollback;
