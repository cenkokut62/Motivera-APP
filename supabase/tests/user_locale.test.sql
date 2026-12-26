-- Interface language: each person sets only their own.
begin;

create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000060a0', 'lc-owner-a@example.invalid'),
  ('00000000-0000-4000-a000-0000000060a1', 'lc-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000060b0', 'lc-owner-b@example.invalid');
select create_tenant_with_owner('Dil Deneme', 'lc-test-a', '00000000-0000-4000-a000-0000000060a0');
select create_tenant_with_owner('Başka Firma', 'lc-test-b', '00000000-0000-4000-a000-0000000060b0');
insert into public.tenant_members (tenant_id, user_id)
select id, '00000000-0000-4000-a000-0000000060a1' from public.tenants where slug = 'lc-test-a';

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000060a0","role":"authenticated"}', true);
set local role authenticated;

-- The owner can see the colleague's profile but must not change their language.
update public.user_profiles set locale = 'de'
where user_id in ('00000000-0000-4000-a000-0000000060a0', '00000000-0000-4000-a000-0000000060a1', '00000000-0000-4000-a000-0000000060b0');

reset role;
select is((select locale from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000060a0'), 'de', 'own language is saved');
select is((select locale from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000060a1'), null, 'a colleague is not changed');
select is((select locale from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000060b0'), null, 'another firm is not changed');

set local role authenticated;
select throws_ok($$update public.user_profiles set locale = 'it' where user_id = auth.uid()$$, '23514', null, 'unknown language refused');
select throws_ok($$update public.user_profiles set email = 'x@example.invalid' where user_id = auth.uid()$$, '42501', null, 'only the language column is writable');
select is((select count(*) from public.user_profiles where user_id = '00000000-0000-4000-a000-0000000060b0'), 0::bigint, 'another firm cannot be read');

reset role;
select * from finish();
rollback;
