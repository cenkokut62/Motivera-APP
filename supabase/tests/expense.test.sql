-- Expense lines: receipts per line, limit per type, foreign currency. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000045a0', 'ex-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a1', 'ex-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a2', 'ex-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000045a3', 'ex-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000045b0', 'ex-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'ex-test-a', '00000000-0000-4000-a000-0000000045a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'ex-test-a' and u.email in ('ex-gm@example.invalid', 'ex-mgr@example.invalid', 'ex-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'ex-test-b', '00000000-0000-4000-a000-0000000045b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('ex-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('ex-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('ex-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000045a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('ex-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000045a2', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a3', (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000045a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000045a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a1'),
  ('50000000-0000-4000-a000-0000000045a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000045a2'),
  ('50000000-0000-4000-a000-0000000045a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000045a3');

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
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
update ctx set policy = public.create_policy_from_template(pg_temp.tid('ex-test-a'), 'expense', null);
select public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = (select policy from ctx)));
update ctx set flow = public.create_flow_from_template(pg_temp.tid('ex-test-a'), 'expense', null);
select ok(public.check_flow_definition((select definition from public.flow_versions where flow_id = (select flow from ctx))) is null, 'the template is a valid flow');
select public.publish_flow_version((select id from public.flow_versions where flow_id = (select flow from ctx)));
reset role;
update public.flow_versions set definition = jsonb_set(jsonb_set(definition, '{form,duplicate_minutes}', '0'), '{form,limit_per_hour}', '100') where flow_id = (select flow from ctx);

update public.departments set manager_employee_id = pg_temp.emp('GM') where id = (select id from public.departments where tenant_id = pg_temp.tid('ex-test-a'));

-- receipts: objects of the person in request-files
create temp table fx (n int, p text);
grant all on fx to public;
insert into fx select i, pg_temp.tid('ex-test-a')::text || '/' || pg_temp.emp(case when i = 20 then 'MD' else 'ST' end)::text || '/' || gen_random_uuid()::text || '.pdf' from generate_series(1, 20) i;
insert into storage.objects (bucket_id, name, owner) select 'request-files', p, null from fx;
-- bulletins: five days ago, then an empty holiday; nothing in the 16 days before 60 days ago
delete from public.exchange_rates;
insert into public.exchange_rates values (current_date - 5, '{"USD": 50, "EUR": 60.1234}'), (current_date - 4, '{}');

create function pg_temp.line(cat text, days int, amount numeric, cur text, f int) returns jsonb language sql as $$
  select jsonb_build_object('category', cat, 'date', (current_date - days)::text, 'amount', amount, 'currency', cur, 'file', (select p from fx where n = f))
$$;
grant execute on function pg_temp.line(text, int, numeric, text, int) to public;
create function pg_temp.claim(k text, variadic l jsonb[]) returns void language sql as $$
  insert into runs values (k, public.start_request(pg_temp.tid('ex-test-a'), (select flow from ctx), jsonb_build_object('masraflar', to_jsonb(l))))
$$;
grant execute on function pg_temp.claim(text, variadic jsonb[]) to public;
create function pg_temp.lines(k text) returns jsonb language sql as $$
  select r.context #> '{input,masraflar}' from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;
create function pg_temp.state(k text) returns text language sql as $$
  select coalesce(r.outcome, r.status) from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;
create function pg_temp.node(k text) returns text language sql as $$
  select r.current_node from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a3');
