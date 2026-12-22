-- Checklists: due dates follow the hire and leave date. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(9);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000054a0', 'sd-owner@example.invalid');
select create_tenant_with_owner('Deneme Gıda', 'sd-test-a', '00000000-0000-4000-a000-0000000054a0');
create function pg_temp.tid() returns uuid language sql security definer as $$
  select id from public.tenants where slug = 'sd-test-a'
$$;
insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Satış' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (id, department_id, name)
select '50000000-0000-4000-a000-0000000054a1', id, 'Satış Uzmanı' from public.departments where tenant_id = pg_temp.tid();
insert into public.employees (id, position_id, employee_no, first_name, last_name, hire_date, contract_type) values
  ('40000000-0000-4000-a000-0000000054a1', '50000000-0000-4000-a000-0000000054a1', 'S1', 'Burak', 'Yıldız', date '2026-03-02', 'indefinite'),
  ('40000000-0000-4000-a000-0000000054a2', '50000000-0000-4000-a000-0000000054a1', 'S2', 'Ayşe', 'Kaya', date '2026-03-02', 'indefinite');
update public.employees set status = 'leaving', leave_date = date '2026-06-10' where tenant_id = pg_temp.tid() and employee_no in ('S1', 'S2');

-- S1: both lists for the dates on the card. S2: an exit list started by hand for another date.
insert into public.checklist_runs (id, tenant_id, employee_id, kind, anchor_on) values
  ('80000000-0000-4000-a000-0000000054a1', pg_temp.tid(), '40000000-0000-4000-a000-0000000054a1', 'offboarding', date '2026-06-10'),
  ('80000000-0000-4000-a000-0000000054a2', pg_temp.tid(), '40000000-0000-4000-a000-0000000054a1', 'onboarding', date '2026-03-02'),
  ('80000000-0000-4000-a000-0000000054a3', pg_temp.tid(), '40000000-0000-4000-a000-0000000054a2', 'offboarding', date '2026-06-01');
insert into public.checklist_tasks (run_id, tenant_id, sort, title, who, due_on, done_at) values
  ('80000000-0000-4000-a000-0000000054a1', pg_temp.tid(), 1, 'Açık', 'hr', date '2026-06-08', null),
  ('80000000-0000-4000-a000-0000000054a1', pg_temp.tid(), 2, 'Bitmiş', 'hr', date '2026-06-05', now()),
  ('80000000-0000-4000-a000-0000000054a2', pg_temp.tid(), 1, 'Giriş', 'hr', date '2026-03-04', null),
  ('80000000-0000-4000-a000-0000000054a3', pg_temp.tid(), 1, 'Elle', 'hr', date '2026-06-01', null);
create function pg_temp.due(t text) returns date language sql as $$
  select due_on from public.checklist_tasks where tenant_id = pg_temp.tid() and title = t
$$;

update public.employees set leave_date = date '2026-06-20' where tenant_id = pg_temp.tid() and employee_no in ('S1', 'S2');
select is(pg_temp.due('Açık'), date '2026-06-18', 'an unfinished task moves with the leave date');
select is(pg_temp.due('Bitmiş'), date '2026-06-05', 'a finished one keeps its date');
select is(pg_temp.due('Giriş'), date '2026-03-04', 'the entry list does not follow the leave date');
select is(pg_temp.due('Elle'), date '2026-06-01', 'a list started for another date stays');
select is((select anchor_on from public.checklist_runs where id = '80000000-0000-4000-a000-0000000054a1'), date '2026-06-20', 'the list carries the new date');

update public.employees set hire_date = date '2026-03-01', leave_date = date '2026-06-15' where id = '40000000-0000-4000-a000-0000000054a1';
select is(pg_temp.due('Giriş'), date '2026-03-03', 'the entry list follows the hire date');
select is(pg_temp.due('Açık'), date '2026-06-13', 'and an earlier leave date moves the task back');

update public.employees set status = 'active', leave_date = null where id = '40000000-0000-4000-a000-0000000054a1';
select is(pg_temp.due('Açık'), date '2026-06-13', 'clearing the leave date moves nothing');

update public.checklist_runs set status = 'closed', closed_at = now() where id = '80000000-0000-4000-a000-0000000054a2';
update public.employees set hire_date = date '2026-04-01' where id = '40000000-0000-4000-a000-0000000054a1';
select is(pg_temp.due('Giriş'), date '2026-03-03', 'a closed list stays');

select * from finish();
rollback;
