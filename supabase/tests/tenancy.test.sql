-- Cross-tenant isolation for tenants and tenant_members.
-- Runs on the live DB inside one transaction and rolls back (decision doc v1.7).
begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

-- Fixtures: two tenants, one member each.
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'rls-test-a@example.invalid'),
  ('00000000-0000-4000-a000-00000000000b', 'rls-test-b@example.invalid');

insert into public.tenants (id, name, slug, owner_user_id) values
  ('10000000-0000-4000-a000-00000000000a', 'A Holding', 'rls-test-a', '00000000-0000-4000-a000-00000000000a'),
  ('10000000-0000-4000-a000-00000000000b', 'B Lojistik', 'rls-test-b', '00000000-0000-4000-a000-00000000000b');

insert into public.tenant_members (tenant_id, user_id) values
  ('10000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-00000000000a'),
  ('10000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000b');

-- Act as user A.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000000a","role":"authenticated"}', true);

select results_eq(
  $$select slug from public.tenants where slug like 'rls-test-%'$$,
  $$values ('rls-test-a')$$,
  'A sees only its own tenant'
);
select is_empty(
  $$select 1 from public.tenant_members where tenant_id = '10000000-0000-4000-a000-00000000000b'$$,
  'A cannot read B memberships'
);
select results_eq(
  $$select count(*)::int from public.tenant_members where user_id = '00000000-0000-4000-a000-00000000000a'$$,
  $$values (1)$$,
  'A reads its own membership'
);
select throws_ok(
  $$insert into public.tenants (name, slug, owner_user_id)
    values ('Sahte', 'rls-test-x', '00000000-0000-4000-a000-00000000000a')$$,
  '42501', null, 'A cannot create tenants'
);
select throws_ok(
  $$insert into public.tenant_members (tenant_id, user_id)
    values ('10000000-0000-4000-a000-00000000000b', '00000000-0000-4000-a000-00000000000a')$$,
  '42501', null, 'A cannot join tenant B'
);
select is_empty(
  $$update public.tenants set name = 'ele geçirildi'
    where id = '10000000-0000-4000-a000-00000000000b' returning id$$,
  'A cannot update tenant B'
);
-- Members may delete memberships of their own tenant (panel_members), so RLS filters B's rows out.
select is_empty(
  $$delete from public.tenant_members where tenant_id = '10000000-0000-4000-a000-00000000000b' returning 1$$,
  'A cannot delete B memberships'
);

-- Anonymous visitor sees nothing.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$select 1 from public.tenants$$,
  '42501', null, 'anon cannot read tenants'
);

-- B's data is unchanged.
reset role;
select results_eq(
  $$select name from public.tenants where id = '10000000-0000-4000-a000-00000000000b'$$,
  $$values ('B Lojistik')$$,
  'tenant B name unchanged'
);
select results_eq(
  $$select count(*)::int from public.tenant_members where tenant_id = '10000000-0000-4000-a000-00000000000b'$$,
  $$values (1)$$,
  'tenant B membership unchanged'
);

select * from finish();
rollback;
