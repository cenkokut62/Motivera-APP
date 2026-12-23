-- Firm ownership (doc §5): who may start, accept, take back; what moves along; HQ with a reason. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(37);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000043a0', 'ot-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a1', 'ot-panel@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a2', 'ot-staff@example.invalid'),
  ('00000000-0000-4000-a000-0000000043a3', null),
  ('00000000-0000-4000-a000-0000000043b0', 'ot-other@example.invalid'),
  ('00000000-0000-4000-a000-0000000043c0', 'ot-hq-view@example.invalid'),
  ('00000000-0000-4000-a000-0000000043c1', 'ot-hq-move@example.invalid');
select create_tenant_with_owner('Kuzey Gıda', 'ot-test-a', '00000000-0000-4000-a000-0000000043a0');
select create_tenant_with_owner('Güney Gıda', 'ot-test-b', '00000000-0000-4000-a000-0000000043b0');

create function pg_temp.tid(slug text default 'ot-test-a') returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.emp(no text) returns uuid language sql security definer as $$
  select id from public.employees where employee_no = no and tenant_id = (select id from public.tenants where slug = 'ot-test-a')
$$;
create function pg_temp.owner() returns text language sql security definer as $$
  select right(owner_user_id::text, 2) from public.tenants where slug = 'ot-test-a'
$$;
create function pg_temp.as_user(uid text, aal text default 'aal1') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000043' || uid,
    'role', 'authenticated', 'aal', aal, 'session_id', '43000000-0000-4000-c000-0000000000' || uid)::text, true)
$$;
create function pg_temp.start(uid text, no text) returns timestamptz language sql security definer as $$
  select public.start_owner_transfer(('00000000-0000-4000-a000-0000000043' || uid)::uuid, 'ot-test-a',
    (select id from public.employees where employee_no = no and tenant_id = (select id from public.tenants where slug = 'ot-test-a')))
$$;
create function pg_temp.kinds(no text) returns text language sql security definer as $$
  select string_agg(n.kind, ',' order by n.kind) from public.notifications n join public.employees e on e.id = n.employee_id
  where e.employee_no = no and e.tenant_id = (select id from public.tenants where slug = 'ot-test-a')
$$;
create function pg_temp.role_holder() returns text language sql security definer as $$
  select string_agg(right(ra.user_id::text, 2), ',') from public.role_assignments ra join public.roles r on r.id = ra.role_id
  where r.name = 'Firma Sahibi' and r.tenant_id = (select id from public.tenants where slug = 'ot-test-a')
$$;
create function pg_temp.mails(t text) returns int language sql security definer as $$
  select count(*)::int from private.outbox where template = t and channel = 'email'
    and tenant_id = (select id from public.tenants where slug = 'ot-test-a')
$$;

insert into public.organizations (tenant_id, name) values (pg_temp.tid(), 'Merkez');
insert into public.departments (organization_id, name) select id, 'Yönetim' from public.organizations where tenant_id = pg_temp.tid();
insert into public.positions (department_id, name) select id, 'Uzman' from public.departments where tenant_id = pg_temp.tid();
insert into public.tenant_members (tenant_id, user_id) select pg_temp.tid(), id from auth.users
  where id::text like '%43a1' or id::text like '%43a2' or id::text like '%43a3';
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select p.id, u.no, u.fn, u.ln, '2025-03-01', 'indefinite', u.id from public.positions p,
  (values ('OW', 'Selin', 'Aydın', '00000000-0000-4000-a000-0000000043a0'::uuid),
    ('PN', 'Kemal', 'Arslan', '00000000-0000-4000-a000-0000000043a1'),
    ('ST', 'Burak', 'Yıldız', '00000000-0000-4000-a000-0000000043a2'),
    ('NM', 'Pınar', 'Koç', '00000000-0000-4000-a000-0000000043a3'),
    ('NA', 'Deniz', 'Kaya', null)) u(no, fn, ln, id)
where p.tenant_id = pg_temp.tid();
insert into public.roles (tenant_id, name) values (pg_temp.tid(), 'Ofis');
insert into public.role_permissions (role_id, tenant_id, permission_key)
  select id, tenant_id, 'panel.access' from public.roles where tenant_id = pg_temp.tid() and name = 'Ofis';
insert into public.role_assignments (tenant_id, user_id, role_id)
  select tenant_id, '00000000-0000-4000-a000-0000000043a1', id from public.roles where tenant_id = pg_temp.tid() and name = 'Ofis';

insert into auth.sessions (id, user_id, aal) values
  ('43000000-0000-4000-c000-0000000000c0', '00000000-0000-4000-a000-0000000043c0', 'aal2'),
  ('43000000-0000-4000-c000-0000000000c1', '00000000-0000-4000-a000-0000000043c1', 'aal2');
insert into public.hq_staff (user_id) select id from auth.users where email like 'ot-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000043c0', 'Devir izleme deneme'), ('20000000-0000-4000-a000-0000000043c1', 'Devir deneme');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000043c0', 'hq.tenants.manage'), ('20000000-0000-4000-a000-0000000043c1', 'hq.tenants.transfer');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000043c0', '20000000-0000-4000-a000-0000000043c0'),
  ('00000000-0000-4000-a000-0000000043c1', '20000000-0000-4000-a000-0000000043c1');

-- Start
select ok(not has_function_privilege('authenticated', 'public.start_owner_transfer(uuid, text, uuid)', 'execute'),
  'only the server starts a transfer, after the password check');
