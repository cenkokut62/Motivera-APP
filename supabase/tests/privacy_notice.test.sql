-- Firm privacy notice and its acceptance (PR 2.4e). Runs on the live DB and rolls back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email, phone) values
  ('00000000-0000-4000-a000-0000000010a1', 'pn-owner@example.invalid', null),
  ('00000000-0000-4000-a000-0000000010b1', 'pn-staff@example.invalid', '905321119801'),
  ('00000000-0000-4000-a000-0000000010c1', 'pn-other@example.invalid', null);
select create_tenant_signup('00000000-0000-4000-a000-0000000010a1', 'Ege Lojistik', 'pn-test-a',
  '+905321119811', 'ege.example', false, '11-50', 'logistics', 'hr', null, '2026-12-taslak', false);
select create_tenant_signup('00000000-0000-4000-a000-0000000010c1', 'Marmara Yapı', 'pn-test-b',
  '+905321119812', 'marmara.example', false, '11-50', 'construction', 'hr', null, '2026-12-taslak', false);
-- Signup builds no structure (2026-12-16): one position per test firm.
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug in ('pn-test-a');
insert into public.departments (organization_id, name)
select o.id, 'Yönetim' from public.organizations o join public.tenants t on t.id = o.tenant_id where t.slug in ('pn-test-a');
insert into public.positions (department_id, name)
select d.id, 'Yönetici' from public.departments d join public.tenants t on t.id = d.tenant_id where t.slug in ('pn-test-a');
create temp table ids on commit drop as
select (select id from public.tenants where slug = 'pn-test-a') as tenant_a,
  (select p.id from public.positions p join public.tenants t on t.id = p.tenant_id
    where t.slug = 'pn-test-a') as pos_a;
grant select on ids to public;
select public.create_employee_account('00000000-0000-4000-a000-0000000010a1', (select tenant_a from ids),
  '00000000-0000-4000-a000-0000000010b1', true, jsonb_build_object('position_id', (select pos_a from ids),
    'employee_no', 'P-1', 'first_name', 'Selin', 'last_name', 'Aksoy', 'hire_date', '2025-03-01',
    'contract_type', 'indefinite'), jsonb_build_object('mobile_phone', '+905321119801'));

create function pg_temp.as_user(uid text) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', uid, 'role', 'authenticated', 'aal', 'aal1')::text, true)
$$;
create function pg_temp.notice(n int) returns text language sql as $$
  select 'Ege Lojistik A.Ş. çalışan kişisel verilerinin işlenmesine ilişkin aydınlatma metni, sürüm ' || n
$$;

set local role authenticated;

-- 1-3: settings.edit publishes; versions count up; staff cannot publish
select pg_temp.as_user('00000000-0000-4000-a000-0000000010a1');
select is(public.publish_legal_text((select tenant_a from ids), 'privacy_notice', pg_temp.notice(1)), 1,
  'the owner publishes version 1');
select is(public.publish_legal_text((select tenant_a from ids), 'privacy_notice', pg_temp.notice(2)), 2,
  'a new text is version 2');
select pg_temp.as_user('00000000-0000-4000-a000-0000000010b1');
select throws_ok($$select public.publish_legal_text((select tenant_a from ids), 'privacy_notice',
    pg_temp.notice(9))$$, '42501', null, 'staff cannot publish');

-- 4-5: staff reads the texts; direct writes are closed
select results_eq($$select max(version) from public.tenant_legal_texts where kind = 'privacy_notice'$$,
  $$values (2)$$, 'staff reads the firm''s notice');
select throws_ok($$insert into public.tenant_legal_texts (tenant_id, kind, version, body)
    values ((select tenant_a from ids), 'privacy_notice', 7, pg_temp.notice(7))$$, '42501', null,
  'no direct insert');

-- 6-8: acceptance of the latest version only, once
select throws_ok($$select public.accept_privacy_notice((select tenant_a from ids), 1)$$, '22023', null,
  'an old version cannot be accepted');
select public.accept_privacy_notice((select tenant_a from ids), 2);
select public.accept_privacy_notice((select tenant_a from ids), 2);
select results_eq($$select version, source, withdrawn_at is null from public.employee_consents
    where kind = 'privacy_notice'$$, $$values ('2', 'mobile', true)$$,
  'version 2 is accepted once, from mobile');
select pg_temp.as_user('00000000-0000-4000-a000-0000000010a1');
select public.publish_legal_text((select tenant_a from ids), 'privacy_notice', pg_temp.notice(3));
select pg_temp.as_user('00000000-0000-4000-a000-0000000010b1');
select public.accept_privacy_notice((select tenant_a from ids), 3);
select results_eq($$select version, withdrawn_at is null from public.employee_consents
    where kind = 'privacy_notice' order by given_at, version$$, $$values ('2', false), ('3', true)$$,
  'a new version closes the old acceptance and keeps it as history');

-- 9-10: other tenants
select pg_temp.as_user('00000000-0000-4000-a000-0000000010c1');
select is_empty($$select 1 from public.tenant_legal_texts$$, 'another firm cannot read the texts');
select throws_ok($$select public.accept_privacy_notice((select tenant_a from ids), 3)$$, '42501', null,
  'someone without a card in the firm cannot accept');

reset role;
select * from finish();
rollback;
