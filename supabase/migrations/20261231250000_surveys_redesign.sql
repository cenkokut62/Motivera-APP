-- Surveys redesign (doc §7, decision 2026-12-27).
-- * A survey has up to ten questions (enps, scale 1-5, choice, text), an audience (firm, departments, locations),
--   drafts, a planned start, a closing date, one automatic reminder and monthly or quarterly repeats.
-- * 'hire' surveys ask each new person 30 days after they start. While open nobody sees who or how many.
-- * An answer is one row per question with no person, no time and nothing that ties the rows of one person together.
--   Results still open only after closing with five answers or more; departments under five stay hidden.
-- * Old mobile builds keep my_surveys / answer_survey and only see surveys their one screen can answer.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create function private.classic_questions()
returns jsonb language sql immutable set search_path = ''
as $$
  select jsonb_build_array(
    jsonb_build_object('id', 'q1', 'kind', 'enps', 'text', 'Bu işyerini bir tanıdığınıza ne kadar tavsiye edersiniz?'),
    jsonb_build_object('id', 'q2', 'kind', 'text', 'text', 'Yorumunuz'))
$$;

-- The old mobile screen shows the fixed question, a score and an optional comment.
create function private.is_classic(p_questions jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select p_questions -> 0 = private.classic_questions() -> 0
    and (jsonb_array_length(p_questions) = 1
      or (jsonb_array_length(p_questions) = 2 and p_questions -> 1 ->> 'kind' = 'text'))
$$;

alter table private.surveys drop constraint surveys_status_check;
alter table private.surveys
  add constraint surveys_status_check check (status in ('draft', 'planned', 'open', 'closed')),
  add column questions jsonb not null default private.classic_questions(),
  add column audience text not null default 'all' check (audience in ('all', 'departments', 'locations')),
  add column targets uuid[] not null default '{}',
  add column repeat text not null default 'once' check (repeat in ('once', 'monthly', 'quarterly', 'hire')),
  add column days smallint check (days between 1 and 60),
  add column closes_on date,
  add column remind boolean not null default false,
  add column reminded_at timestamptz;

alter table private.survey_answers
  add column question text not null default 'q1',
  add column choice text,
  alter column score drop not null;
alter table private.survey_answers alter column question drop default;
-- Comments become answers to the second question.
insert into private.survey_answers (survey_id, tenant_id, department_id, question, comment)
select survey_id, tenant_id, department_id, 'q2', comment from private.survey_answers where comment is not null;
update private.survey_answers set comment = null where question = 'q1' and comment is not null;

create table private.survey_actions (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null,
  tenant_id uuid not null,
  body text not null check (length(btrim(body)) between 1 and 300),
  owner text check (length(owner) <= 120),
  due_on date,
  done boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (survey_id, tenant_id) references private.surveys (id, tenant_id) on delete cascade
);
create index survey_actions_survey on private.survey_actions (survey_id, tenant_id);
alter table private.survey_actions enable row level security;
revoke all on private.survey_actions from anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage',
  'policy_reminder', 'policy_review', 'request_message', 'survey_reminder'));
select pg_temp.patch('private.push_topic(text)', $a$'survey_open', $a$, $b$'survey_open', 'survey_reminder', $b$);

-- Returns the questions in their stored form or raises.
create function private.check_questions(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  q jsonb;
  v jsonb := '[]';
  v_i int := 0;
  v_enps int := 0;
  v_kind text;
  v_text text;
  v_options jsonb;
begin
  if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) not between 1 and 10 then
    raise exception 'Ankette 1 ile 10 arasında soru olmalı';
  end if;
  for q in select value from jsonb_array_elements(p) loop
    v_i := v_i + 1;
    v_kind := q ->> 'kind';
    v_text := btrim(coalesce(q ->> 'text', ''));
    if v_kind is null or v_kind not in ('enps', 'scale', 'choice', 'text') or length(v_text) not between 1 and 300 then
      raise exception 'Soru metni ya da türü geçersiz';
    end if;
    v_enps := v_enps + (v_kind = 'enps')::int;
    v_options := null;
    if v_kind = 'choice' then
      select jsonb_agg(o order by first) into v_options from (
        select btrim(value) as o, min(ordinality) as first
        from jsonb_array_elements_text(q -> 'options') with ordinality
        where btrim(value) <> '' group by btrim(value)) x;
      if coalesce(jsonb_array_length(v_options), 0) not between 2 and 8
        or exists (select 1 from jsonb_array_elements_text(v_options) o where length(o) > 80) then
        raise exception 'Seçenekli soruda 2 ile 8 arasında seçenek olmalı';
      end if;
    end if;
    v := v || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'id', 'q' || v_i, 'kind', v_kind, 'text', v_text, 'options', v_options)));
  end loop;
  if v_enps > 1 then
    raise exception 'Ankette en çok bir tavsiye puanı sorusu olabilir';
  end if;
  return v;
