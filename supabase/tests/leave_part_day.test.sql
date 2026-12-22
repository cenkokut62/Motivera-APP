-- Leave: half-day and hourly personal excuse, maternity leave. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000048a0', 'pd-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a1', 'pd-gm@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a2', 'pd-mgr@example.invalid'),
  ('00000000-0000-4000-a000-0000000048a3', 'pd-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000048b0', 'pd-owner-b@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'pd-test-a', '00000000-0000-4000-a000-0000000048a0');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'pd-test-a' and u.email in ('pd-gm@example.invalid', 'pd-mgr@example.invalid', 'pd-staff@example.invalid');

select create_tenant_with_owner('Başka Firma', 'pd-test-b', '00000000-0000-4000-a000-0000000048b0');

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
grant execute on function pg_temp.tid(text) to public;
create function pg_temp.emp(no text) returns uuid language sql as $$
  select id from public.employees where employee_no = no and tenant_id = pg_temp.tid('pd-test-a')
$$;
grant execute on function pg_temp.emp(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('pd-test-a'), 'Merkez');
insert into public.departments (organization_id, name)
select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('pd-test-a');
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000048a1', d.id, 'Genel Müdür' from public.departments d where d.tenant_id = pg_temp.tid('pd-test-a');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('50000000-0000-4000-a000-0000000048a2', (select id from public.departments where tenant_id = pg_temp.tid('pd-test-a')), 'Satış Müdürü', '50000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a3', (select id from public.departments where tenant_id = pg_temp.tid('pd-test-a')), 'Satış Uzmanı', '50000000-0000-4000-a000-0000000048a2');
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id) values
  ('50000000-0000-4000-a000-0000000048a1', 'GM', 'Kemal', 'Arslan', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a1'),
  ('50000000-0000-4000-a000-0000000048a2', 'MD', 'Selin', 'Koç', current_date, 'indefinite', '00000000-0000-4000-a000-0000000048a2'),
  ('50000000-0000-4000-a000-0000000048a3', 'ST', 'Burak', 'Yıldız', date '2025-01-01', 'indefinite', '00000000-0000-4000-a000-0000000048a3');

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true)
$$;
grant execute on function pg_temp.as_user(text) to public;

create temp table ctx (excuse uuid, maternity uuid, annual uuid);
grant all on ctx to public;
insert into ctx default values;
create temp table runs (k text primary key, id uuid);
grant all on runs to public;

-- the firm copies and publishes the three templates
create function pg_temp.adopt(k text) returns uuid language plpgsql as $$
declare v uuid;
begin
  v := public.create_policy_from_template(pg_temp.tid('pd-test-a'), k, null);
  perform public.publish_policy_version((select pv.id from public.policy_versions pv where pv.policy_id = v));
  v := public.create_flow_from_template(pg_temp.tid('pd-test-a'), k, null);
  perform public.publish_flow_version((select id from public.flow_versions where flow_id = v));
  return v;
end $$;
grant execute on function pg_temp.adopt(text) to public;
create function pg_temp.ask(k text, flow uuid, body jsonb) returns void language sql as $$
  insert into runs values (k, public.start_request(pg_temp.tid('pd-test-a'), flow, body))
$$;
grant execute on function pg_temp.ask(text, uuid, jsonb) to public;
create function pg_temp.state(k text) returns text language sql as $$
  select coalesce(r.outcome, r.status) from public.flow_runs r where r.id = (select id from runs where runs.k = $1)
