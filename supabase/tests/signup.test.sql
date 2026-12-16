-- Signup records: one transaction, abuse keys, HQ-only read, tenant isolation.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000000a0', 'signup-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000000b0', 'signup-b@example.invalid'),
  ('00000000-0000-4000-a000-0000000000c0', 'signup-hq@example.invalid');
insert into public.hq_staff (user_id) values ('00000000-0000-4000-a000-0000000000c0');
-- HQ reads tenants through hq.tenants.view (PR 1.4), so the staff member needs a role holding it.
insert into public.hq_role_assignments (user_id, role_id)
select '00000000-0000-4000-a000-0000000000c0', id from public.hq_roles where name = 'Yönetici';

-- 1-2: happy path
select lives_ok(
  $$select create_tenant_signup('00000000-0000-4000-a000-0000000000a0', 'Demir Lojistik A.Ş.', 'signup-a',
    '+905321234567', 'demirlojistik.example', false, '51-200', 'logistics', 'hr', null, '2026-12-taslak', true)$$,
  'signup creates tenant and signup record'
);
select results_eq(
  $$select s.marketing_consent_at is not null, (select string_agg(r.name, ',') from public.roles r where r.tenant_id = t.id)
    from public.tenant_signups s join public.tenants t on t.id = s.tenant_id where t.slug = 'signup-a'$$,
  $$values (true, 'Firma Sahibi')$$,
  'consent time stored, only the owner role is created'
);

-- 3-5: conflicts
select results_eq(
  $$select signup_conflicts('signup-a', '+905321234567', 'demirlojistik.example')$$,
  $$values (array['slug', 'phone', 'email_domain'])$$,
  'conflicts reports slug, phone and corporate domain'
);
select throws_ok(
  $$select create_tenant_signup('00000000-0000-4000-a000-0000000000b0', 'Başka Firma', 'signup-b',
    '+905321234567', 'baska.example', false, '1-10', 'retail', 'owner', null, '2026-12-taslak', false)$$,
  '23505', null, 'same phone cannot open a second trial'
);
select throws_ok(
  $$select create_tenant_signup('00000000-0000-4000-a000-0000000000b0', 'Başka Firma', 'signup-b',
    '+905339876543', 'demirlojistik.example', false, '1-10', 'retail', 'owner', null, '2026-12-taslak', false)$$,
  '23505', null, 'same corporate domain cannot open a second trial'
);

-- 6-7: personal domains are allowed twice, failed signup leaves nothing behind
select lives_ok(
  $$select create_tenant_signup('00000000-0000-4000-a000-0000000000b0', 'Başka Firma', 'signup-b',
    '+905339876543', 'gmail.com', true, '1-10', 'retail', 'owner', null, '2026-12-taslak', false)$$,
  'personal e-mail domain does not block'
);
select results_eq(
  $$select count(*)::int from public.tenants where slug like 'signup-%'$$,
  $$values (2)$$,
  'failed signups rolled back their tenant'
);

-- 8: callable only by service_role
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000000a0","role":"authenticated"}', true);
set local role authenticated;
select throws_ok(
  $$select signup_conflicts('x', '+905000000000', 'x.example')$$,
  '42501', null, 'authenticated cannot call signup functions'
);

-- 9-10: tenant owner cannot read signup records, HQ needs 2FA
select is_empty($$select 1 from public.tenant_signups$$, 'owner cannot read signup records');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000c0","role":"authenticated","aal":"aal1"}', true);
select is_empty($$select 1 from public.tenant_signups$$, 'HQ without 2FA reads nothing');
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000000c0","role":"authenticated","aal":"aal2"}', true);
select results_eq(
  $$select count(*)::int from public.tenant_signups s join public.tenants t on t.id = s.tenant_id
    where t.slug like 'signup-%'$$,
  $$values (2)$$,
  'HQ with 2FA reads signup records'
);

-- 12: anon
reset role;
set local role anon;
select throws_ok($$select 1 from public.tenant_signups$$, '42501', null, 'anon cannot read signup records');

select * from finish();
rollback;
