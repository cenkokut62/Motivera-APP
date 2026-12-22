-- Data copy for the firm: owner only, recent password, sensitive data only on request, every download logged,
-- files readable only after a logged export. Live DB, rolled back. TCKN is made at run time.
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000008fa0', 'exp-owner-a@example.invalid', '{"full_name":"Selin Aydın"}'),
  ('00000000-0000-4000-a000-000000008fb0', 'exp-owner-b@example.invalid', '{"full_name":"Murat Koç"}');
select create_tenant_signup('00000000-0000-4000-a000-000000008fa0', 'Aydın Lojistik', 'exp-test-a',
  '+905321119811', 'aydin.example', false, '11-50', 'logistics', 'hr', null, '1.2', false);
select create_tenant_signup('00000000-0000-4000-a000-000000008fb0', 'Koç Yapı', 'exp-test-b',
  '+905321119812', 'koc.example', false, '1-10', 'construction', 'owner', null, '1.2', false);
create temp table ids on commit drop as
select t.id as a, (select id from public.tenants where slug = 'exp-test-b') as b, e.id as card
from public.tenants t join public.employees e on e.tenant_id = t.id where t.slug = 'exp-test-a';
grant select on ids to public;
-- A colleague: the owner reads the files of their own card anyway, so the file checks use someone else's.
insert into public.organizations (tenant_id, name) select a, 'Merkez' from ids;
insert into public.departments (organization_id, name)
  select o.id, 'Operasyon' from public.organizations o join ids on o.tenant_id = ids.a;
insert into public.positions (department_id, name)
  select d.id, 'Uzman' from public.departments d join ids on d.tenant_id = ids.a;
insert into public.employees (id, tenant_id, position_id, employee_no, first_name, last_name, hire_date, contract_type)
  select '00000000-0000-4000-a000-000000008fc0', a, p.id, 'X-2', 'Derya', 'Yılmaz', '2025-01-01', 'indefinite'
  from ids join public.positions p on p.tenant_id = a;

update public.tenants set payroll_data_enabled = true, special_data_enabled = true where id = (select a from ids);
insert into private.employee_secure (employee_id, tenant_id, national_id)
  select card, a, private.seal(a, (10000000000 + floor(random() * 1000))::text) from ids;
insert into private.employee_special (employee_id, tenant_id, blood_group)
  select card, a, private.seal(a, 'A Rh+') from ids;
insert into private.employee_salaries (employee_id, tenant_id, valid_from, pay_type, currency, net, gross)
  select card, a, '2026-01-01', 'monthly', 'TRY', private.seal(a, '40000'), private.seal(a, '55000') from ids;
insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on, note)
  select a, card, 'other', '2026-10-01', private.seal(a, 'Gizli açıklama') from ids;
insert into public.assets (tenant_id, tag, name) select a, 'Z-1', 'Dizüstü' from ids union all select b, 'Z-B', 'Diğer firma' from ids;
insert into public.employee_documents (tenant_id, employee_id, kind, file_path, mime_type, size_bytes)
  select a, c, 'Sağlık raporu', a || '/' || c || '/' || a || '.pdf', 'application/pdf', 10
  from ids, (select '00000000-0000-4000-a000-000000008fc0'::uuid as c) x;
insert into storage.objects (bucket_id, name)
  select 'documents', a || '/00000000-0000-4000-a000-000000008fc0/' || a || '.pdf' from ids
  union all select 'avatars', a || '/' || a || '.png' from ids
  union all select 'avatars', b || '/' || b || '.png' from ids;
update public.tenants set status = 'locked' where id = (select a from ids);

create function pg_temp.act(p_user text, p_age int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal1',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp',
      extract(epoch from now())::bigint - p_age)))::text, true)
$$;