select ok(not has_table_privilege('authenticated', 'private.owner_transfers', 'select'), 'the table is closed to clients');
select throws_ok($$select pg_temp.start('a1', 'ST')$$, '42501', null, 'someone else cannot start');
select throws_ok($$select pg_temp.start('b0', 'PN')$$, '42501', null, 'the owner of another firm cannot start');
select throws_like($$select pg_temp.start('a0', 'NA')$$, '%giriş hesabı yok%', 'a card without an account is refused');
select throws_like($$select pg_temp.start('a0', 'NM')$$, '%e-posta yok%', 'an account without an e-mail is refused');
select throws_like($$select pg_temp.start('a0', 'OW')$$, '%zaten firma sahibi%', 'the owner cannot pick themselves');
select throws_like($$select pg_temp.start('a0', 'ST')$$, '%paneline giremiyor%', 'they must be able to accept in the panel');
select is(pg_temp.start('a0', 'PN'), now() + interval '7 days', 'open for seven days');
select is(pg_temp.owner(), 'a0', 'nothing moves before the new owner accepts');
select is(pg_temp.kinds('PN'), 'owner_offer', 'the new owner is told');
select is(pg_temp.mails('owner_offer'), 1, 'and gets an e-mail');

-- Who sees it, who may answer
set local role authenticated;
select pg_temp.as_user('a1');
select is((select incoming from public.my_owner_transfer(pg_temp.tid())), true, 'the new owner sees the offer');
select pg_temp.as_user('a0');
select is((select to_name from public.my_owner_transfer(pg_temp.tid())), 'Kemal Arslan', 'the owner sees whom they asked');
select throws_ok($$select public.answer_owner_transfer(pg_temp.tid(), true)$$, '42501', null, 'the owner cannot accept for them');
select pg_temp.as_user('a2');
select is_empty($$select * from public.my_owner_transfer(pg_temp.tid())$$, 'a colleague sees nothing');
select throws_like($$select public.answer_owner_transfer(pg_temp.tid(), true)$$, '%artık geçerli değil%', 'nor may they answer');
select pg_temp.as_user('b0');
select is_empty($$select * from public.my_owner_transfer(pg_temp.tid())$$, 'another firm sees nothing');

-- Decline, take back, expire
select pg_temp.as_user('a1');
select lives_ok($$select public.answer_owner_transfer(pg_temp.tid(), false)$$, 'the new owner declines');
reset role;
select is(pg_temp.kinds('OW'), 'owner_declined', 'the owner is told');
select is(pg_temp.kinds('PN'), null, 'the offer leaves the bell');
select pg_temp.start('a0', 'PN');
update private.owner_transfers set expires_at = now() - interval '1 minute' where tenant_id = pg_temp.tid();
set local role authenticated;
select pg_temp.as_user('a1');
select throws_like($$select public.answer_owner_transfer(pg_temp.tid(), true)$$, '%artık geçerli değil%', 'an expired offer cannot be accepted');
reset role;
select pg_temp.start('a0', 'PN');

-- Accept
set local role authenticated;
select pg_temp.as_user('a1');
select lives_ok($$select public.answer_owner_transfer(pg_temp.tid(), true)$$, 'the new owner accepts');
reset role;
select is(pg_temp.owner(), 'a1', 'the firm has a new owner');
select is(pg_temp.role_holder(), 'a1', 'the owner role moved along');
select is(pg_temp.mails('owner_changed'), 2, 'both get an e-mail');
select is(pg_temp.kinds('OW'), 'owner_changed,owner_declined', 'the old owner is told');
select ok(exists (select 1 from public.tenant_members where tenant_id = pg_temp.tid()
  and user_id = '00000000-0000-4000-a000-0000000043a0'), 'the old owner keeps their membership');
select ok(exists (select 1 from public.audit_log where tenant_id = pg_temp.tid() and table_name = 'tenant_owner'
  and actor_user_id = '00000000-0000-4000-a000-0000000043a1'), 'the change is in the audit log');
select throws_ok($$select pg_temp.start('a0', 'PN')$$, '42501', null, 'the old owner has no say any more');

-- HQ
set local role authenticated;
select pg_temp.as_user('c0', 'aal2');
select throws_ok($$select public.hq_transfer_owner(pg_temp.tid(), pg_temp.emp('OW'), 'Sahibe ulaşılamıyor')$$, '42501', null,
  'managing firms is not enough');
select pg_temp.as_user('c1', 'aal2');
select is((select string_agg(full_name, ', ') from public.hq_owner_candidates(pg_temp.tid())), 'Burak Yıldız, Selin Aydın',
  'HQ picks among people with an account and an e-mail');
select throws_ok($$select public.hq_transfer_owner(pg_temp.tid(), pg_temp.emp('ST'), ' ')$$, '23514', null, 'a reason is required');
reset role;
update public.tenants set status = 'locked' where id = pg_temp.tid();
insert into public.tenant_lifecycle_events (tenant_id, from_status, to_status, reason, created_at)
values (pg_temp.tid(), 'active', 'locked', 'Ödeme gelmedi', now() - interval '20 days');
set local role authenticated;
select pg_temp.as_user('c1', 'aal2');
select lives_ok($$select public.hq_transfer_owner(pg_temp.tid(), pg_temp.emp('ST'), 'Sahip işten ayrıldı')$$, 'HQ moves it, also in a locked firm');
reset role;
select is(pg_temp.owner(), 'a2', 'the firm has the owner HQ chose');
select is((select reason from public.tenant_lifecycle_events where tenant_id = pg_temp.tid() and event = 'owner'),
  'Sahip işten ayrıldı', 'the reason stays in the history');
select ok(private.locked_since(pg_temp.tid()) < now() - interval '19 days', 'the 30 locked days do not start again');

select * from finish();
rollback;
