-- Only HQ with the permission writes public holidays. Live DB, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000033a0', 'hl-owner@example.invalid');
select create_tenant_with_owner('Deneme Lojistik', 'hl-test-a', '00000000-0000-4000-a000-0000000033a0');
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000033c0', 'hl-hq@example.invalid');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000033c0');
insert into public.hq_role_assignments (user_id, role_id)
select '00000000-0000-4000-a000-0000000033c0', r.id from public.hq_roles r where r.name = 'Yönetici';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000033a0", "role": "authenticated", "aal": "aal2"}', true);
select throws_ok($$select public.hq_save_holiday('2099-01-01', 'Yılbaşı')$$, '42501', null, 'a firm owner cannot add');
select throws_ok($$select public.hq_delete_holiday('2027-01-01')$$, '42501', null, 'nor delete');
select throws_ok($$insert into public.holidays (day, name) values ('2099-01-01', 'x')$$, '42501', null, 'nor write the table');
select is((select count(*)::int from public.holidays where day = '2027-01-01'), 1, 'but reads it');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-a000-0000000033c0", "role": "authenticated", "aal": "aal2"}', true);
select lives_ok($$select public.hq_save_holiday('2099-01-01', 'Yılbaşı')$$, 'HQ adds');
select lives_ok($$select public.hq_save_holiday('2099-01-01', 'Yeni yıl', true)$$, 'and writes over the same day');
select is((select name || ' ' || half_day from public.holidays where day = '2099-01-01'), 'Yeni yıl true', 'saved');
select lives_ok($$select public.hq_delete_holiday('2099-01-01')$$, 'and deletes');
select is((select count(*)::int from public.holidays where day = '2099-01-01'), 0, 'gone');
reset role;
select is((select count(*)::int from public.audit_log where table_name = 'holidays' and record_id = '2099-01-01'), 3,
  'each change is in the audit log');
select is((select count(*)::int from public.hq_role_permissions p join public.hq_roles r on r.id = p.role_id
  where p.permission_key = 'hq.holidays.manage' and r.name = 'Yönetici'), 1, 'the HQ admin role holds the key');

select * from finish();
rollback;