$$;

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a0');
update ctx set excuse = pg_temp.adopt('excuse_leave');
update ctx set maternity = pg_temp.adopt('maternity_leave');
update ctx set annual = pg_temp.adopt('annual_leave');
reset role;
update public.flow_versions set definition = jsonb_set(jsonb_set(definition, '{form,duplicate_minutes}', '0'), '{form,limit_per_hour}', '100')
where tenant_id = pg_temp.tid('pd-test-a');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a3');
-- Monday 15 March 2027 and later; the limit is 9 hours a month
select pg_temp.ask('two', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-03-15", "to": "2027-03-15"}, "baslangic": "10:00", "bitis": "12:00"}') from ctx;
select pg_temp.ask('touch', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-03-15", "to": "2027-03-15"}, "baslangic": "11:00", "bitis": "12:30"}') from ctx;
select pg_temp.ask('later', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-03-15", "to": "2027-03-15"}, "baslangic": "16:00", "bitis": "17:00"}') from ctx;
select pg_temp.ask('half', excuse, '{"tur": "Kişisel mazeret (yarım gün)", "tarih": {"from": "2027-03-16", "to": "2027-03-16"}}') from ctx;
select pg_temp.ask('over', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-03-17", "to": "2027-03-17"}, "baslangic": "09:00", "bitis": "12:00"}') from ctx;
select pg_temp.ask('april', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-04-05", "to": "2027-04-05"}, "baslangic": "09:00", "bitis": "12:00"}') from ctx;
select pg_temp.ask('night', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-04-06", "to": "2027-04-06"}, "baslangic": "20:00", "bitis": "21:00"}') from ctx;
select pg_temp.ask('back', excuse, '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-04-06", "to": "2027-04-06"}, "baslangic": "12:00", "bitis": "10:00"}') from ctx;
select pg_temp.ask('days', excuse, '{"tur": "Kişisel mazeret (yarım gün)", "tarih": {"from": "2027-04-07", "to": "2027-04-08"}}') from ctx;
select pg_temp.ask('father', excuse, '{"tur": "Babalık izni", "tarih": {"from": "2027-03-22", "to": "2027-04-02"}}') from ctx;
select throws_ok($$select public.start_request(pg_temp.tid('pd-test-a'), (select excuse from ctx), '{"tur": "Kişisel mazeret (saatlik)", "tarih": {"from": "2027-04-09", "to": "2027-04-09"}, "baslangic": "09:00"}')$$, '22023', null, 'an hourly leave needs both hours');
-- 24 weeks; 26 weeks and a day
select pg_temp.ask('mat', maternity, '{"tarih": {"from": "2027-01-04", "to": "2027-06-20"}}') from ctx;
select pg_temp.ask('matlong', maternity, '{"tarih": {"from": "2027-07-05", "to": "2028-01-03"}}') from ctx;
select pg_temp.ask('annual', annual, '{"tarih": {"from": "2027-05-24", "to": "2027-05-24"}, "sure": "Yarım gün"}') from ctx;
reset role;

select is(pg_temp.state('two'), 'waiting', 'two hours wait for the manager');
select is((select (context -> 'vars' ->> 'saat')::numeric from public.flow_runs where id = (select id from runs where k = 'two')), 2::numeric, 'counted as two hours');
select ok((select (context -> 'vars' ->> 'gun')::numeric between 0.2 and 0.3 from public.flow_runs where id = (select id from runs where k = 'two')), 'and as a part of the day');
select is(pg_temp.state('touch'), 'rejected', 'hours that touch another request are refused');
select is(pg_temp.state('later'), 'waiting', 'other hours of the same day are fine');
select is(pg_temp.state('half'), 'waiting', 'half a day fits the month');
select is(pg_temp.state('over'), 'rejected', 'the month limit counts every request of the month');
select is(pg_temp.state('april'), 'waiting', 'a new month starts from zero');
select is(pg_temp.state('night'), 'rejected', 'hours outside the working day are not leave');
select is(pg_temp.state('back'), 'rejected', 'the end must be after the start');
select is(pg_temp.state('days'), 'rejected', 'half a day needs a single date');
select is(pg_temp.state('father'), 'waiting', 'ten days of fatherhood leave are at the limit');
select is(pg_temp.state('mat'), 'waiting', '24 weeks of maternity leave wait for the manager');
select is(pg_temp.state('matlong'), 'rejected', 'more than 26 weeks is over the limit');
select is((select context -> 'vars' ->> 'gun' from public.flow_runs where id = (select id from runs where k = 'annual')), '0.5', 'annual leave still counts half a day');

set local role authenticated;
select pg_temp.as_user('00000000-0000-4000-a000-0000000048a0');
select is((select start_time || '-' || end_time from public.leave_calendar(pg_temp.tid('pd-test-a'), date '2027-04-05', date '2027-04-05') where start_time is not null), '09:00-12:00', 'the calendar gives the hours');
select pg_temp.as_user('00000000-0000-4000-a000-0000000048b0');
select throws_ok($$select * from public.leave_calendar(pg_temp.tid('pd-test-a'), date '2027-04-01', date '2027-04-30')$$, '42501', null, 'another firm sees nothing');
reset role;

select * from finish();
rollback;
