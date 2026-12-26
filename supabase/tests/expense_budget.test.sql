-- Monthly expense budget per department. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000046a0', 'eb-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a1', 'eb-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a2', 'eb-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000046a3', 'eb-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000046b0', 'eb-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'eb-test-a', '00000000-0000-4000-a000-0000000046a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'eb-test-a' and u.email in ('eb-gm@example.invalid', 'eb-mgr@example.invalid', 'eb-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'eb-test-b', '00000000-0000-4000-a000-0000000046b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('eb-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('eb-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('eb-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000046a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('eb-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000046a2', (select id from public.departments where tenant_id = pg_temp.tid('eb-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a3', (select id from public.departments where tenant_id = pg_temp.tid('eb-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000046a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000046a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a1'),
  ('50000000-0000-4000-a000-0000000046a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000046a2'),
  ('50000000-0000-4000-a000-0000000046a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000046a3');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create temp table ctx (policy uuid, flow uuid);
create temp table runs (k text primary key, id uuid);
grant all on runs to public;
grant all on ctx to public;
insert into ctx default values;

-- the firm: policy and flow from the templates
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('eb-test-a'), 'expense', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)));
update ctx set flow = public.create_flow_from_template(pg_temp.tid('eb-test-a'), 'expense', null);
select is(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))), null, 'the template is a valid flow');
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
reset role;
update public.flow_versions set definition = jsonb_set(jsonb_set(definition, '{form,duplicate_minutes}', '0'), '{form,limit_per_hour}', '100') where flow_id = (select flow from ctx);

update public.departments set manager_employee_id = pg_temp.emp('GM') where id = (select id from public.departments where tenant_id = pg_temp.tid('eb-test-a'));

-- receipts: objects of the person in request-files
create temp table fx (n int, p text);
grant all on fx to public;
insert into fx select i, pg_temp.tid('eb-test-a')::text || '/' || pg_temp.emp(case when i = 20 then 'MD' else 'ST' end)::text || '/' || gen_random_uuid()::text || '.pdf' from generate_series(1, 20) i;
insert into storage.objects (bucket_id, name, owner) select 'request-files', p, null from fx;

create function pg_temp.line(cat text, days int, amount numeric, cur text, f int) returns jsonb language sql as $$
  select jsonb_build_object('category', cat, 'date', (current_date - days)::text, 'amount', amount, 'currency', cur, 'file', (select p from fx where n = f))
$$;
grant execute on function pg_temp.line(text, int, numeric, text, int) to public;
create function pg_temp.claim(k text, variadic l jsonb[]) returns void language sql as $$
  insert into runs values (k, public.start_request(pg_temp.tid('eb-test-a'), (select flow from ctx), jsonb_build_object('masraflar', to_jsonb(l))))
$$;
grant execute on function pg_temp.claim(text, variadic jsonb[]) to public;
create function pg_temp.node(k text) returns text language sql as $$
  select r.current_node from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;
create function pg_temp.var(k text, v text) returns text language sql as $$
  select r.context -> 'vars' ->> v from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;
create function pg_temp.dept() returns uuid language sql as $$
  select id from public.departments where tenant_id = pg_temp.tid('eb-test-a') and name = 'Satış'
$$;
grant execute on function pg_temp.dept() to public;
create temp table d as select pg_temp.dept() as id, pg_temp.tid('eb-test-a') as tenant;
grant select on d to public;

-- who may set the budget
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
select throws_ok($$insert into public.department_budgets (tenant_id, department_id, amount) select tenant, id, 0 from d$$, '23514', null, 'the budget must be positive');
select lives_ok($$insert into public.department_budgets (tenant_id, department_id, amount) select tenant, id, 1000 from d$$, 'org.edit sets the budget');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select is((select count(*)::int from public.department_budgets), 0, 'an employee does not see the budget');
select throws_ok($$insert into public.department_budgets (tenant_id, department_id, amount) select tenant, id, 5 from d$$, '42501', null, 'an employee cannot set it');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046b0');
select is((select count(*)::int from public.department_budgets), 0, 'another firm does not see it');
select throws_ok($$insert into public.department_budgets (tenant_id, department_id, amount) select tenant, id, 5 from d$$, '42501', null, 'another firm cannot set it');
select throws_ok($$insert into public.department_budgets (tenant_id, department_id, amount) select (select id from public.tenants where slug = 'eb-test-b'), id, 5 from d$$, '23503', null, 'a budget stays within the firm of its department');

