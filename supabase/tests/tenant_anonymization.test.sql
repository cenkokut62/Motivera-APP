-- Anonymization: who may start it, what it deletes, what it leaves alone. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(24);

-- HQ admin (a0), HQ viewer (b0), owner of the firm (c0), owner of another firm who also has a card here (d0),
-- HQ staff with a card here (e0), an employee with no other firm (f0)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000007fa0', 'anon-admin@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000007fb0', 'anon-viewer@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000007fc0', 'anon-owner@example.invalid', '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000007fd0', 'anon-other@example.invalid', '{"full_name":"Murat Koç"}'),
  ('00000000-0000-4000-a000-000000007fe0', 'anon-hqstaff@example.invalid', '{}'),
  ('00000000-0000-4000-a000-000000007ff0', 'anon-worker@example.invalid', '{}');
select create_tenant_signup('00000000-0000-4000-a000-000000007fc0', 'Aydın Lojistik', 'anon-test-a',
  '+905321119711', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '1.2', false);
select create_tenant_signup('00000000-0000-4000-a000-000000007fd0', 'Koç Yapı', 'anon-test-b',
  '+905321119712', 'koc.example', false, '1-10', 'construction', 'owner', null, '1.2', false);

create temp table ids on commit drop as
select (select id from public.tenants where slug = 'anon-test-a') as a,
       (select id from public.tenants where slug = 'anon-test-b') as b;
grant select on ids to public;

insert into public.organizations (tenant_id, name) select a, 'Merkez' from ids union all select b, 'Merkez' from ids;
insert into public.departments (organization_id, name)
  select o.id, 'Operasyon' from public.organizations o, ids where o.tenant_id in (ids.a, ids.b);
insert into public.positions (department_id, name)
  select d.id, 'Uzman' from public.departments d, ids where d.tenant_id in (ids.a, ids.b);

select public.create_employee_account('00000000-0000-4000-a000-000000007fc0', a, u.id, true,
  jsonb_build_object('position_id', (select p.id from public.positions p where p.tenant_id = a),
    'employee_no', u.no, 'first_name', 'Deniz', 'last_name', 'Karaca', 'hire_date', '2025-03-01',
    'contract_type', 'indefinite'),
  jsonb_build_object('mobile_phone', u.phone))
from ids, (values
  ('00000000-0000-4000-a000-000000007fd0'::uuid, '71', '+905321119721'),
  ('00000000-0000-4000-a000-000000007fe0'::uuid, '72', '+905321119722'),
  ('00000000-0000-4000-a000-000000007ff0'::uuid, '73', '+905321119723')) u(id, no, phone);

insert into public.policies (tenant_id, name) select a, 'Avans yönetmeliği' from ids;
insert into public.flows (tenant_id, name, policy_id)
  select a, 'Avans', (select id from public.policies where tenant_id = a) from ids;
insert into public.flow_versions (tenant_id, flow_id, status, definition)
  select a, (select id from public.flows where tenant_id = a), 'draft', '{}' from ids;
insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, status, context)
  select a, (select id from public.flow_versions where tenant_id = a),
    (select id from public.employees where tenant_id = a and employee_no = '73'), 'completed',
    '{"form":{"note":"Deniz Karaca"}}' from ids;
insert into public.announcements (tenant_id, title, body, audience, status)
  select a, 'Deniz Karaca aramızda', 'Hoş geldin', 'all', 'draft' from ids;
insert into public.tenant_subscriptions (tenant_id, polar_subscription_id, billing_interval, seats, status, polar_modified_at)
  select a, 'sub_anon_test', 'month', 4, 'active', now() from ids;
insert into storage.objects (bucket_id, name)
  select 'documents', a || '/' || gen_random_uuid() || '/' || gen_random_uuid() || '.pdf' from ids
  union all select 'documents', b || '/' || gen_random_uuid() || '/' || gen_random_uuid() || '.pdf' from ids;

insert into public.hq_roles (id, name) values ('20000000-0000-4000-a000-000000007fb0', 'Anonim test izleme');
insert into public.hq_role_permissions values ('20000000-0000-4000-a000-000000007fb0', 'hq.tenants.view');
select add_hq_staff('00000000-0000-4000-a000-000000007fa0',
  array[(select id from public.hq_roles where name = 'Yönetici')], null);
select add_hq_staff(u, array['20000000-0000-4000-a000-000000007fb0'::uuid], null)
from unnest(array['00000000-0000-4000-a000-000000007fb0', '00000000-0000-4000-a000-000000007fe0']::uuid[]) u;

create temp table before_b on commit drop as
select (select count(*) from public.employees where tenant_id = b) as cards,
  (select count(*) from public.audit_log where tenant_id = b and new_data is not null) as audits from ids;

create function pg_temp.act(p_user text, p_aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true)
$$;

set local role authenticated;
select pg_temp.act('00000000-0000-4000-a000-000000007fb0', 'aal2');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', 'Süre doldu')$$, '42501', null,
  'viewer cannot anonymize');
select pg_temp.act('00000000-0000-4000-a000-000000007fc0', 'aal2');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', 'Süre doldu')$$, '42501', null,
  'the firm owner cannot anonymize');
select pg_temp.act('00000000-0000-4000-a000-000000007fa0', 'aal1');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', 'Süre doldu')$$, '42501', null,
  'no anonymization without 2FA');
