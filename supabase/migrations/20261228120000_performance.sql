-- Performance reviews: a period with goals and competencies, self, manager and colleague (360) reviews, a weighted
-- score and calibration. Tables are private; every read and write goes through a function that checks who asks and
-- what stage the period is in. The score starts nothing by itself.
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
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports', 'training', 'survey', 'performance'
    -- sync:features:end
  ]
$$;
update public.plans set features = features || array['performance']
where features @> array['survey'] and not features @> array['performance'];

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
    when p_key like 'performance.%' then 'performance'
  end
$$;

-- sync:permissions:start
insert into public.permissions (key, module) values ('performance.manage', 'performance');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['performance.manage'] where name = 'İK';
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, 'performance.manage' from public.role_permissions p
where p.permission_key = 'employees.discipline.edit'
on conflict do nothing;

create table private.perf_periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  stage text not null default 'goals' check (stage in ('goals', 'review', 'calibration', 'shared')),
  -- Share of the goals in the score; the rest is competencies.
  goal_weight int not null check (goal_weight between 0 and 100),
  created_on date not null default current_date,
  unique (id, tenant_id),
  unique (tenant_id, name)
);
create table private.perf_competencies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  period_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 100),
  weight int not null check (weight between 1 and 100),
  foreign key (period_id, tenant_id) references private.perf_periods (id, tenant_id) on delete cascade
);
create table private.perf_participants (
  period_id uuid not null,
  tenant_id uuid not null,
  employee_id uuid not null,
  -- Fixed when the period opens.
  manager_employee_id uuid,
  computed_score numeric(3, 2),
  calibrated_score numeric(3, 2) check (calibrated_score between 1 and 5),
  calibration_reason text check (length(calibration_reason) <= 500),
  primary key (period_id, employee_id),
  foreign key (period_id, tenant_id) references private.perf_periods (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  foreign key (manager_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (manager_employee_id)
);
create table private.perf_goals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  period_id uuid not null,
  employee_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 200),
  weight int not null check (weight between 1 and 100),
  foreign key (period_id, employee_id) references private.perf_participants (period_id, employee_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index perf_goals_person on private.perf_goals (period_id, employee_id);
create table private.perf_peers (
  tenant_id uuid not null,
  period_id uuid not null,
  employee_id uuid not null,
  peer_employee_id uuid not null,
  primary key (period_id, employee_id, peer_employee_id),
  foreign key (period_id, employee_id) references private.perf_participants (period_id, employee_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  foreign key (peer_employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create table private.perf_reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  period_id uuid not null,
  employee_id uuid not null,
  author_employee_id uuid,
  kind text not null check (kind in ('self', 'manager', 'peer')),
  -- {goal or competency id: 1..5}
  scores jsonb not null,
  comment text check (length(comment) <= 2000),
  unique (period_id, employee_id, author_employee_id, kind),
  foreign key (period_id, employee_id) references private.perf_participants (period_id, employee_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  foreign key (author_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (author_employee_id)
);
alter table private.perf_periods enable row level security;
alter table private.perf_competencies enable row level security;
alter table private.perf_participants enable row level security;
alter table private.perf_goals enable row level security;
alter table private.perf_peers enable row level security;
alter table private.perf_reviews enable row level security;
revoke all on private.perf_periods, private.perf_competencies, private.perf_participants, private.perf_goals,
  private.perf_peers, private.perf_reviews from anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage'));
select pg_temp.patch('private.push_topic(text)', $a$'survey_open', $a$, $b$'survey_open', 'performance_stage', $b$);

-- The caller's card in the firm, while the module is open.
create function private.perf_me(p_tenant_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    and private.tenant_has_feature(p_tenant_id, 'performance')
$$;
revoke all on function private.perf_me(uuid) from public, anon, authenticated;

create function private.perf_create(p_tenant_id uuid, p_name text, p_goal_weight int, p_competencies jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_permission(p_tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_goal_weight < 100 and (select coalesce(sum((c ->> 'weight')::int), 0)
      from jsonb_array_elements(p_competencies) c) <> 100 then
    raise exception 'Yetkinlik ağırlıklarının toplamı 100 olmalı' using errcode = '22023';
  end if;
  insert into private.perf_periods (tenant_id, name, goal_weight) values (p_tenant_id, btrim(p_name), p_goal_weight)
  returning id into v_id;
  insert into private.perf_competencies (tenant_id, period_id, name, weight)
  select p_tenant_id, v_id, btrim(c ->> 'name'), (c ->> 'weight')::int
  from jsonb_array_elements(p_competencies) c where p_goal_weight < 100;
  insert into private.perf_participants (period_id, tenant_id, employee_id, manager_employee_id)
  select v_id, p_tenant_id, e.id, private.flow_upper(e.id) from public.employees e
  where e.tenant_id = p_tenant_id and e.status <> 'left' and e.position_id is not null;
  return v_id;
end
$$;

-- One step forward, never back.
create function private.perf_advance(p_period_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  v_next text;
begin
  select * into p from private.perf_periods where id = p_period_id for update;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_next := case p.stage when 'goals' then 'review' when 'review' then 'calibration' when 'calibration' then 'shared' end;
  if v_next is null then
    raise exception 'Dönem tamamlandı' using errcode = '22023';
  end if;
  update private.perf_periods set stage = v_next where id = p.id;
  if v_next = 'calibration' then
    -- From the manager's review alone; a person without one has no score.
    update private.perf_participants x set computed_score = round((
        coalesce((select sum((r.scores ->> g.id::text)::numeric * g.weight) / nullif(sum(g.weight), 0)
          from private.perf_goals g where g.period_id = p.id and g.employee_id = x.employee_id), 0) * p.goal_weight
        + coalesce((select sum((r.scores ->> c.id::text)::numeric * c.weight) / 100
          from private.perf_competencies c where c.period_id = p.id), 0) * (100 - p.goal_weight)) / 100, 2)
    from private.perf_reviews r
    where x.period_id = p.id and r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'manager';
  end if;
  if v_next in ('review', 'shared') then
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select x.tenant_id, x.employee_id, 'performance_stage', jsonb_build_object('title', p.name, 'stage', v_next)
    from private.perf_participants x join public.employees e on e.id = x.employee_id and e.user_id is not null
    where x.period_id = p.id and e.status <> 'left';
  end if;
  return v_next;
end
$$;

create function private.perf_save_goals(p_period_id uuid, p_employee_id uuid, p_goals jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
  v_me uuid;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id for update;
  v_me := private.perf_me(p.tenant_id);
  if x.employee_id is null or not (coalesce(v_me = x.employee_id or v_me = x.manager_employee_id, false)
      or private.has_permission(p.tenant_id, 'performance.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage <> 'goals' then
    raise exception 'Hedefler artık değiştirilemez' using errcode = '22023';
  end if;
  if jsonb_array_length(p_goals) > 0
    and (select sum((g ->> 'weight')::int) from jsonb_array_elements(p_goals) g) <> 100 then
    raise exception 'Hedef ağırlıklarının toplamı 100 olmalı' using errcode = '22023';
  end if;
  delete from private.perf_goals where period_id = p.id and employee_id = x.employee_id;
  insert into private.perf_goals (tenant_id, period_id, employee_id, title, weight)
  select p.tenant_id, p.id, x.employee_id, btrim(g ->> 'title'), (g ->> 'weight')::int
  from jsonb_array_elements(p_goals) g;
end
$$;

create function private.perf_set_peers(p_period_id uuid, p_employee_id uuid, p_peers uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id for update;
  if x.employee_id is null or not (coalesce(private.perf_me(p.tenant_id) = x.manager_employee_id, false)
      or private.has_permission(p.tenant_id, 'performance.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage not in ('goals', 'review') then
    raise exception 'Değerlendirme dönemi kapandı' using errcode = '22023';
  end if;
  delete from private.perf_peers where period_id = p.id and employee_id = x.employee_id;
  insert into private.perf_peers (tenant_id, period_id, employee_id, peer_employee_id)
  select p.tenant_id, p.id, x.employee_id, e.id from public.employees e
  where e.id = any (p_peers) and e.tenant_id = p.tenant_id and e.status <> 'left' and e.id <> x.employee_id
    and e.id is distinct from x.manager_employee_id;
end
$$;

create function private.perf_submit(p_period_id uuid, p_employee_id uuid, p_kind text, p_scores jsonb, p_comment text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
  v_me uuid;
  v_ok boolean;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id;
  v_me := private.perf_me(p.tenant_id);
  v_ok := case p_kind
    when 'self' then v_me = x.employee_id
    when 'manager' then v_me = x.manager_employee_id
    when 'peer' then exists (select 1 from private.perf_peers q where q.period_id = p.id
      and q.employee_id = x.employee_id and q.peer_employee_id = v_me)
  end;
  if v_ok is not true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage <> 'review' then
    raise exception 'Şu an değerlendirme alınmıyor' using errcode = '22023';
  end if;
  -- Every competency and every goal of the person, each 1 to 5, and nothing else.
  if (select count(*) from jsonb_each_text(p_scores) s where s.value !~ '^[1-5]$') > 0
    or (select count(*) from jsonb_object_keys(p_scores)) <> (
      select count(*) from (
        select id from private.perf_competencies where period_id = p.id
        union all select id from private.perf_goals where period_id = p.id and employee_id = x.employee_id) k)
    or exists (select 1 from (
        select id from private.perf_competencies where period_id = p.id
        union all select id from private.perf_goals where period_id = p.id and employee_id = x.employee_id) k
      where not p_scores ? k.id::text) then
    raise exception 'Her hedef ve yetkinlik için 1-5 arası puan verin' using errcode = '22023';
  end if;
  insert into private.perf_reviews (tenant_id, period_id, employee_id, author_employee_id, kind, scores, comment)
  values (p.tenant_id, p.id, x.employee_id, v_me, p_kind, p_scores, nullif(btrim(p_comment), ''))
  on conflict (period_id, employee_id, author_employee_id, kind)
    do update set scores = excluded.scores, comment = excluded.comment;
end
$$;

create function private.perf_calibrate(p_period_id uuid, p_employee_id uuid, p_score numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage <> 'calibration' then
    raise exception 'Dönem kalibrasyon aşamasında değil' using errcode = '22023';
  end if;
  if p_score is not null and coalesce(btrim(p_reason), '') = '' then
    raise exception 'Gerekçe yazın' using errcode = '22023';
  end if;
  update private.perf_participants set calibrated_score = p_score,
    calibration_reason = case when p_score is not null then btrim(p_reason) end
  where period_id = p.id and employee_id = p_employee_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

create function private.perf_periods(p_tenant_id uuid)
returns table (id uuid, name text, stage text, goal_weight int)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.stage, p.goal_weight from private.perf_periods p
  where p.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'performance')
    and (private.has_permission(p_tenant_id, 'performance.manage')
      or exists (select 1 from private.perf_participants x where x.period_id = p.id
        and private.perf_me(p_tenant_id) in (x.employee_id, x.manager_employee_id))
      or exists (select 1 from private.perf_peers q where q.period_id = p.id
        and q.peer_employee_id = private.perf_me(p_tenant_id)))
  order by p.created_on desc, p.name
$$;

-- Whom the caller may open in a period, and in which role. Scores show only where perf_view would show them.
create function private.perf_people(p_period_id uuid)
returns table (employee_id uuid, full_name text, role text, done boolean, score numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  v_me uuid;
  v_hr boolean;
begin
  select * into p from private.perf_periods q where q.id = p_period_id;
  v_me := private.perf_me(p.tenant_id);
  v_hr := coalesce(private.has_permission(p.tenant_id, 'performance.manage'), false);
  return query
  with mine as (
    select x.employee_id, case when x.employee_id = v_me then 'self' when x.manager_employee_id = v_me then 'manager'
        else 'hr' end as role,
      coalesce(x.calibrated_score, x.computed_score) as score
    from private.perf_participants x
    where x.period_id = p.id and (x.employee_id = v_me or x.manager_employee_id = v_me or v_hr)
    union all
    select q.employee_id, 'peer', null from private.perf_peers q
    where q.period_id = p.id and q.peer_employee_id = v_me
  )
  select m.employee_id, e.first_name || ' ' || e.last_name, m.role,
    exists (select 1 from private.perf_reviews r where r.period_id = p.id and r.employee_id = m.employee_id
      and r.kind = case m.role when 'hr' then 'manager' else m.role end
      and (m.role = 'hr' or r.author_employee_id = v_me)),
    case when m.role = 'hr' or (m.role = 'manager' and p.stage in ('calibration', 'shared'))
      or (m.role = 'self' and p.stage = 'shared') then m.score end
  from mine m join public.employees e on e.id = m.employee_id
  order by m.role = 'self' desc, e.first_name, e.last_name;
end
$$;

-- What one person may see of another's page. A colleague sees only the questions and their own answer; the person
-- sees the manager's review, the colleagues' average and the score only once shared; colleagues' answers are an
-- average of three or more, never one by one.
create function private.perf_view(p_period_id uuid, p_employee_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
  v_me uuid;
  v_hr boolean;
  v_self boolean;
  v_boss boolean;
  v_peer boolean;
  v_open boolean;
begin
  select * into p from private.perf_periods where id = p_period_id;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id;
  v_me := private.perf_me(p.tenant_id);
  v_hr := coalesce(private.has_permission(p.tenant_id, 'performance.manage'), false);
  v_self := coalesce(v_me = x.employee_id, false);
  v_boss := coalesce(v_me = x.manager_employee_id, false);
  v_peer := exists (select 1 from private.perf_peers q where q.period_id = p.id and q.employee_id = x.employee_id
    and q.peer_employee_id = v_me);
  if x.employee_id is null or not (v_self or v_boss or v_peer or v_hr) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- HR who is the person reviewed is just the person.
  if v_self then v_hr := false; end if;
  v_open := v_hr or (v_boss and p.stage <> 'goals') or (v_self and p.stage = 'shared');
  return jsonb_build_object(
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'weight', g.weight)
      order by g.weight desc, g.title) from private.perf_goals g
      where g.period_id = p.id and g.employee_id = x.employee_id), '[]'),
    'competencies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weight', c.weight)
      order by c.weight desc, c.name) from private.perf_competencies c where c.period_id = p.id), '[]'),
    'mine', (select jsonb_build_object('scores', r.scores, 'comment', r.comment) from private.perf_reviews r
      where r.period_id = p.id and r.employee_id = x.employee_id and r.author_employee_id = v_me),
    'self', case when v_self or v_boss or v_hr then
      (select jsonb_build_object('scores', r.scores, 'comment', r.comment) from private.perf_reviews r
        where r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'self') end,
    'manager', case when v_boss or v_hr or (v_self and p.stage = 'shared') then
      (select jsonb_build_object('scores', r.scores, 'comment', r.comment) from private.perf_reviews r
        where r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'manager') end,
    'peers', case when v_open and p.stage <> 'review' or v_hr then (
      select case when count(distinct r.id) >= 3 or v_hr then jsonb_build_object(
          'count', count(distinct r.id),
          'scores', (select jsonb_object_agg(k, a) from (
            select s.key as k, round(avg(s.value::numeric), 2) as a from private.perf_reviews q, jsonb_each_text(q.scores) s
            where q.period_id = p.id and q.employee_id = x.employee_id and q.kind = 'peer' group by s.key) z),
          -- Wording gives the writer away, so only HR reads colleagues' comments.
          'comments', case when v_hr then (select jsonb_agg(q.comment order by random()) from private.perf_reviews q
            where q.period_id = p.id and q.employee_id = x.employee_id and q.kind = 'peer' and q.comment is not null) end,
          'names', case when v_hr then (select jsonb_agg(e.first_name || ' ' || e.last_name order by e.first_name)
            from private.perf_reviews q join public.employees e on e.id = q.author_employee_id
            where q.period_id = p.id and q.employee_id = x.employee_id and q.kind = 'peer') end) end
      from private.perf_reviews r where r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'peer') end,
    'peer_ids', case when v_boss or v_hr then (select coalesce(jsonb_agg(q.peer_employee_id), '[]')
      from private.perf_peers q where q.period_id = p.id and q.employee_id = x.employee_id) end,
    'score', case when v_hr or (v_boss and p.stage in ('calibration', 'shared')) or (v_self and p.stage = 'shared')
      then coalesce(x.calibrated_score, x.computed_score) end,
    'calibration_reason', case when v_hr then x.calibration_reason end);
end
$$;

create function public.perf_create(p_tenant_id uuid, p_name text, p_goal_weight int, p_competencies jsonb)
returns uuid language sql security invoker set search_path = ''
as $$ select private.perf_create(p_tenant_id, p_name, p_goal_weight, p_competencies) $$;
revoke all on function private.perf_create(uuid, text, int, jsonb), public.perf_create(uuid, text, int, jsonb) from public, anon;
grant execute on function private.perf_create(uuid, text, int, jsonb), public.perf_create(uuid, text, int, jsonb) to authenticated;

create function public.perf_advance(p_period_id uuid)
returns text language sql security invoker set search_path = ''
as $$ select private.perf_advance(p_period_id) $$;
revoke all on function private.perf_advance(uuid), public.perf_advance(uuid) from public, anon;
grant execute on function private.perf_advance(uuid), public.perf_advance(uuid) to authenticated;

create function public.perf_save_goals(p_period_id uuid, p_employee_id uuid, p_goals jsonb)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_save_goals(p_period_id, p_employee_id, p_goals) $$;
revoke all on function private.perf_save_goals(uuid, uuid, jsonb), public.perf_save_goals(uuid, uuid, jsonb) from public, anon;
grant execute on function private.perf_save_goals(uuid, uuid, jsonb), public.perf_save_goals(uuid, uuid, jsonb) to authenticated;

create function public.perf_set_peers(p_period_id uuid, p_employee_id uuid, p_peers uuid[])
returns void language sql security invoker set search_path = ''
as $$ select private.perf_set_peers(p_period_id, p_employee_id, p_peers) $$;
revoke all on function private.perf_set_peers(uuid, uuid, uuid[]), public.perf_set_peers(uuid, uuid, uuid[]) from public, anon;
grant execute on function private.perf_set_peers(uuid, uuid, uuid[]), public.perf_set_peers(uuid, uuid, uuid[]) to authenticated;

create function public.perf_submit(p_period_id uuid, p_employee_id uuid, p_kind text, p_scores jsonb, p_comment text)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_submit(p_period_id, p_employee_id, p_kind, p_scores, p_comment) $$;
revoke all on function private.perf_submit(uuid, uuid, text, jsonb, text), public.perf_submit(uuid, uuid, text, jsonb, text) from public, anon;
grant execute on function private.perf_submit(uuid, uuid, text, jsonb, text), public.perf_submit(uuid, uuid, text, jsonb, text) to authenticated;

create function public.perf_calibrate(p_period_id uuid, p_employee_id uuid, p_score numeric, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_calibrate(p_period_id, p_employee_id, p_score, p_reason) $$;
revoke all on function private.perf_calibrate(uuid, uuid, numeric, text), public.perf_calibrate(uuid, uuid, numeric, text) from public, anon;
grant execute on function private.perf_calibrate(uuid, uuid, numeric, text), public.perf_calibrate(uuid, uuid, numeric, text) to authenticated;

create function public.perf_periods(p_tenant_id uuid)
returns table (id uuid, name text, stage text, goal_weight int) language sql security invoker set search_path = ''
as $$ select * from private.perf_periods(p_tenant_id) $$;
revoke all on function private.perf_periods(uuid), public.perf_periods(uuid) from public, anon;
grant execute on function private.perf_periods(uuid), public.perf_periods(uuid) to authenticated;

create function public.perf_people(p_period_id uuid)
returns table (employee_id uuid, full_name text, role text, done boolean, score numeric) language sql security invoker set search_path = ''
as $$ select * from private.perf_people(p_period_id) $$;
revoke all on function private.perf_people(uuid), public.perf_people(uuid) from public, anon;
grant execute on function private.perf_people(uuid), public.perf_people(uuid) to authenticated;

create function public.perf_view(p_period_id uuid, p_employee_id uuid)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.perf_view(p_period_id, p_employee_id) $$;
revoke all on function private.perf_view(uuid, uuid), public.perf_view(uuid, uuid) from public, anon;
grant execute on function private.perf_view(uuid, uuid), public.perf_view(uuid, uuid) to authenticated;

select pg_temp.patch('private.export_tenant_data(uuid, boolean)', $a$    'positions', (select$a$,
  $b$    'performance', (select jsonb_agg(jsonb_build_object('period', p.name, 'employee_no', e.employee_no,
        'score', coalesce(x.calibrated_score, x.computed_score), 'reason', x.calibration_reason,
        'goals', (select jsonb_agg(g.title || ' (%' || g.weight || ')') from private.perf_goals g
          where g.period_id = p.id and g.employee_id = e.id)::text,
        'reviews', (select jsonb_agg(jsonb_build_object('kind', r.kind, 'comment', r.comment))
          from private.perf_reviews r where r.period_id = p.id and r.employee_id = e.id)::text)
        order by p.name, e.employee_no)
      from private.perf_participants x join private.perf_periods p on p.id = x.period_id
      join public.employees e on e.id = x.employee_id where x.tenant_id = p_tenant_id),
    'positions', (select$b$);
