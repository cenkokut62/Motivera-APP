-- Employee recommendation survey (eNPS). Anonymity is held by the database: an answer carries no person and no time,
-- only the fact that a person answered is kept beside it, and results open after closing with five answers or more.
-- (Both rows are written in one transaction, so this is not anonymity against whoever runs the database.)
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create or replace function private.all_features()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    -- sync:features:start
    'hr_documents', 'hr_checklists', 'hr_payroll', 'hr_fields', 'hr_discipline', 'hr_special',
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports', 'training', 'survey'
    -- sync:features:end
  ]
$$;
update public.plans set features = features || array['survey']
where features @> array['training'] and not features @> array['survey'];

create or replace function private.permission_feature(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key like 'employees.documents.%' then 'hr_documents'
    when p_key like 'employees.payroll.%' then 'hr_payroll'
    when p_key like 'employees.special.%' then 'hr_special'
    when p_key like 'employees.discipline.%' then 'hr_discipline'
    when p_key like 'employees.leave.%' or p_key = 'calendars.manage' then 'leave'
    when p_key = 'employees.fields.manage' then 'hr_fields'
    when p_key = 'checklists.manage' then 'hr_checklists'
    when p_key like 'flows.%' or p_key like 'policies.%' then 'flows'
    when p_key = 'announcements.manage' then 'announcements'
    when p_key = 'documents.manage' then 'documents'
    when p_key = 'assets.manage' then 'assets'
    when p_key like 'advances.%' then 'advance'
    when p_key like 'employees.training.%' then 'training'
    when p_key like 'surveys.%' then 'survey'
  end
$$;

-- sync:permissions:start
insert into public.permissions (key, module) values ('surveys.manage', 'surveys');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['surveys.manage'] where name = 'İK';
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, 'surveys.manage' from public.role_permissions p
where p.permission_key = 'announcements.manage'
on conflict do nothing;

create table private.surveys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 150),
  status text not null default 'open' check (status in ('open', 'closed')),
  opened_on date not null default current_date,
  closed_on date,
  unique (id, tenant_id)
);
create index surveys_tenant on private.surveys (tenant_id, opened_on desc);
-- Who was asked and whether they answered: no time of answering.
create table private.survey_participants (
  survey_id uuid not null,
  tenant_id uuid not null,
  employee_id uuid not null,
  answered boolean not null default false,
  primary key (survey_id, employee_id),
  foreign key (survey_id, tenant_id) references private.surveys (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index survey_participants_employee on private.survey_participants (employee_id, tenant_id);
-- No person, no time, a random id. No audit trigger on either table: it would record who and when.
create table private.survey_answers (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null,
  tenant_id uuid not null,
  department_id uuid references public.departments (id) on delete set null,
  score smallint not null check (score between 0 and 10),
  comment text check (length(comment) <= 1000),
  foreign key (survey_id, tenant_id) references private.surveys (id, tenant_id) on delete cascade
);
create index survey_answers_survey on private.survey_answers (survey_id, tenant_id);
create index survey_answers_department on private.survey_answers (department_id);
alter table private.surveys enable row level security;
alter table private.survey_participants enable row level security;
alter table private.survey_answers enable row level security;
revoke all on private.surveys, private.survey_participants, private.survey_answers from anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open'));
select pg_temp.patch('private.push_topic(text)', $a$'checklist_task', $a$, $b$'checklist_task', 'survey_open', $b$);

create function private.open_survey(p_tenant_id uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_permission(p_tenant_id, 'surveys.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.surveys (tenant_id, title) values (p_tenant_id, btrim(p_title)) returning id into v_id;
  insert into private.survey_participants (survey_id, tenant_id, employee_id)
  select v_id, p_tenant_id, e.id from public.employees e
  where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select p.tenant_id, p.employee_id, 'survey_open', jsonb_build_object('title', btrim(p_title))
  from private.survey_participants p where p.survey_id = v_id;
  return v_id;
end
$$;

create function private.close_survey(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.surveys s set status = 'closed', closed_on = current_date
  where s.id = p_id and s.status = 'open' and private.has_permission(s.tenant_id, 'surveys.manage');
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

create function private.answer_survey(p_id uuid, p_score int, p_comment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_emp uuid;
begin
  -- The row is locked, so two calls at once cannot both answer.
  update private.survey_participants p set answered = true
  from private.surveys s, public.employees e
  where p.survey_id = p_id and s.id = p.survey_id and s.status = 'open' and e.id = p.employee_id
    and e.user_id = (select auth.uid()) and e.status <> 'left' and not p.answered
    and private.tenant_has_feature(p.tenant_id, 'survey')
  returning p.tenant_id, p.employee_id into v_tenant, v_emp;
  if v_emp is null then
    raise exception 'Bu anketi yanıtlayamazsınız' using errcode = '42501';
  end if;
  insert into private.survey_answers (survey_id, tenant_id, department_id, score, comment)
  select p_id, v_tenant, pos.department_id, p_score, nullif(btrim(p_comment), '')
  from public.employees e left join public.positions pos on pos.id = e.position_id
  where e.id = v_emp;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind = 'survey_open' and read_at is null;
end
$$;

-- Aggregates only. Under five answers nothing but the count; departments under five stay hidden, and when what is
-- hidden together is itself under five, the smallest shown department is hidden too (no working out by subtraction).
create function private.survey_summary(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_n int;
  v_hidden int;
  v_shown uuid[];
begin
  select count(*) into v_n from private.survey_answers where survey_id = p_id;
  if v_n < 5 or exists (select 1 from private.surveys where id = p_id and status = 'open') then
    return jsonb_build_object('responses', v_n);
  end if;
  select array_agg(g.department_id order by g.n desc, g.department_id) into v_shown from (
    select department_id, count(*) as n from private.survey_answers
    where survey_id = p_id and department_id is not null group by department_id having count(*) >= 5) g;
  loop
    select count(*) into v_hidden from private.survey_answers a
    where a.survey_id = p_id and (a.department_id is null or a.department_id <> all (coalesce(v_shown, '{}')));
    exit when v_hidden = 0 or v_hidden >= 5 or coalesce(cardinality(v_shown), 0) = 0;
    v_shown := v_shown[1:cardinality(v_shown) - 1];
  end loop;
  return jsonb_build_object(
    'responses', v_n,
    'promoters', (select count(*) from private.survey_answers where survey_id = p_id and score >= 9),
    'passives', (select count(*) from private.survey_answers where survey_id = p_id and score in (7, 8)),
    'detractors', (select count(*) from private.survey_answers where survey_id = p_id and score <= 6),
    'departments', (select jsonb_agg(jsonb_build_object('name', d.name, 'responses', x.n, 'score', x.score)
        order by d.name)
      from (select department_id, count(*) as n,
          round(100.0 * (count(*) filter (where score >= 9) - count(*) filter (where score <= 6)) / count(*))::int as score
        from private.survey_answers where survey_id = p_id and department_id = any (coalesce(v_shown, '{}'))
        group by department_id) x
      join public.departments d on d.id = x.department_id),
    'comments', (select jsonb_agg(comment order by random()) from private.survey_answers
      where survey_id = p_id and comment is not null));
end
$$;
revoke all on function private.survey_summary(uuid) from public, anon, authenticated;

create function private.survey_list(p_tenant_id uuid)
returns table (id uuid, title text, status text, opened_on date, closed_on date, asked int, summary jsonb)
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
    (select count(*)::int from private.survey_participants p where p.survey_id = s.id),
    private.survey_summary(s.id)
  from private.surveys s where s.tenant_id = p_tenant_id order by s.opened_on desc, s.title;
end
$$;

create function private.my_surveys(p_tenant_id uuid)
returns table (id uuid, title text, opened_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.title, s.opened_on from private.survey_participants p
  join private.surveys s on s.id = p.survey_id and s.status = 'open'
  join public.employees e on e.id = p.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where p.tenant_id = p_tenant_id and not p.answered and private.tenant_has_feature(p_tenant_id, 'survey')
  order by s.opened_on
$$;

create function public.open_survey(p_tenant_id uuid, p_title text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.open_survey(p_tenant_id, p_title) $$;
revoke all on function private.open_survey(uuid, text), public.open_survey(uuid, text) from public, anon;
grant execute on function private.open_survey(uuid, text), public.open_survey(uuid, text) to authenticated;

create function public.close_survey(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.close_survey(p_id) $$;
revoke all on function private.close_survey(uuid), public.close_survey(uuid) from public, anon;
grant execute on function private.close_survey(uuid), public.close_survey(uuid) to authenticated;

create function public.answer_survey(p_id uuid, p_score int, p_comment text)
returns void language sql security invoker set search_path = ''
as $$ select private.answer_survey(p_id, p_score, p_comment) $$;
revoke all on function private.answer_survey(uuid, int, text), public.answer_survey(uuid, int, text) from public, anon;
grant execute on function private.answer_survey(uuid, int, text), public.answer_survey(uuid, int, text) to authenticated;

create function public.survey_list(p_tenant_id uuid)
returns table (id uuid, title text, status text, opened_on date, closed_on date, asked int, summary jsonb) language sql security invoker set search_path = ''
as $$ select * from private.survey_list(p_tenant_id) $$;
revoke all on function private.survey_list(uuid), public.survey_list(uuid) from public, anon;
grant execute on function private.survey_list(uuid), public.survey_list(uuid) to authenticated;

create function public.my_surveys(p_tenant_id uuid)
returns table (id uuid, title text, opened_on date) language sql security invoker set search_path = ''
as $$ select * from private.my_surveys(p_tenant_id) $$;
revoke all on function private.my_surveys(uuid), public.my_surveys(uuid) from public, anon;
grant execute on function private.my_surveys(uuid), public.my_surveys(uuid) to authenticated;

select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    'positions', (select$a$,
  $b$    'surveys', (select jsonb_agg(jsonb_build_object('title', s.title, 'opened_on', s.opened_on,
        'closed_on', s.closed_on, 'results', private.survey_summary(s.id)::text) order by s.opened_on)
      from private.surveys s where s.tenant_id = p_tenant_id),
    'positions', (select$b$);
