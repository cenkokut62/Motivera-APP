-- Panel login: lockout counters (service_role only) and the panel access check.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(15);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000001a0', 'login-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000001b0', 'login-member@example.invalid'),
  ('00000000-0000-4000-a000-0000000001c0', 'login-other@example.invalid');
select create_tenant_with_owner('Kaya Tekstil', 'login-a', '00000000-0000-4000-a000-0000000001a0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'login-a';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'login-a';
select create_tenant_with_owner('Ege Gıda', 'login-b', '00000000-0000-4000-a000-0000000001c0');
-- Signup seeds no roles or organization since 2026-12-16; this test keeps the old starting point.
select private.seed_tenant_roles(id) from public.tenants where slug = 'login-b';
insert into public.organizations (tenant_id, name) select id, name from public.tenants where slug = 'login-b';
insert into public.tenant_members (tenant_id, user_id)
  select id, '00000000-0000-4000-a000-0000000001b0' from public.tenants where slug = 'login-a';

-- 1-4: five failures lock for 15 minutes and notify a real account
select results_eq(
  $$select count(*)::int from (select login_failed('Login-Owner@example.invalid ') r
    from generate_series(1, 4)) s where (s.r).locked_until is null and not (s.r).notify$$,
  $$values (4)$$,
  'four failures do not lock (address normalised)'
);
select results_eq(
  $$select locked_until between now() + interval '14 minutes' and now() + interval '16 minutes', notify
    from login_failed('login-owner@example.invalid')$$,
  $$values (true, true)$$,
  'fifth failure locks for 15 minutes and asks to notify'
);
select isnt(login_locked_until('login-owner@example.invalid'), null, 'lock is reported');
select is(
  (select count(*)::int from private.login_failures where email_hash like '%@%'),
  0, 'no plain e-mail stored'
);

-- 5: the next lock escalates to one hour
select results_eq(
  $$select bool_and((s.r).locked_until is null) from (select login_failed('login-owner@example.invalid') r
    from generate_series(1, 4)) s$$,
  $$values (true)$$,
  'counter restarts after a lock'
);
select results_eq(
  $$select locked_until between now() + interval '59 minutes' and now() + interval '61 minutes'
    from login_failed('login-owner@example.invalid')$$,
  $$values (true)$$,
  'second lock lasts one hour'
);

-- 7: unknown addresses lock too, without a notification
select results_eq(
  $$select bool_or((s.r).notify), bool_or((s.r).locked_until is not null)
    from (select login_failed('nobody@example.invalid') r from generate_series(1, 5)) s$$,
  $$values (false, true)$$,
  'unknown address locks without notification'
);

-- 8: success clears
select login_succeeded('login-owner@example.invalid');
select is(login_locked_until('login-owner@example.invalid'), null, 'success clears the lock');

-- 9: e-mail link pages are reserved slugs
select throws_ok(
  $$insert into public.tenants (name, slug, owner_user_id)
    values ('X', 'sifre-yenile', '00000000-0000-4000-a000-0000000001a0')$$,
  '23514', null, 'new reserved slug rejected'
);

-- 10-11: owner has panel access, a member without a role does not
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001a0","role":"authenticated"}', true);
set local role authenticated;
select results_eq($$select tenant_name from panel_access('login-a')$$, $$values ('Kaya Tekstil'::text)$$,
  'owner has panel access');
select is_empty($$select 1 from panel_access('login-b')$$, 'no access to another tenant');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000001b0","role":"authenticated"}', true);
select is_empty($$select 1 from panel_access('login-a')$$, 'member without panel.access is refused');

-- 13-14: lockout is service_role only
select throws_ok($$select login_failed('x@example.invalid')$$, '42501', null,
  'authenticated cannot record failures');
select throws_ok($$select 1 from private.login_failures$$, '42501', null,
  'authenticated cannot read lockout table');

-- 15: anon
reset role;
set local role anon;
select throws_ok($$select 1 from panel_access('login-a')$$, '42501', null, 'anon cannot check panel access');

select * from finish();
rollback;