end
$$;

-- The people an audience reaches: with an account, not left.
create function private.survey_people(p_tenant_id uuid, p_audience text, p_targets uuid[])
returns table (id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e
  where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null and (p_audience = 'all'
    or (p_audience = 'locations' and e.location_id = any (p_targets))
    or (p_audience = 'departments' and exists (select 1 from public.positions p
      where p.id = e.position_id and p.department_id = any (p_targets))))
$$;
revoke all on function private.survey_people(uuid, text, uuid[]) from public, anon, authenticated;

create function private.survey_notify(p_id uuid, p_kind text, p_employee_ids uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select s.tenant_id, p.employee_id, p_kind, jsonb_build_object('title', s.title, 'survey_id', s.id)
  from private.survey_participants p join private.surveys s on s.id = p.survey_id
  where p.survey_id = p_id and not p.answered and (p_employee_ids is null or p.employee_id = any (p_employee_ids));
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function private.survey_notify(uuid, text, uuid[]) from public, anon, authenticated;

-- Opens a draft or planned survey and, for a repeating one, plans the next.
create function private.launch_survey(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s private.surveys;
begin
  update private.surveys x set status = 'open', opened_on = current_date,
    closes_on = case when x.repeat <> 'hire' then current_date + x.days end
  where x.id = p_id and x.status in ('draft', 'planned') returning x.* into s;
  if s.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.repeat <> 'hire' then
    if s.audience <> 'all'
      and (select count(*) from private.survey_people(s.tenant_id, s.audience, s.targets)) < 5 then
      raise exception 'Seçilen grupta en az beş hesaplı çalışan olmalı';
    end if;
    insert into private.survey_participants (survey_id, tenant_id, employee_id)
    select s.id, s.tenant_id, x.id from private.survey_people(s.tenant_id, s.audience, s.targets) x;
    perform private.survey_notify(s.id, 'survey_open', null);
  end if;
  if s.repeat in ('monthly', 'quarterly') then
    insert into private.surveys (tenant_id, title, status, questions, audience, targets, repeat, days, remind, opened_on)
    values (s.tenant_id, s.title, 'planned', s.questions, s.audience, s.targets, s.repeat, s.days, s.remind,
      (current_date + case s.repeat when 'monthly' then interval '1 month' else interval '3 months' end)::date);
  end if;
end
$$;
revoke all on function private.launch_survey(uuid) from public, anon, authenticated;

-- p: {title, questions, audience, targets, repeat, days, remind, action: draft|schedule|open, open_on}
create function private.save_survey(p_tenant_id uuid, p_id uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
  v_action text := coalesce(p ->> 'action', 'draft');
  v_title text := btrim(p ->> 'title');
  v_questions jsonb;
  v_audience text := coalesce(p ->> 'audience', 'all');
  v_repeat text := coalesce(p ->> 'repeat', 'once');
  v_targets uuid[];
  v_on date := coalesce((p ->> 'open_on')::date, current_date);
begin
  if not private.has_permission(p_tenant_id, 'surveys.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_questions := private.check_questions(p -> 'questions');
  if v_action = 'schedule' and v_on <= current_date then
    raise exception 'Zamanlama için ileri bir gün seçin';
  end if;
  select coalesce(array_agg(value::uuid), '{}') into v_targets
  from jsonb_array_elements_text(coalesce(p -> 'targets', '[]'::jsonb));
  if v_audience = 'all' then
    v_targets := '{}';
  end if;
  if v_id is null then
    insert into private.surveys (tenant_id, title, status, questions)
    values (p_tenant_id, v_title, 'draft', v_questions) returning id into v_id;
  end if;
  update private.surveys s set title = v_title, questions = v_questions, audience = v_audience, targets = v_targets,
    repeat = v_repeat, days = (p ->> 'days')::smallint, remind = coalesce((p ->> 'remind')::boolean, false),
    status = case when v_action = 'schedule' then 'planned' else 'draft' end,
    opened_on = case when v_action = 'schedule' then v_on else current_date end
  where s.id = v_id and s.tenant_id = p_tenant_id and s.status in ('draft', 'planned');
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_action = 'open' then
    perform private.launch_survey(v_id);
  end if;
  return v_id;
end
$$;

-- The old one-field call keeps working.
create or replace function private.open_survey(p_tenant_id uuid, p_title text)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select private.save_survey(p_tenant_id, null, jsonb_build_object(
    'title', p_title, 'questions', private.classic_questions(), 'action', 'open'))
$$;

create function private.delete_survey(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.surveys s
  where s.id = p_id and s.status in ('draft', 'planned') and private.has_permission(s.tenant_id, 'surveys.manage');
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

-- People who have not answered, at most once a day. Only the number comes back.
create function private.send_survey_reminder(p_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.surveys set reminded_at = now()
  where id = p_id and status = 'open' and repeat <> 'hire'
    and (reminded_at is null or reminded_at < now() - interval '23 hours');
  if not found then
    return 0;
  end if;
  return private.survey_notify(p_id, 'survey_reminder', null);
end
$$;
revoke all on function private.send_survey_reminder(uuid) from public, anon, authenticated;

create function private.remind_survey(p_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.surveys s where s.id = p_id
    and private.has_permission(s.tenant_id, 'surveys.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.send_survey_reminder(p_id);
end
$$;

create function private.survey_audience(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'surveys.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'all', (select count(*) from private.survey_people(p_tenant_id, 'all', '{}')),
    'departments', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'people',
        (select count(*) from private.survey_people(p_tenant_id, 'departments', array[d.id]))) order by d.name)
      from public.departments d join public.organizations o on o.id = d.organization_id
      where o.tenant_id = p_tenant_id), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'people',
        (select count(*) from private.survey_people(p_tenant_id, 'locations', array[l.id]))) order by l.name)
      from public.locations l where l.tenant_id = p_tenant_id), '[]'::jsonb));
end
$$;

-- Unanswered surveys of the caller.
create function private.my_survey_forms(p_tenant_id uuid)
returns table (id uuid, title text, opened_on date, closes_on date, questions jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.opened_on, s.closes_on, s.questions from private.survey_participants p
  join private.surveys s on s.id = p.survey_id and s.status = 'open'
  join public.employees e on e.id = p.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where p.tenant_id = p_tenant_id and not p.answered and private.tenant_has_feature(p_tenant_id, 'survey')
  order by s.opened_on, s.title
$$;

create or replace function private.my_surveys(p_tenant_id uuid)
returns table (id uuid, title text, opened_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id, f.title, f.opened_on from private.my_survey_forms(p_tenant_id) f
  where private.is_classic(f.questions)
$$;

-- p_answers: {"q1": 8, "q2": "text", "q3": "option"}. Every question except text must be answered.
create function private.answer_survey_form(p_id uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_emp uuid;
  v_department uuid;
  v_questions jsonb;
  q jsonb;
  v_value text;
  v_score int;
begin
  -- The row is locked, so two calls at once cannot both answer.
  update private.survey_participants p set answered = true
  from private.surveys s, public.employees e
  where p.survey_id = p_id and s.id = p.survey_id and s.status = 'open' and e.id = p.employee_id
    and e.user_id = (select auth.uid()) and e.status <> 'left' and not p.answered
    and private.tenant_has_feature(p.tenant_id, 'survey')
  returning p.tenant_id, p.employee_id, s.questions into v_tenant, v_emp, v_questions;
  if v_emp is null then
    raise exception 'Bu anketi yanıtlayamazsınız' using errcode = '42501';
  end if;
  select pos.department_id into v_department
  from public.employees e left join public.positions pos on pos.id = e.position_id where e.id = v_emp;
  for q in select value from jsonb_array_elements(v_questions) loop
    v_value := nullif(btrim(coalesce(p_answers ->> (q ->> 'id'), '')), '');
    if q ->> 'kind' = 'text' then
      if v_value is not null then
        insert into private.survey_answers (survey_id, tenant_id, department_id, question, comment)
        values (p_id, v_tenant, v_department, q ->> 'id', v_value);
      end if;
      continue;
    end if;
    if v_value is null then
      raise exception 'Bütün soruları yanıtlayın';
    end if;
    if q ->> 'kind' = 'choice' then
      if not (q -> 'options') ? v_value then
        raise exception 'Seçenek geçersiz';
      end if;
      insert into private.survey_answers (survey_id, tenant_id, department_id, question, choice)
      values (p_id, v_tenant, v_department, q ->> 'id', v_value);
      continue;
    end if;
    v_score := v_value::int;
    if (q ->> 'kind' = 'enps' and v_score not between 0 and 10)
      or (q ->> 'kind' = 'scale' and v_score not between 1 and 5) then
      raise exception 'Puan geçersiz';
    end if;
    insert into private.survey_answers (survey_id, tenant_id, department_id, question, score)
    values (p_id, v_tenant, v_department, q ->> 'id', v_score);
  end loop;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind in ('survey_open', 'survey_reminder') and read_at is null
    and coalesce(data ->> 'survey_id', p_id::text) = p_id::text;
end
$$;

create or replace function private.answer_survey(p_id uuid, p_score int, p_comment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from private.surveys s where s.id = p_id and not private.is_classic(s.questions)) then
    raise exception 'Bu anketi yanıtlayamazsınız' using errcode = '42501';
  end if;
  perform private.answer_survey_form(p_id, jsonb_build_object('q1', p_score, 'q2', p_comment));
end
$$;

-- Aggregates only. Under five answers nothing but the count; departments under five stay hidden, and when what is
-- hidden together is itself under five, the smallest shown department is hidden too (no working out by subtraction).
create or replace function private.survey_summary(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s private.surveys;
  v_n int;
  v_key text;
  v_enps text;
  v_hidden int;
  v_shown uuid[];
  v_result jsonb;
begin
  select * into s from private.surveys where id = p_id;
  -- A rolling new-hire survey says nothing until it is closed: each answer would point at one person.
  if s.repeat = 'hire' and s.status <> 'closed' then
    return '{}'::jsonb;
  end if;
  select count(*) into v_n from private.survey_participants where survey_id = p_id and answered;
  if v_n < 5 or s.status <> 'closed' then
    return jsonb_build_object('responses', v_n);
  end if;
  select x.value ->> 'id' into v_enps from jsonb_array_elements(s.questions) x where x.value ->> 'kind' = 'enps';
  -- Departments are counted on a question everybody has to answer.
  select x.value ->> 'id' into v_key from jsonb_array_elements(s.questions) with ordinality x
  where x.value ->> 'kind' <> 'text' order by (x.value ->> 'kind' <> 'enps'), x.ordinality limit 1;
  select array_agg(g.department_id order by g.n desc, g.department_id) into v_shown from (
    select department_id, count(*) as n from private.survey_answers
    where survey_id = p_id and question = v_key and department_id is not null
    group by department_id having count(*) >= 5) g;
  loop
    select count(*) into v_hidden from private.survey_answers a
    where a.survey_id = p_id and a.question = v_key
      and (a.department_id is null or a.department_id <> all (coalesce(v_shown, '{}')));
    exit when v_hidden = 0 or v_hidden >= 5 or coalesce(cardinality(v_shown), 0) = 0;
    v_shown := v_shown[1:cardinality(v_shown) - 1];
  end loop;
  v_result := jsonb_build_object(
    'responses', v_n,
    'departments', (select jsonb_agg(jsonb_build_object('name', d.name, 'responses', x.n, 'score', x.score,
        'values', (select jsonb_object_agg(v.question, v.value) from (
          select a.question, case when a.question = v_enps
              then round(100.0 * (count(*) filter (where a.score >= 9) - count(*) filter (where a.score <= 6)) / count(*))
              else round(avg(a.score), 1) end as value
          from private.survey_answers a
          where a.survey_id = p_id and a.department_id = x.department_id and a.score is not null
          group by a.question having count(*) >= 5) v)) order by d.name)
      from (select department_id, count(*) as n,
          case when v_enps is not null then
            round(100.0 * (count(*) filter (where score >= 9) - count(*) filter (where score <= 6)) / count(*))::int
          end as score
        from private.survey_answers where survey_id = p_id and question = v_key
          and department_id = any (coalesce(v_shown, '{}'))
        group by department_id) x
      join public.departments d on d.id = x.department_id),
    'comments', (select jsonb_agg(comment order by random()) from private.survey_answers
      where survey_id = p_id and comment is not null),
    'questions', (select jsonb_object_agg(q.value ->> 'id', case
        when (select count(*) from private.survey_answers a where a.survey_id = p_id and a.question = q.value ->> 'id') < 5
          and q.value ->> 'kind' <> 'text' then '{}'::jsonb
        when q.value ->> 'kind' = 'text' then jsonb_build_object('comments',
          (select jsonb_agg(comment order by random()) from private.survey_answers a
            where a.survey_id = p_id and a.question = q.value ->> 'id'))
        else (select jsonb_build_object('n', sum(c.n), 'avg', round(sum(c.score * c.n)::numeric / nullif(sum(c.n), 0), 1),
              'counts', jsonb_object_agg(c.key, c.n))
          from (select coalesce(a.choice, a.score::text) as key, a.score, count(*) as n from private.survey_answers a
            where a.survey_id = p_id and a.question = q.value ->> 'id' group by a.choice, a.score) c)
      end) from jsonb_array_elements(s.questions) q));
  if v_enps is not null then
    v_result := v_result || (select jsonb_build_object(
        'promoters', count(*) filter (where score >= 9),
        'passives', count(*) filter (where score in (7, 8)),
        'detractors', count(*) filter (where score <= 6))
      from private.survey_answers where survey_id = p_id and question = v_enps);
  end if;
  return v_result;
end
$$;

-- More columns, so it is created again.
drop function public.survey_list(uuid);
drop function private.survey_list(uuid);
create function private.survey_list(p_tenant_id uuid)
returns table (id uuid, title text, status text, opened_on date, closed_on date, asked int, summary jsonb,
  questions jsonb, audience text, targets uuid[], repeat text, days smallint, closes_on date, remind boolean,
  reminded_at timestamptz, actions jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'surveys.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.id, s.title, s.status, s.opened_on, s.closed_on,
    case when s.repeat = 'hire' and s.status = 'open' then null
      else (select count(*)::int from private.survey_participants p where p.survey_id = s.id) end,
    private.survey_summary(s.id),
    s.questions, s.audience, s.targets, s.repeat, s.days, s.closes_on, s.remind, s.reminded_at,
    coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'body', a.body, 'owner', a.owner,
        'due_on', a.due_on, 'done', a.done) order by a.created_at, a.id)
      from private.survey_actions a where a.survey_id = s.id), '[]'::jsonb)
  from private.surveys s where s.tenant_id = p_tenant_id order by s.opened_on desc, s.title;
end
$$;

create function private.add_survey_action(p_survey_id uuid, p_body text, p_owner text, p_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into private.survey_actions (survey_id, tenant_id, body, owner, due_on)
  select s.id, s.tenant_id, btrim(p_body), nullif(btrim(p_owner), ''), p_due_on
  from private.surveys s where s.id = p_survey_id and private.has_permission(s.tenant_id, 'surveys.manage')
  returning id into v_id;
  if v_id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return v_id;
end
$$;

-- p_done null deletes the action.
create function private.set_survey_action(p_id uuid, p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.survey_actions a
    where a.id = p_id and private.has_permission(a.tenant_id, 'surveys.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_done is null then
    delete from private.survey_actions where id = p_id;
  else
    update private.survey_actions set done = p_done where id = p_id;
  end if;
end
$$;

-- Daily: opens planned surveys, asks new people, closes the overdue ones and sends the one reminder.
create function private.run_surveys()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_new uuid[];
  v_count int := 0;
begin
  for r in select s.id, s.tenant_id, s.status, s.repeat, s.opened_on, s.closes_on, s.remind, s.reminded_at
    from private.surveys s
    join public.tenants t on t.id = s.tenant_id and t.status in ('trial', 'active')
    where s.status in ('planned', 'open') and private.tenant_has_feature(s.tenant_id, 'survey')
    for update of s skip locked loop
    if r.status = 'planned' and r.opened_on <= current_date then
      begin
        perform private.launch_survey(r.id);
        v_count := v_count + 1;
      exception when raise_exception then
        -- The group shrank below five: it goes back to draft instead of stopping the run.
        update private.surveys set status = 'draft' where id = r.id;
      end;
    elsif r.status = 'open' and r.repeat = 'hire' then
      with added as (
        insert into private.survey_participants (survey_id, tenant_id, employee_id)
        select r.id, r.tenant_id, p.id
        from private.surveys s
        cross join lateral private.survey_people(s.tenant_id, s.audience, s.targets) p
        join public.employees e on e.id = p.id
        where s.id = r.id and e.hire_date <= current_date - 30 and e.hire_date > r.opened_on - 30
        on conflict do nothing
        returning employee_id)
      select array_agg(employee_id) into v_new from added;
      if v_new is not null then
        perform private.survey_notify(r.id, 'survey_open', v_new);
        v_count := v_count + 1;
      end if;
    elsif r.status = 'open' and r.closes_on < current_date then
      update private.surveys set status = 'closed', closed_on = r.closes_on where id = r.id;
      v_count := v_count + 1;
    elsif r.status = 'open' and r.remind and r.reminded_at is null and r.closes_on <= current_date + 2
      and r.opened_on < current_date then
      perform private.send_survey_reminder(r.id);
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end
$$;
revoke all on function private.run_surveys() from public, anon, authenticated;
select cron.schedule('surveys', '0 6 * * *', 'select private.run_surveys()');

create function public.save_survey(p_tenant_id uuid, p_survey jsonb, p_id uuid default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_survey(p_tenant_id, p_id, p_survey) $$;
create function public.delete_survey(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.delete_survey(p_id) $$;
create function public.remind_survey(p_id uuid)
returns int language sql security invoker set search_path = ''
as $$ select private.remind_survey(p_id) $$;
create function public.survey_audience(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.survey_audience(p_tenant_id) $$;
create function public.my_survey_forms(p_tenant_id uuid)
returns table (id uuid, title text, opened_on date, closes_on date, questions jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_survey_forms(p_tenant_id) $$;
create function public.answer_survey_form(p_id uuid, p_answers jsonb)
returns void language sql security invoker set search_path = ''
as $$ select private.answer_survey_form(p_id, p_answers) $$;
create function public.survey_list(p_tenant_id uuid)
returns table (id uuid, title text, status text, opened_on date, closed_on date, asked int, summary jsonb,
  questions jsonb, audience text, targets uuid[], repeat text, days smallint, closes_on date, remind boolean,
  reminded_at timestamptz, actions jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.survey_list(p_tenant_id) $$;
create function public.add_survey_action(p_survey_id uuid, p_body text, p_owner text default null, p_due_on date default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_survey_action(p_survey_id, p_body, p_owner, p_due_on) $$;
create function public.set_survey_action(p_id uuid, p_done boolean default null)
returns void language sql security invoker set search_path = ''
as $$ select private.set_survey_action(p_id, p_done) $$;

do $$
declare f text;
begin
  foreach f in array array[
    'save_survey(uuid, uuid, jsonb)', 'delete_survey(uuid)', 'remind_survey(uuid)', 'survey_audience(uuid)',
    'my_survey_forms(uuid)', 'answer_survey_form(uuid, jsonb)', 'survey_list(uuid)',
    'add_survey_action(uuid, text, text, date)', 'set_survey_action(uuid, boolean)'] loop
    execute format('revoke all on function private.%s from public, anon', f);
    execute format('grant execute on function private.%s to authenticated', f);
    f := replace(f, 'save_survey(uuid, uuid, jsonb)', 'save_survey(uuid, jsonb, uuid)');
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

select pg_temp.patch('private.export_tenant_data(uuid, boolean)',
  $a$'results', private.survey_summary(s.id)::text)$a$,
  $b$'results', private.survey_summary(s.id)::text, 'actions', (select string_agg(a.body, '; ' order by a.created_at)
        from private.survey_actions a where a.survey_id = s.id))$b$);

-- Only surveys that were opened can be linked to an announcement.
select pg_temp.patch('private.announcement_link_options(uuid)',
  $a$select 'survey', id from private.surveys where tenant_id = p_tenant_id$a$,
  $b$select 'survey', id from private.surveys where tenant_id = p_tenant_id and status in ('open', 'closed')$b$);
