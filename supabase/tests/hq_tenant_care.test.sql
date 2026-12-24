-- HQ customer care: owner, tags, notes, tasks and timeline; closed to firms and to HQ without the permission. Live DB, rolled back.
begin;

create extension if not exists pgtap with schema extensions;

select plan(30);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000073a0', 'tc-owner@example.invalid'),
  ('00000000-0000-4000-a000-0000000073c0', 'tc-hq-none@example.invalid'),
  ('00000000-0000-4000-a000-0000000073c1', 'tc-hq-firms@example.invalid'),
  ('00000000-0000-4000-a000-0000000073c2', 'tc-hq-both@example.invalid');
insert into public.hq_staff (user_id) select id from auth.users where email like 'tc-hq-%@example.invalid';
insert into public.hq_roles (id, name) values
  ('20000000-0000-4000-a000-0000000073c1', 'Takip firma'), ('20000000-0000-4000-a000-0000000073c2', 'Takip firma ve destek');
insert into public.hq_role_permissions (role_id, permission_key) values
  ('20000000-0000-4000-a000-0000000073c1', 'hq.tenants.view'),
  ('20000000-0000-4000-a000-0000000073c2', 'hq.tenants.view'), ('20000000-0000-4000-a000-0000000073c2', 'hq.tenants.care'), ('20000000-0000-4000-a000-0000000073c2', 'hq.support.view');
insert into public.hq_role_assignments (user_id, role_id) values
  ('00000000-0000-4000-a000-0000000073c1', '20000000-0000-4000-a000-0000000073c1'),
  ('00000000-0000-4000-a000-0000000073c2', '20000000-0000-4000-a000-0000000073c2');

create function pg_temp.as_user(uid text, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-a000-0000000073' || uid,
    'role', 'authenticated', 'aal', aal)::text, true)
$$;
select create_tenant_with_owner('Takip Bir', 'tc-test-a', '00000000-0000-4000-a000-0000000073a0');
select create_tenant_with_owner('Takip İki', 'tc-test-b', '00000000-0000-4000-a000-0000000073a0');
create function pg_temp.tid(slug text) returns uuid language sql security definer as $$
  select id from public.tenants where tenants.slug = $1
$$;
insert into private.support_tickets (id, tenant_id, subject, category, priority, rating) values
  ('73000000-0000-4000-a000-000000000011', pg_temp.tid('tc-test-a'), 'Rapor açılmıyor', 'question', 'normal', 4);
insert into private.support_messages (id, tenant_id, ticket_id, hq, body, created_at)
  select '73000000-0000-4000-a000-000000000012', tenant_id, id, true, 'Bakıyoruz', created_at + interval '10 minutes'
  from private.support_tickets where id = '73000000-0000-4000-a000-000000000011';
create function pg_temp.care(p_path text[]) returns text language sql as $$
  select public.hq_tenant_care(pg_temp.tid('tc-test-a')) #>> p_path
$$;
create function pg_temp.call(p text) returns text language sql as $$
  select format('select public.%s', replace(p, '$t', quote_literal(pg_temp.tid('tc-test-a')) || '::uuid'))
$$;

set local role authenticated;
select pg_temp.as_user('a0');
select throws_ok(pg_temp.call('hq_tenant_care($t)'), '42501', null, 'a firm owner may not read the notes');
select throws_ok(pg_temp.call('hq_tenant_timeline($t)'), '42501', null, 'nor the timeline');
select throws_ok('select * from private.tenant_notes', '42501', null, 'nor the table');
select pg_temp.as_user('c0');
select throws_ok(pg_temp.call('hq_tenant_care($t)'), '42501', null, 'nor HQ without a permission');
select throws_ok('select public.hq_my_tenant_tasks()', '42501', null, 'nor the own tasks');
select pg_temp.as_user('c1');
select is(pg_temp.care('{notes}'), '[]', 'who may see firms reads them');
select is(pg_temp.care('{support}'), null, 'tickets stay out without a support permission');
select throws_ok(pg_temp.call($$hq_save_tenant_note($t, null, 'Not', false)$$), '42501', null, 'but may not write a note');
select throws_ok(pg_temp.call($$hq_set_tenant_care($t, null, '{}')$$), '42501', null, 'nor choose who looks after it');
select throws_ok(pg_temp.call($$hq_save_tenant_task($t, null, 'Ara', current_date, null)$$), '42501', null, 'nor add a task');
select pg_temp.as_user('c2', 'aal1');
select throws_ok(pg_temp.call($$hq_save_tenant_note($t, null, 'Not', false)$$), '42501', null, 'nothing without the second factor');