reset role;
insert into private.perf_periods (id, tenant_id, name, goal_weight)
select '60000000-0000-4000-a000-000000007fa1', a, '2025', 100 from ids;
insert into private.perf_participants (period_id, tenant_id, employee_id)
select '60000000-0000-4000-a000-000000007fa1', e.tenant_id, e.id from public.employees e, ids where e.tenant_id = ids.a;
insert into private.perf_goals (tenant_id, period_id, employee_id, title, weight)
select p.tenant_id, p.period_id, p.employee_id, 'Hedef', 100 from private.perf_participants p, ids where p.tenant_id = ids.a;
insert into private.surveys (tenant_id, title) select a, 'Anket' from ids;
insert into private.api_keys (tenant_id, name, prefix, key_hash, scopes) select a, 'K', 'mk_test', 'anon-test-hash', array['employees'] from ids;

select pg_temp.act('00000000-0000-4000-a000-000000007fa0', 'aal2');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', 'Süre doldu')$$, '22023', null,
  'a trial tenant is refused');

reset role;
update public.tenants set status = 'anonymization_ready' where id = (select a from ids);
set local role authenticated;
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Koç Yapı', 'Süre doldu')$$, '22023', null,
  'the typed name must match');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', 'Süre doldu')$$, '55000', null,
  'a running subscription is refused');
reset role;
update public.tenant_subscriptions set status = 'canceled' where tenant_id = (select a from ids);
set local role authenticated;
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', ' ')$$, '23514', null,
  'a reason is required');
select throws_ok($$select * from anonymized_tenant_files()$$, '42501', null, 'signed-in users cannot list files');
select lives_ok($$select hq_anonymize_tenant((select a from ids), 'Aydın Lojistik', '30 gün doldu')$$,
  'admin anonymizes the tenant');
select throws_ok($$select hq_anonymize_tenant((select a from ids), 'Anonimleştirilmiş firma', 'Tekrar')$$, '22023', null,
  'a second run is refused');
reset role;

select results_eq($$select status::text, name, owner_user_id from public.tenants where id = (select a from ids)$$,
  $$values ('anonymized', 'Anonimleştirilmiş firma', null::uuid)$$, 'the tenant row is neutral');
create function pg_temp.rows_left(p uuid) returns text language plpgsql as $$
declare tbl text; n bigint; found_in text := '';
begin
  for tbl in select a.attrelid::regclass::text from pg_attribute a join pg_class c on c.oid = a.attrelid
    where a.attname = 'tenant_id' and c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'private'::regnamespace)
    order by 1
  loop
    execute format('select count(*) from %s where tenant_id = $1', tbl) into n using p;
    if n > 0 then found_in := found_in || tbl || ' '; end if;
  end loop;
  return btrim(found_in);
end $$;
select is(pg_temp.rows_left((select a from ids)), 'audit_log tenant_lifecycle_events tenant_subscriptions',
  'only the kept tables have rows');
select is_empty($$select 1 from public.audit_log where tenant_id = (select a from ids)
  and (old_data is not null or new_data is not null)$$, 'audit rows have no contents');
select isnt_empty($$select 1 from public.audit_log where tenant_id = (select a from ids) and table_name = 'tenants'
  and action = 'update' and actor_user_id = '00000000-0000-4000-a000-000000007fa0'$$, 'the audit log shows who did it');
select results_eq($$select from_status::text, to_status::text, reason, actor_user_id from public.tenant_lifecycle_events
  where tenant_id = (select a from ids) and to_status = 'anonymized'$$,
  $$values ('anonymization_ready', 'anonymized', '30 gün doldu', '00000000-0000-4000-a000-000000007fa0'::uuid)$$,
  'the history has the reason');
select is_empty($$select 1 from auth.users where id in ('00000000-0000-4000-a000-000000007fc0',
  '00000000-0000-4000-a000-000000007ff0')$$, 'accounts of this firm only are deleted');
select is_empty($$select 1 from public.user_profiles where email in ('anon-owner@example.invalid',
  'anon-worker@example.invalid')$$, 'their profiles too');
select isnt_empty($$select 1 from auth.users where id = '00000000-0000-4000-a000-000000007fd0'$$,
  'a user with another firm stays');
select isnt_empty($$select 1 from public.hq_staff where user_id = '00000000-0000-4000-a000-000000007fe0'$$,
  'an HQ team member stays');

select results_eq($$select (select count(*) from public.employees where tenant_id = b),
  (select count(*) from public.audit_log where tenant_id = b and new_data is not null) from ids$$,
  $$select cards, audits from before_b$$, 'the other firm is untouched');
select results_eq($$select name, status::text from public.tenants where id = (select b from ids)$$,
  $$values ('Koç Yapı', 'trial')$$, 'its row too');

set local role service_role;
select results_eq($$select count(*)::int from anonymized_tenant_files() where name like (select a from ids) || '/%'$$,
  $$values (1)$$, 'the BFF sees the files to delete');
select is_empty($$select 1 from anonymized_tenant_files() where name like (select b from ids) || '/%'$$,
  'files of other firms are not listed');
reset role;
select throws_ok($$update public.tenants set owner_user_id = null where id = (select b from ids)$$, '23514', null,
  'a live tenant needs an owner');

select * from finish();
rollback;