-- the department's claims of the month add up
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select pg_temp.claim('a', pg_temp.line('Yemek', 1, 400, 'TRY', 1));
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a2');
select pg_temp.claim('md', pg_temp.line('Ofis gideri', 1, 500, 'TRY', 20));
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select pg_temp.claim('c', pg_temp.line('Yemek', 1, 200, 'TRY', 2));
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a2');
select is((select a.input ->> 'Bölüm bütçesi aşılıyor' from public.my_approvals(pg_temp.tid('eb-test-a')) a where a.run_id = (select id from runs where k = 'c')),
  'Aylık bütçe 1.000,00 TL, bu talepten önce kullanılan 900,00 TL', 'the approver sees why');
select is((select a.input - 'masraflar' from public.my_approvals(pg_temp.tid('eb-test-a')) a where a.run_id = (select id from runs where k = 'a')),
  '{}'::jsonb, 'a claim within the budget carries no mark');
reset role;
select is(pg_temp.node('a') || ' ' || pg_temp.node('md'), 'onay_yonetici onay_yonetici', 'within the budget the manager is enough');
select is(pg_temp.node('c') || ' ' || pg_temp.var('c', 'butce_kullanilan'), 'onay_yonetici_buyuk 900.00', 'over the budget the department head approves too');

-- the new detail screen: the approver sees the figures, the claimant does not
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a2');
select is((select (b ->> 'budget') || ' ' || (b ->> 'spent') || ' ' || (b ->> 'this')
  from (select public.request_detail((select id from runs where k = 'c')) -> 'budget' as b) x), '1000.00 900.00 200.00', 'approver sees the budget');
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select is(public.request_detail((select id from runs where k = 'c')) -> 'budget', 'null'::jsonb, 'the claimant does not');
reset role;

-- rejected claims, other months and other departments do not count
update public.flow_runs set status = 'completed', outcome = 'rejected', ended_at = now() where id = (select id from runs where k = 'a');
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select pg_temp.claim('d', pg_temp.line('Yemek', 1, 90, 'TRY', 3));
reset role;
select is(pg_temp.var('d', 'butce_kullanilan'), '700.00', 'a rejected claim frees the budget');
update public.flow_runs set started_at = started_at - interval '40 days' where id = (select id from runs where k = 'c');
insert into public.departments (organization_id, name) select id, 'Depo' from public.organizations where tenant_id = pg_temp.tid('eb-test-a');
insert into public.positions (id, department_id, name) select '50000000-0000-4000-a000-0000000046a4', id, 'Depo Müdürü' from public.departments where tenant_id = pg_temp.tid('eb-test-a') and name = 'Depo';
update public.employees set position_id = '50000000-0000-4000-a000-0000000046a4' where id = pg_temp.emp('MD');
update public.positions set parent_position_id = '50000000-0000-4000-a000-0000000046a1' where id = '50000000-0000-4000-a000-0000000046a3';
set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select pg_temp.claim('e', pg_temp.line('Yemek', 1, 100, 'TRY', 4));
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a0');
delete from public.department_budgets;
select pg_temp.as_user('00000000-0000-4000-a000-0000000046a3');
select pg_temp.claim('f', pg_temp.line('Konaklama', 1, 2000, 'TRY', 5));
reset role;
select is(pg_temp.var('e', 'butce_kullanilan'), '90.00', 'last month and another department do not count');
select is(pg_temp.var('f', 'butce_asildi') || ' ' || pg_temp.node('f'), 'false onay_yonetici', 'no budget: no limit');

select * from finish();
rollback;