set local role authenticated;
select pg_temp.act('00000000-0000-4000-a000-000000008fb0', 10);
select throws_ok($$select export_tenant_data((select a from ids))$$, '42501', null, 'another firm''s owner is refused');
select pg_temp.act('00000000-0000-4000-a000-000000008fa0', 3600);
select throws_ok($$select export_tenant_data((select a from ids))$$, '28000', null, 'an old password entry is refused');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-000000008fa0","role":"authenticated"}', true);
select throws_ok($$select export_tenant_data((select a from ids))$$, '28000', null, 'a token without amr is refused');
select pg_temp.act('00000000-0000-4000-a000-000000008fa0', 10);
select is_empty($$select 1 from storage.objects where name like (select a from ids) || '/%'$$,
  'no files before an export while locked');

create temp table out on commit drop as select export_tenant_data((select a from ids)) as d;
select is((select jsonb_array_length(d -> 'employees') from out), 2, 'a locked owner gets the staff');
select is((select d -> 'assets' -> 0 ->> 'tag' from out), 'Z-1', 'own assets');
select is((select jsonb_array_length(d -> 'assets') from out), 1, 'nothing of the other firm');
select ok((select not (d ? 'secure') and not (d ? 'salaries') and not (d ? 'special') from out), 'no sensitive tables by default');
select ok((select not (d -> 'employees' -> 0 ? 'sgk_no') from out), 'no SGK number by default: it can be the TCKN');
select ok((select d::text not like '%Gizli%' from out), 'no discipline note by default');
select is((select jsonb_array_length(d -> 'files') from out), 0, 'staff documents are not in the file list by default');
select results_eq($$select bucket_id from storage.objects where name like (select a from ids) || '/%'$$,
  $$values ('avatars')$$, 'photos open, staff documents stay closed');
select is_empty($$select 1 from storage.objects where name like (select b from ids) || '/%'$$, 'no files of the other firm');

create temp table full_out on commit drop as select export_tenant_data((select a from ids), true) as d;
select matches((select d -> 'secure' -> 0 ->> 'national_id' from full_out), '^[0-9]{11}$', 'TCKN on request');
select is((select d -> 'discipline' -> 0 ->> 'note' from full_out), 'Gizli açıklama', 'discipline note on request');
select is((select d -> 'salaries' -> 0 ->> 'net' from full_out), '40000', 'salary on request');
select ok((select d -> 'special' = 'null' from full_out), 'health data needs a live consent');
select is((select jsonb_array_length(d -> 'files') from full_out), 1, 'staff documents on request');
select results_eq($$select count(*)::int from storage.objects where name like (select a from ids) || '/%'$$,
  $$values (2)$$, 'staff documents open after a sensitive export');

reset role;
insert into public.employee_consents (tenant_id, employee_id, kind, version, source, given_at)
  select a, card, 'special_data', '2026-12', 'paper', now() from ids;
select is((select private.export_tenant_data(a, true) -> 'special' -> 0 ->> 'blood_group' from ids), 'A Rh+',
  'health data with a live consent');
select results_eq($$select actor_user_id, new_data from public.audit_log
  where tenant_id = (select a from ids) and action = 'export' order by id limit 2$$,
  $$values ('00000000-0000-4000-a000-000000008fa0'::uuid, '{"files":0,"payroll":false,"special":false,"employees":2,"sensitive":false}'::jsonb),
    ('00000000-0000-4000-a000-000000008fa0'::uuid, '{"files":1,"payroll":true,"special":true,"employees":2,"sensitive":true}'::jsonb)$$,
  'each download is logged without personal data');
update public.audit_log set created_at = now() - interval '2 hours'
  where tenant_id = (select a from ids) and action = 'export';
set local role authenticated;
select is_empty($$select 1 from storage.objects where name like (select a from ids) || '/%'$$, 'files close after an hour');
reset role;
update public.tenants set status = 'anonymized', owner_user_id = null where id = (select a from ids);
set local role authenticated;
select throws_ok($$select export_tenant_data((select a from ids))$$, '42501', null, 'nothing to export after anonymization');
reset role;

select * from finish();
rollback;
