-- Surveys: one answer each, nothing but the count before closing or under five answers, firm walls,
-- the old mobile calls, the daily job and the rolling new-hire survey.
begin;

create extension if not exists pgtap with schema extensions;

select plan(38);

insert into auth.users (id, email)
select ('00000000-0000-4000-a000-0000000051' || lpad(n::text, 2, '0'))::uuid, 'sv' || n || '@example.invalid'
from generate_series(0, 9) n;
select create_tenant_with_owner('Anket Deneme', 'sv-test-a', '00000000-0000-4000-a000-000000005100');
select create_tenant_with_owner('Başka Firma', 'sv-test-b', '00000000-0000-4000-a000-000000005109');
insert into public.tenant_members (tenant_id, user_id)
select t.id, u.id from public.tenants t, auth.users u
where t.slug = 'sv-test-a' and u.email in (select 'sv' || n || '@example.invalid' from generate_series(1, 8) n);

create function pg_temp.tid(slug text) returns uuid language sql as $$
  select id from public.tenants where tenants.slug = $1
$$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub',
    '00000000-0000-4000-a000-0000000051' || lpad(n::text, 2, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.a() returns uuid language sql as $$ select current_setting('motivera.tenant')::uuid $$;
create function pg_temp.s(k text) returns uuid language sql as $$ select current_setting('motivera.' || k)::uuid $$;
grant execute on function pg_temp.tid(text), pg_temp.as_user(int), pg_temp.a(), pg_temp.s(text) to public;

insert into public.organizations (tenant_id, name) values (pg_temp.tid('sv-test-a'), 'Merkez');
insert into public.departments (id, organization_id, name)
select '51000000-0000-4000-a000-0000000000d1', id, 'Satış' from public.organizations where tenant_id = pg_temp.tid('sv-test-a');
insert into public.departments (id, organization_id, name)
select '51000000-0000-4000-a000-0000000000d2', id, 'Depo' from public.organizations where tenant_id = pg_temp.tid('sv-test-a');
insert into public.positions (id, department_id, name) values
  ('51000000-0000-4000-a000-0000000000a0', '51000000-0000-4000-a000-0000000000d1', 'Genel Müdür');
insert into public.positions (id, department_id, name, parent_position_id) values
  ('51000000-0000-4000-a000-0000000000a1', '51000000-0000-4000-a000-0000000000d1', 'Satış Uzmanı', '51000000-0000-4000-a000-0000000000a0'),
  ('51000000-0000-4000-a000-0000000000a2', '51000000-0000-4000-a000-0000000000d2', 'Depo Sorumlusu', '51000000-0000-4000-a000-0000000000a0');
-- 1 to 6 sell, 7 and 8 work in the warehouse.
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select case when n <= 6 then '51000000-0000-4000-a000-0000000000a1'::uuid else '51000000-0000-4000-a000-0000000000a2'::uuid end,
  'S' || n, 'Çalışan', n::text, date '2025-01-01', 'indefinite',
  ('00000000-0000-4000-a000-0000000051' || lpad(n::text, 2, '0'))::uuid
from generate_series(1, 8) n;

select set_config('motivera.tenant', pg_temp.tid('sv-test-a')::text, true);

set local role authenticated;
select pg_temp.as_user(0);
select lives_ok($$select public.open_survey(pg_temp.a(), 'Tavsiye anketi')$$, 'the old call still opens');
select set_config('motivera.classic', (select id::text from public.survey_list(pg_temp.a())), true);
select set_config('motivera.custom', public.save_survey(pg_temp.a(), jsonb_build_object('title', 'Nabız', 'action', 'open',
  'days', 7, 'remind', true, 'questions', jsonb_build_array(
    jsonb_build_object('kind', 'enps', 'text', 'Tavsiye eder misiniz?'),
    jsonb_build_object('kind', 'scale', 'text', 'Geri bildirim alıyor musunuz?'),
    jsonb_build_object('kind', 'choice', 'text', 'Ne iyileşsin?', 'options', jsonb_build_array('Servis', 'Yemek')),
    jsonb_build_object('kind', 'text', 'text', 'Eklemek istediğiniz'))))::text, true);
select throws_ok($$select public.save_survey(pg_temp.a(), '{"title":"x","action":"open","audience":"departments",
  "targets":["51000000-0000-4000-a000-0000000000d2"],"questions":[{"kind":"scale","text":"?"}]}'::jsonb)$$,
  'P0001', null, 'a group under five cannot be asked');
select throws_ok($$select public.save_survey(pg_temp.a(), '{"title":"x","questions":[{"kind":"choice","text":"?","options":["a"]}]}'::jsonb)$$,
  'P0001', null, 'a choice needs two options');
select is(public.survey_audience(pg_temp.a()) ->> 'all', '8', 'the audience counts accounts');

select pg_temp.as_user(1);
select is((select array_agg(id) from public.my_surveys(pg_temp.a())), array[pg_temp.s('classic')],
  'an old phone sees only what its screen can answer');
select is((select count(*)::int from public.my_survey_forms(pg_temp.a())), 2, 'the new call lists both');
select throws_ok($$select public.answer_survey(pg_temp.s('custom'), 9, null)$$, '42501', null, 'the old call refuses the new kind');
select throws_ok($$select public.answer_survey_form(pg_temp.s('custom'), '{"q1":9,"q2":4}')$$, 'P0001', null, 'every question is required');
select throws_ok($$select public.answer_survey_form(pg_temp.s('custom'), '{"q1":9,"q2":4,"q3":"Başka"}')$$, 'P0001', null, 'an unknown option is refused');
select throws_ok($$select public.answer_survey_form(pg_temp.s('custom'), '{"q1":9,"q2":6,"q3":"Yemek"}')$$, 'P0001', null, 'a score outside the scale is refused');
select lives_ok($$select public.answer_survey_form(pg_temp.s('custom'), '{"q1":10,"q2":4,"q3":"Servis","q4":"İyi"}')$$, 'a full answer');
select throws_ok($$select public.answer_survey_form(pg_temp.s('custom'), '{"q1":1,"q2":1,"q3":"Servis"}')$$, '42501', null, 'only once');
select throws_ok($$select * from public.survey_list(pg_temp.a())$$, '42501', null, 'staff cannot see results');
reset role;
select is((select count(*)::int from public.notifications n join public.employees e on e.id = n.employee_id
  where e.employee_no = 'S1' and n.tenant_id = pg_temp.a() and n.kind = 'survey_open' and n.read_at is null), 1,
  'answering reads only its own notice');
set local role authenticated;
do $$ begin
  for n in 2..7 loop
    perform pg_temp.as_user(n);
    perform public.answer_survey_form(pg_temp.s('custom'), jsonb_build_object('q1', 10, 'q2', 2, 'q3', 'Yemek'));
  end loop;
end $$;

select pg_temp.as_user(0);
select is((select summary from public.survey_list(pg_temp.a()) where id = pg_temp.s('custom')), '{"responses": 7}'::jsonb,
  'open shows only the count');
select is(public.remind_survey(pg_temp.s('custom')), 1, 'the one person left is reminded');
select is(public.remind_survey(pg_temp.s('custom')), 0, 'not twice in a day');
select lives_ok($$select public.add_survey_action(pg_temp.s('custom'), 'Servis saati değişecek')$$, 'an action is noted');
select set_config('motivera.action', (select actions #>> '{0,id}' from public.survey_list(pg_temp.a()) where id = pg_temp.s('custom')), true);

select pg_temp.as_user(9);
select throws_ok($$select public.close_survey(pg_temp.s('custom'))$$, '42501', null, 'another firm cannot close');
select throws_ok($$select public.remind_survey(pg_temp.s('custom'))$$, '42501', null, 'nor remind');
select throws_ok($$select public.set_survey_action(pg_temp.s('action'), true)$$, '42501', null, 'nor touch actions');
select throws_ok($$select public.save_survey(pg_temp.a(), '{"title":"x","questions":[{"kind":"text","text":"?"}]}'::jsonb)$$,
  '42501', null, 'nor write surveys');
select throws_ok($$select * from public.survey_list(pg_temp.a())$$, '42501', null, 'nor read them');

select pg_temp.as_user(0);
select public.close_survey(pg_temp.s('custom'));
select is((select summary #>> '{questions,q3,counts,Yemek}' from public.survey_list(pg_temp.a()) where id = pg_temp.s('custom')), '6',
  'closed shows every question');
-- Six of sales and one of the warehouse answered: showing sales alone would give the other away.
select is((select summary -> 'departments' from public.survey_list(pg_temp.a()) where id = pg_temp.s('custom')), 'null'::jsonb,
  'no breakdown that exposes the rest');

-- Planned, then launched by the daily job; a monthly one plans its successor; running twice changes nothing.
select set_config('motivera.plan', public.save_survey(pg_temp.a(), jsonb_build_object('title', 'Aylık', 'action', 'schedule',
  'repeat', 'monthly', 'days', 7, 'open_on', current_date + 1,
  'questions', jsonb_build_array(jsonb_build_object('kind', 'enps', 'text', 'Tavsiye?'))))::text, true);
select set_config('motivera.hire', public.save_survey(pg_temp.a(), jsonb_build_object('title', '30. gün', 'action', 'open',
  'repeat', 'hire', 'questions', jsonb_build_array(jsonb_build_object('kind', 'scale', 'text', 'Alıştınız mı?'))))::text, true);
reset role;
update private.surveys set opened_on = current_date where id = pg_temp.s('plan');
update private.surveys set opened_on = current_date - 1 where id = pg_temp.s('hire');
update public.employees set hire_date = current_date - 30 where tenant_id = pg_temp.a() and employee_no = 'S8';
select private.run_surveys();
select private.run_surveys();
select is((select status from private.surveys where id = pg_temp.s('plan')), 'open', 'the planned one opens');
select is((select count(*)::int from private.surveys where tenant_id = pg_temp.a() and title = 'Aylık'), 2, 'one successor');
select is((select count(*)::int from private.survey_participants where survey_id = pg_temp.s('hire')), 1, 'the 30th day asks once');
set local role authenticated;
select pg_temp.as_user(0);
select is((select asked from public.survey_list(pg_temp.a()) where id = pg_temp.s('hire')), null, 'nobody sees how many');
select is((select summary from public.survey_list(pg_temp.a()) where id = pg_temp.s('hire')), '{}'::jsonb, 'nor who answered');
select throws_ok($$select public.delete_survey(pg_temp.s('plan'))$$, '42501', null, 'an opened survey is not deleted');
reset role;
update private.surveys set closes_on = current_date - 1 where id = pg_temp.s('plan');
select private.run_surveys();
select is((select status from private.surveys where id = pg_temp.s('plan')), 'closed', 'overdue ones close');

-- Under five answers only the count is ever shown; the old call still writes its score and comment.
set local role authenticated;
select pg_temp.as_user(1);
select lives_ok($$select public.answer_survey(pg_temp.s('classic'), 9, 'yorum')$$, 'the old call still answers');
reset role;
select is((select array_agg(question || ':' || coalesce(score::text, comment) order by question)
  from private.survey_answers where survey_id = pg_temp.s('classic')), array['q1:9', 'q2:yorum'], 'as q1 and q2');
set local role authenticated;
select pg_temp.as_user(0);
select public.close_survey(pg_temp.s('classic'));
select is((select summary from public.survey_list(pg_temp.a()) where id = pg_temp.s('classic')), '{"responses": 1}'::jsonb,
  'closed under five shows only the count');

-- One automatic reminder, two days before closing.
select set_config('motivera.late', public.save_survey(pg_temp.a(), jsonb_build_object('title', 'Hatırlatmalı', 'action', 'open',
  'days', 7, 'remind', true, 'questions', jsonb_build_array(jsonb_build_object('kind', 'scale', 'text', 'Nasıl?'))))::text, true);
reset role;
update private.surveys set opened_on = current_date - 5, closes_on = current_date + 2 where id = pg_temp.s('late');
select private.run_surveys();
select private.run_surveys();
select is((select count(*)::int from public.notifications where tenant_id = pg_temp.a() and kind = 'survey_reminder'
  and data ->> 'survey_id' = pg_temp.s('late')::text), 8, 'each is reminded once');

-- Two departments of five or more are both shown.
insert into auth.users (id, email)
select ('00000000-0000-4000-a000-0000000051' || n)::uuid, 'sv' || n || '@example.invalid' from generate_series(10, 12) n;
insert into public.tenant_members (tenant_id, user_id)
select pg_temp.a(), ('00000000-0000-4000-a000-0000000051' || n)::uuid from generate_series(10, 12) n;
insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type, user_id)
select '51000000-0000-4000-a000-0000000000a2', 'S' || n, 'Çalışan', n::text, date '2025-01-01', 'indefinite',
  ('00000000-0000-4000-a000-0000000051' || n)::uuid from generate_series(10, 12) n;
set local role authenticated;
select pg_temp.as_user(0);
select set_config('motivera.two', public.save_survey(pg_temp.a(), jsonb_build_object('title', 'İki bölüm', 'action', 'open',
  'questions', jsonb_build_array(jsonb_build_object('kind', 'enps', 'text', 'Tavsiye?'),
    jsonb_build_object('kind', 'scale', 'text', 'Memnun musunuz?'))))::text, true);
do $$
declare
  n int;
begin
  foreach n in array array[1, 2, 3, 4, 5, 6] loop
    perform pg_temp.as_user(n);
    perform public.answer_survey_form(pg_temp.s('two'), '{"q1":10,"q2":5}');
  end loop;
  foreach n in array array[7, 8, 10, 11, 12] loop
    perform pg_temp.as_user(n);
    perform public.answer_survey_form(pg_temp.s('two'), '{"q1":0,"q2":2}');
  end loop;
end $$;
select pg_temp.as_user(0);
select public.close_survey(pg_temp.s('two'));
select set_config('motivera.departments', (select summary ->> 'departments' from public.survey_list(pg_temp.a())
  where id = pg_temp.s('two')), true);
select is((select jsonb_agg(jsonb_build_array(d ->> 'name', (d ->> 'responses')::int, (d ->> 'score')::int) order by d ->> 'name')
  from jsonb_array_elements(current_setting('motivera.departments')::jsonb) d),
  '[["Depo", 5, -100], ["Satış", 6, 100]]'::jsonb, 'both departments with their scores');
select is((select jsonb_agg(jsonb_build_array((d #>> '{values,q1}')::numeric, (d #>> '{values,q2}')::numeric) order by d ->> 'name')
  from jsonb_array_elements(current_setting('motivera.departments')::jsonb) d),
  '[[-100, 2], [100, 5]]'::jsonb, 'and a value per question');
reset role;

select * from finish();
rollback;