select pg_temp.claim('small', pg_temp.line('Yemek', 3, 400, 'TRY', 1), pg_temp.line('Ulaşım', 2, 250.5, 'TRY', 2));
select pg_temp.claim('fx', pg_temp.line('Konaklama', 3, 20, 'USD', 3));
select pg_temp.claim('over', pg_temp.line('Yemek', 3, 501, 'TRY', 4), pg_temp.line('Yemek', 3, 100, 'TRY', 5));
select pg_temp.claim('big', pg_temp.line('Konaklama', 3, 2000, 'TRY', 6), pg_temp.line('Müşteri ağırlama', 3, 1000, 'TRY', 7));
select pg_temp.claim('max', pg_temp.line('Konaklama', 3, 2900, 'TRY', 8), pg_temp.line('Konaklama', 3, 2900, 'TRY', 9));
select pg_temp.claim('old', pg_temp.line('Yemek', 3, 100, 'TRY', 10), pg_temp.line('Yemek', 90, 100, 'TRY', 11));
select pg_temp.claim('future', pg_temp.line('Yemek', -2, 100, 'TRY', 12));
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 1, 100, 'TRY', null))$$, '22023', 'Masraflar, 1. satır: fiş ya da fatura ekleyin', 'a line without a receipt is not accepted');
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 1, 100, 'TRY', 13), pg_temp.line('Yemek', 1, 100, 'TRY', 13))$$, '22023', 'Masraflar, 2. satır: aynı dosya iki satırda kullanılamaz', 'one receipt serves one line');
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 1, 100, 'TRY', 20))$$, '22023', 'Masraflar, 1. satır: dosya bulunamadı, yeniden yükleyin', 'the receipt of someone else is not accepted');
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 60, 10, 'USD', 13))$$, '22023', 'Masraflar, 1. satır: USD için bu tarihin kuru bulunamadı', 'no bulletin near the date: refused');
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 3, 10, 'JPY', 13))$$, '22023', 'Masraflar, 1. satır: para birimi geçersiz', 'a currency the form does not offer is refused');
select throws_ok($$select pg_temp.claim('x', pg_temp.line('Yemek', 3, -10, 'TRY', 13))$$, '22023', 'Masraflar, 1. satır: tutar geçersiz', 'the amount must be positive');
select throws_ok($$insert into public.exchange_rates values (current_date, '{"USD": 1}')$$, '42501', null, 'people cannot write rates');
reset role;

select is(pg_temp.node('small'), 'onay_yonetici', 'a small claim goes to the manager only');
select is(pg_temp.lines('small') - 'items', jsonb_build_object('total', 650.5, 'over', 0, 'first_date', (current_date - 3)::text, 'last_date', (current_date - 2)::text), 'totals of the claim');
select is((select count(*)::int from public.flow_run_files where run_id = (select id from runs where k = 'small')), 2, 'both receipts are attached');
select is(pg_temp.lines('fx') #> '{items,0}' @> jsonb_build_object('rate', 50, 'rate_date', (current_date - 5)::text, 'total', 1000, 'over', false), true, 'a foreign amount uses the last bulletin before a holiday');
select is(pg_temp.lines('over') ->> 'over', '1', 'one receipt is over the limit of its type');
select is(pg_temp.node('over'), 'onay_yonetici_buyuk', 'and the department head approves too');
select is(pg_temp.node('big'), 'onay_yonetici_buyuk', 'a big total goes to the department head too');
select is(pg_temp.state('max') || pg_temp.state('old') || pg_temp.state('future'), 'rejectedrejectedrejected', 'over the claim limit, too old and future lines are refused');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000045a0');
select is((select count(*)::int from public.money_request_report(pg_temp.tid('ex-test-a'), current_date - 1, current_date + 1) where detail = 'Konaklama (20 USD)' and amount = 1000), 1, 'the report lists each line in TL');
select is((select public.test_flow((select flow from ctx), (select definition from public.flow_versions where flow_id = (select flow from ctx)), pg_temp.emp('ST'),
  jsonb_build_object('masraflar', jsonb_build_array(pg_temp.line('Yemek', 1, 100, 'TRY', null)))) ->> 'outcome'), 'approved', 'the test mode needs no receipt');
select pg_temp.as_user('00000000-0000-4000-a000-0000000045b0');
select is((select count(*)::int from storage.objects where bucket_id = 'request-files' and name in (select p from fx)), 0, 'another firm cannot see the receipts');
reset role;
select ok(public.check_flow_definition((select jsonb_set(definition, '{form,fields,0,limits}', '{"Uçak": 5}') from public.flow_versions where flow_id = (select flow from ctx))) is not null, 'a limit for an unknown type is refused');

select * from finish();
rollback;