select pg_temp.as_user('c2');
select lives_ok(pg_temp.call($$hq_set_tenant_care($t, '00000000-0000-4000-a000-0000000073c1', array[' Büyük  firma ', 'pilot', 'Pilot', ''])$$),
  'the owner and the tags are saved');
select is((select x -> 'tags' from jsonb_array_elements(public.hq_tenants(pg_temp.tid('tc-test-a'))) x), '["Büyük firma", "pilot"]'::jsonb,
  'tags are trimmed and kept once');
select is((select x ->> 'care_owner' from jsonb_array_elements(public.hq_tenants(pg_temp.tid('tc-test-a'))) x), 'tc-hq-firms@example.invalid',
  'the list names who looks after the firm');
select throws_ok(pg_temp.call($$hq_set_tenant_care($t, '00000000-0000-4000-a000-0000000073c0', '{}')$$), '22023', null,
  'nobody who cannot open firms');
select throws_ok(pg_temp.call($$hq_set_tenant_care($t, null, array[repeat('a', 31)])$$), '22023', null, 'no endless tag');
select lives_ok(pg_temp.call($$hq_save_tenant_note($t, null, ' Fiyat sordu ', false)$$), 'a note is saved');
select lives_ok(pg_temp.call($$hq_save_tenant_note($t, null, 'Önemli', true)$$), 'and a pinned one');
select is(pg_temp.care('{notes,0,body}') || '/' || pg_temp.care('{notes,1,body}'), 'Önemli/Fiyat sordu', 'the pinned one comes first');
select lives_ok(pg_temp.call($$hq_save_tenant_task($t, null, 'Teklif gönder', current_date - 1, '00000000-0000-4000-a000-0000000073c2')$$),
  'a task is saved');
select is(public.hq_my_tenant_tasks() #>> '{0,title}', 'Teklif gönder', 'it is on the own list');
select lives_ok(pg_temp.call(format('hq_finish_tenant_task($t, %L, true)', pg_temp.care('{tasks,0,id}'))), 'and is finished');
select is(public.hq_my_tenant_tasks(), '[]'::jsonb, 'then it leaves the own list');
select is(pg_temp.care('{support,open}') || '/' || pg_temp.care('{support,rating}') || '/' || pg_temp.care('{support,answer}'), '1/4.0/600',
  'the tickets are summed up');
select is((select array_agg(distinct x ->> 'kind' order by x ->> 'kind') from jsonb_array_elements(public.hq_tenant_timeline(pg_temp.tid('tc-test-a'))) x),
  '{assigned,created,note,task,ticket}'::text[], 'the timeline holds them all');
select throws_ok(pg_temp.call(format('hq_save_tenant_note(%L, %L, %L, false)', pg_temp.tid('tc-test-b'), pg_temp.care('{notes,0,id}'), 'x')),
  'P0002', null, 'a note is not reached through another firm');

-- Somebody else with the permission.
reset role;
insert into public.hq_role_permissions (role_id, permission_key) values ('20000000-0000-4000-a000-0000000073c1', 'hq.tenants.care');
set local role authenticated;
select pg_temp.as_user('c1');
select throws_ok(pg_temp.call(format('hq_save_tenant_note($t, %L, %L, false)', pg_temp.care('{notes,0,id}'), 'Değişti')), '42501', null,
  'only the author changes the text');
select throws_ok(pg_temp.call(format('hq_delete_tenant_note($t, %L)', pg_temp.care('{notes,0,id}'))), '42501', null, 'or deletes it');
select pg_temp.as_user('c2');
select lives_ok(pg_temp.call(format('hq_delete_tenant_note($t, %L)', pg_temp.care('{notes,0,id}'))), 'the author does');

reset role;
delete from public.hq_staff where user_id = '00000000-0000-4000-a000-0000000073c1';
select is((select owner_id from private.tenant_care where tenant_id = pg_temp.tid('tc-test-a')), null, 'who leaves the team frees the firm');

select * from finish();
rollback;
