-- HQ firm page, "Güvenlik ve veri". Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email, last_sign_in_at) values
  ('00000000-0000-4000-a000-0000000063a0', 'fs-owner@example.invalid', '2026-12-20 10:00+03'),
  ('00000000-0000-4000-a000-0000000063a1', 'fs-member@example.invalid', null),
  ('00000000-0000-4000-a000-0000000063b0', 'fs-other@example.invalid', null),
  ('00000000-0000-4000-a000-0000000063c0', 'fs-hq-none@example.invalid', null),
  ('00000000-0000-4000-a000-0000000063c1', 'fs-hq@example.invalid', null);
insert into public.hq_staff (user_id) select id from auth.users where email like 'fs-hq%@example.invalid';
insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-0000000063c1', 'Güvenlik deneme');
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000063c1', 'hq.tenants.view');
insert into public.hq_role_assignments (user_id, role_id)
values ('00000000-0000-4000-a000-0000000063c1', '20000000-0000-4000-a000-0000000063c1');
create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000063' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
select create_tenant_with_owner('KAYA Tekstil San. ve Tic. A.Ş.', 'fs-test-a', '00000000-0000-4000-a000-0000000063a0');
select create_tenant_with_owner('Kaya Tekstil', 'fs-test-b', '00000000-0000-4000-a000-0000000063b0');
select create_tenant_with_owner('Kaya Mobilya', 'fs-test-c', '00000000-0000-4000-a000-0000000063b0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
insert into public.tenant_members (tenant_id, user_id) values (pg_temp.tid('fs-test-a'), '00000000-0000-4000-a000-0000000063a1');
insert into public.roles (id, tenant_id, name) values ('54000000-0000-4000-a000-0000000063a1', pg_temp.tid('fs-test-a'), 'İnsan Kaynakları Deneme');
insert into public.role_assignments (tenant_id, user_id, role_id)
values (pg_temp.tid('fs-test-a'), '00000000-0000-4000-a000-0000000063a1', '54000000-0000-4000-a000-0000000063a1');
update public.tenant_profiles set website = 'https://www.kaya.example/iletisim' where tenant_id = pg_temp.tid('fs-test-a');
update public.tenant_profiles set website = 'http://kaya.example' where tenant_id = pg_temp.tid('fs-test-c');
insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
values (pg_temp.tid('fs-test-a'), '00000000-0000-4000-a000-0000000063a0', 'export', 'tenants', pg_temp.tid('fs-test-a')::text, '{"sensitive": true}');

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok($$select public.hq_tenant_security(pg_temp.tid('fs-test-a'))$$, '42501', null, 'a firm owner cannot read it');
select pg_temp.as_user('c0');
select throws_ok($$select public.hq_tenant_security(pg_temp.tid('fs-test-a'))$$, '42501', null, 'HQ without hq.tenants.view cannot');
select pg_temp.as_user('c1', 'aal1');
select throws_ok($$select public.hq_tenant_security(pg_temp.tid('fs-test-a'))$$, '42501', null, 'nor without two factor');
select pg_temp.as_user('c1');
create temp table r as select public.hq_tenant_security(pg_temp.tid('fs-test-a')) as j;
select is((select jsonb_array_length(j -> 'people') from r), 2, 'owner and member');
select is((select j -> 'people' -> 0 -> 'owner' from r), 'true'::jsonb, 'the owner comes first');
select is((select (j -> 'people' -> 0 ->> 'last_seen')::timestamptz from r), '2026-12-20 10:00+03'::timestamptz, 'with the last sign-in');
select is((select j -> 'people' -> 1 -> 'roles' ->> 0 from r), 'İnsan Kaynakları Deneme', 'the member with the role');
select ok((select j::text not like '%example.invalid%' from r), 'no e-mail address leaves');
select is((select string_agg(x ->> 'name' || ':' || (x -> 'reasons')::text, ' ' order by x ->> 'name') from r, jsonb_array_elements(j -> 'similar') x
  where x ->> 'name' like 'Kaya %'), 'Kaya Mobilya:["website"] Kaya Tekstil:["name"]', 'similar firms with the reason');
select is((select jsonb_array_length(j -> 'exports') from r), 1, 'the data copy is listed');
select is((select j -> 'exports' -> 0 -> 'sensitive' from r), 'true'::jsonb, 'with what it held');
select is((select j -> 'ready_at' from r), 'null'::jsonb, 'an open firm has no anonymization date');
select is(public.hq_tenant_security('00000000-0000-4000-a000-0000000063ff'), null, 'an unknown firm gives nothing');
reset role;
update public.tenants set status = 'locked' where id = pg_temp.tid('fs-test-a');
insert into public.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, created_at)
values (pg_temp.tid('fs-test-a'), 'trial', 'locked', 'Deneme', '2026-12-10 12:00+03');
set local role authenticated;
select is((public.hq_tenant_security(pg_temp.tid('fs-test-a')) ->> 'ready_at')::timestamptz, '2027-01-09 12:00+03'::timestamptz,
  'a locked firm is ready 30 days after the lock');
reset role;
select is(private.firm_key('Işık İnşaat Ltd. Şti.'), 'isikinsaat', 'Turkish letters and company words fall away');
select ok(private.site_host(null) is null and private.site_host('https://WWW.Kaya.com.tr:443/a') = 'kaya.com.tr', 'the host of an address');

select * from finish();
rollback;
