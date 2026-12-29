-- The ID card on the phone: a person gets their own card only. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(5);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000061a0', 'id-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000061a1', 'id-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000061b0', 'id-other@example.invalid');
select create_tenant_with_owner('Doğu Gıda', 'id-test-a', '00000000-0000-4000-a000-0000000061a0');
select create_tenant_with_owner('Batı Gıda', 'id-test-b', '00000000-0000-4000-a000-0000000061b0');
create function pg_temp.tid(s text default 'a') returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'id-test-' || s
$$;
create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000061' || uid,
    'role', 'authenticated')::text, true)
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000061a1', id, 'Satış Uzmanı' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
values ('50000000-0000-4000-a000-0000000061a1', 'ST', 'Burak', 'Yıldız', '2022-01-02', 'indefinite', '00000000-0000-4000-a000-0000000061a1');
insert into public.employee_personal (employee_id, mobile_phone)
select id, '+905320000061' from public.employees where tenant_id = pg_temp.tid() and employee_no = 'ST';

set local role authenticated;
select pg_temp.as_user('a1');
select is(public.my_id_card(pg_temp.tid()) - 'avatar_path' - 'logo_path' - 'firm_phone',
  '{"first_name":"Burak","last_name":"Yıldız","employee_no":"ST","hire_date":"2022-01-02","title":"Satış Uzmanı","department":"Satış","work_email":"","extension":"","mobile_phone":"+905320000061","firm_name":"Doğu Gıda","accent":"#06123C"}'::jsonb,
  'own card, without panel access');
select is(public.my_id_card(pg_temp.tid('b')), null, 'nothing from another firm');
select pg_temp.as_user('b0');
select is(public.my_id_card(pg_temp.tid()), null, 'an outsider gets nothing');
reset role;
select set_config('request.jwt.claims', '', true);
update public.employees set status = 'left', leave_date = current_date, leave_reason = '03'
where tenant_id = pg_temp.tid() and employee_no = 'ST';
set local role authenticated;
select pg_temp.as_user('a1');
select is(public.my_id_card(pg_temp.tid()), null, 'no card after leaving');
reset role;
select ok(not has_function_privilege('anon', 'public.my_id_card(uuid)', 'execute'), 'anon cannot call it');

select * from finish();
rollback;
