-- Performance rules: missing data gives no score instead of zero, one step back before sharing, evaluator
-- handover, goal exemption, scope at period creation, reminders, read receipt, development plan and an audit trail.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table private.perf_periods
  add column goals_due date,
  add column review_due date,
  add column calibration_due date,
  add column use_peers boolean not null default true,
  add column use_calibration boolean not null default true;
alter table private.perf_participants
  add column exempt_goals boolean not null default false,
  -- The computed score a calibration was made against; a later difference is flagged.
  add column calibrated_against numeric(3, 2),
  add column acknowledged_on date,
  add column plan text[] check (cardinality(plan) <= 3);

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
  'policy_reminder', 'policy_review', 'request_message', 'survey_reminder', 'chat_reminder', 'chat_task',
  'defence_requested', 'performance_reminder'));
select pg_temp.patch('private.push_topic(text)', $a$'performance_stage', $a$, $b$'performance_stage', 'performance_reminder', $b$);

-- Who changed which field, never the values. Colleague answers are logged against the period only, so the trail
-- does not say who wrote about whom.
create function private.perf_log(p_tenant_id uuid, p_table text, p_record uuid, p_action text, p_changed text[], p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), p_action, p_table, p_record::text,
    jsonb_strip_nulls(jsonb_build_object('changed', to_jsonb(p_changed), 'field', p_note)))
$$;
revoke all on function private.perf_log(uuid, text, uuid, text, text[], text) from public, anon, authenticated;

-- Whether a review answers every current goal and competency.
create function private.perf_complete(p_period_id uuid, p_employee_id uuid, p_scores jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_scores is not null and not exists (select 1 from (
      select id from private.perf_competencies where period_id = p_period_id
      union all select id from private.perf_goals where period_id = p_period_id and employee_id = p_employee_id) k
    where not p_scores ? k.id::text)
$$;
revoke all on function private.perf_complete(uuid, uuid, jsonb) from public, anon, authenticated;

-- One review as a score out of 5. Nothing, never zero, when it is incomplete or goals are missing without exemption.
create function private.perf_weighted(p_period_id uuid, p_employee_id uuid, p_scores jsonb)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case when not private.perf_complete(p_period_id, p_employee_id, p_scores) then null else (
    select round(case
        when g.total is null and p.goal_weight > 0 and not (x.exempt_goals and p.goal_weight < 100) then null
        when g.total is null then c.score
        else (g.score / g.total * p.goal_weight + coalesce(c.score, 0) * (100 - p.goal_weight)) / 100 end, 2)
    from private.perf_periods p
    join private.perf_participants x on x.period_id = p.id and x.employee_id = p_employee_id
    cross join lateral (select sum((p_scores ->> g.id::text)::numeric * g.weight) as score, sum(g.weight) as total
      from private.perf_goals g where g.period_id = p.id and g.employee_id = p_employee_id) g
    cross join lateral (select sum((p_scores ->> c.id::text)::numeric * c.weight) / 100 as score
      from private.perf_competencies c where c.period_id = p.id) c
    where p.id = p_period_id) end
$$;
revoke all on function private.perf_weighted(uuid, uuid, jsonb) from public, anon, authenticated;

-- The scores one evaluator, or the person, gave; the manager review counts only from the current evaluator.
create function private.perf_scores(p_period_id uuid, p_employee_id uuid, p_kind text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select r.scores from private.perf_reviews r
  join private.perf_participants x on x.period_id = r.period_id and x.employee_id = r.employee_id
  where r.period_id = p_period_id and r.employee_id = p_employee_id and r.kind = p_kind
    and (p_kind <> 'manager' or r.author_employee_id = x.manager_employee_id)
  limit 1
$$;
revoke all on function private.perf_scores(uuid, uuid, text) from public, anon, authenticated;

-- The published or calibrated score; a calibration counts only while there is a computed score under it.
create function private.perf_final(p_computed numeric, p_calibrated numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$ select case when p_computed is not null then coalesce(p_calibrated, p_computed) end $$;
revoke all on function private.perf_final(numeric, numeric) from public, anon, authenticated;

-- Who a new period would take.
create function private.perf_in_scope(p_tenant_id uuid, p_min_days int, p_excluded uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.employees e
  where e.tenant_id = p_tenant_id and e.status <> 'left' and e.position_id is not null
    and (e.hire_date is null or e.hire_date <= current_date - greatest(coalesce(p_min_days, 0), 0))
    and not e.id = any (coalesce(p_excluded, '{}'))
$$;
revoke all on function private.perf_in_scope(uuid, int, uuid[]) from public, anon, authenticated;

create function private.perf_scope(p_tenant_id uuid, p_min_days int, p_excluded uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'included', (select count(*) from private.perf_in_scope(p_tenant_id, p_min_days, p_excluded)),
    'out', (select count(*) from private.perf_in_scope(p_tenant_id, 0, '{}'))
      - (select count(*) from private.perf_in_scope(p_tenant_id, p_min_days, p_excluded)));
end
$$;

drop function public.perf_create(uuid, text, int, jsonb);
drop function private.perf_create(uuid, text, int, jsonb);
create function private.perf_create(p_tenant_id uuid, p_name text, p_goal_weight int, p_competencies jsonb, p_options jsonb)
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
  insert into private.perf_periods (tenant_id, name, goal_weight, goals_due, review_due, calibration_due, use_peers, use_calibration)
  values (p_tenant_id, btrim(p_name), p_goal_weight, (p_options ->> 'goals_due')::date, (p_options ->> 'review_due')::date,
    (p_options ->> 'calibration_due')::date, coalesce((p_options ->> 'use_peers')::boolean, true),
    coalesce((p_options ->> 'use_calibration')::boolean, true))
  returning id into v_id;
  insert into private.perf_competencies (tenant_id, period_id, name, weight)
  select p_tenant_id, v_id, btrim(c ->> 'name'), (c ->> 'weight')::int
  from jsonb_array_elements(p_competencies) c where p_goal_weight < 100;
  insert into private.perf_participants (period_id, tenant_id, employee_id, manager_employee_id)
  select v_id, p_tenant_id, s, private.flow_upper(s)
  from private.perf_in_scope(p_tenant_id, (p_options ->> 'min_days')::int,
    array(select jsonb_array_elements_text(coalesce(p_options -> 'excluded', '[]'))::uuid)) s;
  perform private.perf_log(p_tenant_id, 'perf_periods', v_id, 'insert', array['stage']);
  return v_id;
end
$$;

drop function public.perf_advance(uuid);
drop function private.perf_advance(uuid);
create function private.perf_advance(p_period_id uuid, p_accept_missing boolean)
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
  v_next := case p.stage when 'goals' then 'review'
    when 'review' then case when p.use_calibration then 'calibration' else 'shared' end
    when 'calibration' then 'shared' end;
  if v_next is null then
    raise exception 'Dönem tamamlandı' using errcode = '22023';
  end if;
  if p.stage = 'goals' and p.goal_weight > 0 and not coalesce(p_accept_missing, false) and exists (
      select 1 from private.perf_participants x join public.employees e on e.id = x.employee_id and e.status <> 'left'
      where x.period_id = p.id and not x.exempt_goals and not exists (
        select 1 from private.perf_goals g where g.period_id = p.id and g.employee_id = x.employee_id)) then
    raise exception 'Hedefi olmayan kişiler var' using errcode = '22023';
  end if;
  update private.perf_periods set stage = v_next where id = p.id;
  if p.stage = 'review' then
    update private.perf_participants x set computed_score =
      private.perf_weighted(p.id, x.employee_id, private.perf_scores(p.id, x.employee_id, 'manager'))
    where x.period_id = p.id;
  end if;
  if v_next in ('review', 'shared') then
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select x.tenant_id, x.employee_id, 'performance_stage', jsonb_build_object('title', p.name, 'stage', v_next)
    from private.perf_participants x join public.employees e on e.id = x.employee_id and e.user_id is not null
    where x.period_id = p.id and e.status <> 'left';
  end if;
  perform private.perf_log(p.tenant_id, 'perf_periods', p.id, 'update', array['stage']);
  return v_next;
end
$$;

-- One step back, until the results are shared. Reviews and calibrations stay.
create function private.perf_back(p_period_id uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  v_back text;
begin
  select * into p from private.perf_periods where id = p_period_id for update;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_back := case p.stage when 'review' then 'goals' when 'calibration' then 'review' end;
  if v_back is null then
    raise exception 'Bu aşama geri alınamaz' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Gerekçe yazın' using errcode = '22023';
  end if;
  update private.perf_periods set stage = v_back where id = p.id;
  update private.perf_participants set computed_score = null where period_id = p.id;
  perform private.perf_log(p.tenant_id, 'perf_periods', p.id, 'update', array['stage'], left(btrim(p_reason), 300));
  return v_back;
end
$$;

-- Goals are updated in place (by id, else by title) so reviews given before a step back stay attached.
create or replace function private.perf_save_goals(p_period_id uuid, p_employee_id uuid, p_goals jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
  v_me uuid;
  v_keep uuid[] := '{}';
  v_id uuid;
  g jsonb;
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
    and (select sum((z ->> 'weight')::int) from jsonb_array_elements(p_goals) z) <> 100 then
    raise exception 'Hedef ağırlıklarının toplamı 100 olmalı' using errcode = '22023';
  end if;
  for g in select * from jsonb_array_elements(p_goals) loop
    select q.id into v_id from private.perf_goals q
    where q.period_id = p.id and q.employee_id = x.employee_id and not q.id = any (v_keep)
      and (q.id::text = g ->> 'id' or q.title = btrim(g ->> 'title'))
    order by q.id::text = g ->> 'id' desc nulls last limit 1;
    if v_id is null then
      insert into private.perf_goals (tenant_id, period_id, employee_id, title, weight)
      values (p.tenant_id, p.id, x.employee_id, btrim(g ->> 'title'), (g ->> 'weight')::int) returning id into v_id;
    else
      update private.perf_goals set title = btrim(g ->> 'title'), weight = (g ->> 'weight')::int where id = v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  delete from private.perf_goals where period_id = p.id and employee_id = x.employee_id and not id = any (v_keep);
  if cardinality(v_keep) > 0 then
    update private.perf_participants set exempt_goals = false where period_id = p.id and employee_id = x.employee_id;
  end if;
  perform private.perf_log(p.tenant_id, 'perf_goals', x.employee_id, 'update', array['goals']);
end
$$;

create function private.perf_exempt(p_period_id uuid, p_employee_id uuid, p_exempt boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage')
    or coalesce(private.perf_me(p.tenant_id) = p_employee_id, false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage not in ('goals', 'review') then
    raise exception 'Değerlendirme dönemi kapandı' using errcode = '22023';
  end if;
  if p_exempt and p.goal_weight = 100 then
    raise exception 'Puanın tamamı hedeften; muafiyet verilemez' using errcode = '22023';
  end if;
  update private.perf_participants x set exempt_goals = p_exempt where x.period_id = p.id and x.employee_id = p_employee_id
    and not (p_exempt and exists (select 1 from private.perf_goals g where g.period_id = p.id and g.employee_id = x.employee_id));
  if not found then
    raise exception 'Hedefi olan kişi muaf tutulamaz' using errcode = '22023';
  end if;
  perform private.perf_log(p.tenant_id, 'perf_participants', p_employee_id, 'update', array['exempt_goals']);
end
$$;

create function private.perf_handover(p_period_id uuid, p_employee_id uuid, p_manager_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage')
    or coalesce(private.perf_me(p.tenant_id) = p_employee_id, false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage not in ('goals', 'review') then
    raise exception 'Değerlendirme dönemi kapandı' using errcode = '22023';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Gerekçe yazın' using errcode = '22023';
  end if;
  if p_manager_id = p_employee_id or not exists (select 1 from public.employees e
      where e.id = p_manager_id and e.tenant_id = p.tenant_id and e.status <> 'left') then
    raise exception 'Bu kişi değerlendirici olamaz' using errcode = '22023';
  end if;
  update private.perf_participants set manager_employee_id = p_manager_id
  where period_id = p.id and employee_id = p_employee_id;
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.perf_peers where period_id = p.id and employee_id = p_employee_id and peer_employee_id = p_manager_id;
  perform private.perf_log(p.tenant_id, 'perf_participants', p_employee_id, 'update', array['manager_employee_id'], left(btrim(p_reason), 300));
end
$$;

create or replace function private.perf_set_peers(p_period_id uuid, p_employee_id uuid, p_peers uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  x private.perf_participants;
  v_answered uuid[];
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
  if not p.use_peers then
    raise exception 'Bu dönemde arkadaş görüşü kapalı' using errcode = '22023';
  end if;
  -- A colleague who has answered stays.
  v_answered := array(select r.author_employee_id from private.perf_reviews r where r.period_id = p.id
    and r.employee_id = x.employee_id and r.kind = 'peer' and r.author_employee_id is not null);
  delete from private.perf_peers where period_id = p.id and employee_id = x.employee_id and not peer_employee_id = any (v_answered);
  insert into private.perf_peers (tenant_id, period_id, employee_id, peer_employee_id)
  select p.tenant_id, p.id, x.employee_id, e.id from public.employees e
  where e.id = any (p_peers) and e.tenant_id = p.tenant_id and e.status <> 'left' and e.id <> x.employee_id
    and e.id is distinct from x.manager_employee_id
  on conflict do nothing;
  perform private.perf_log(p.tenant_id, 'perf_peers', x.employee_id, 'update', array['peers']);
end
$$;

create or replace function private.perf_submit(p_period_id uuid, p_employee_id uuid, p_kind text, p_scores jsonb, p_comment text)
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
  v_old private.perf_reviews;
  v_changed text[];
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id;
  v_me := private.perf_me(p.tenant_id);
  v_ok := case p_kind
    when 'self' then v_me = x.employee_id
    when 'manager' then v_me = x.manager_employee_id
    when 'peer' then p.use_peers and exists (select 1 from private.perf_peers q where q.period_id = p.id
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
    or not private.perf_complete(p.id, x.employee_id, p_scores)
    or (select count(*) from jsonb_object_keys(p_scores)) <> (
      select count(*) from (
        select id from private.perf_competencies where period_id = p.id
        union all select id from private.perf_goals where period_id = p.id and employee_id = x.employee_id) k) then
    raise exception 'Her hedef ve yetkinlik için 1-5 arası puan verin' using errcode = '22023';
  end if;
  select * into v_old from private.perf_reviews where period_id = p.id and employee_id = x.employee_id
    and author_employee_id = v_me and kind = p_kind;
  -- Competency names; goals are only counted as "goal", their wording is the person's.
  v_changed := array(select distinct coalesce(c.name, 'goal') from jsonb_each_text(p_scores) s
      left join private.perf_competencies c on c.id::text = s.key
      where v_old.scores ->> s.key is distinct from s.value order by 1)
    || case when v_old.comment is distinct from nullif(btrim(p_comment), '') then array['comment'] else '{}' end;
  insert into private.perf_reviews (tenant_id, period_id, employee_id, author_employee_id, kind, scores, comment)
  values (p.tenant_id, p.id, x.employee_id, v_me, p_kind, p_scores, nullif(btrim(p_comment), ''))
  on conflict (period_id, employee_id, author_employee_id, kind)
    do update set scores = excluded.scores, comment = excluded.comment;
  perform private.perf_log(p.tenant_id, 'perf_reviews', case when p_kind = 'peer' then p.id else x.employee_id end,
    case when v_old.id is null then 'insert' else 'update' end, v_changed);
end
$$;

create or replace function private.perf_calibrate(p_period_id uuid, p_employee_id uuid, p_score numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage')
    or coalesce(private.perf_me(p.tenant_id) = p_employee_id, false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage <> 'calibration' then
    raise exception 'Dönem kalibrasyon aşamasında değil' using errcode = '22023';
  end if;
  if p_score is not null and coalesce(btrim(p_reason), '') = '' then
    raise exception 'Gerekçe yazın' using errcode = '22023';
  end if;
  update private.perf_participants set calibrated_score = p_score,
    calibration_reason = case when p_score is not null then btrim(p_reason) end,
    calibrated_against = case when p_score is not null then computed_score end
  where period_id = p.id and employee_id = p_employee_id and computed_score is not null;
  if not found then
    raise exception 'Eksik veriyle puan düzeltilemez' using errcode = '22023';
  end if;
  perform private.perf_log(p.tenant_id, 'perf_participants', p_employee_id, 'update', array['calibrated_score', 'calibration_reason']);
end
$$;

-- The person says they have read their result.
create function private.perf_ack(p_period_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
begin
  select * into p from private.perf_periods where id = p_period_id for share;
  update private.perf_participants set acknowledged_on = coalesce(acknowledged_on, current_date)
  where period_id = p.id and employee_id = private.perf_me(p.tenant_id) and p.stage = 'shared';
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

-- Up to three development steps (30, 60, 90 days), written by the evaluator or HR after sharing.
create function private.perf_save_plan(p_period_id uuid, p_employee_id uuid, p_plan text[])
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
  if x.employee_id is null or coalesce(v_me = x.employee_id, false) or not (coalesce(v_me = x.manager_employee_id, false)
      or private.has_permission(p.tenant_id, 'performance.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage <> 'shared' then
    raise exception 'Plan sonuçlar paylaşıldıktan sonra yazılır' using errcode = '22023';
  end if;
  if cardinality(p_plan) > 3 or exists (select 1 from unnest(p_plan) s where length(s) > 500) then
    raise exception 'En fazla üç adım, adım başına 500 karakter' using errcode = '22023';
  end if;
  update private.perf_participants set plan = p_plan where period_id = p.id and employee_id = x.employee_id;
  perform private.perf_log(p.tenant_id, 'perf_participants', x.employee_id, 'update', array['plan']);
end
$$;

-- Nudges whoever still owes something in this stage, at most once a day each.
create function private.perf_remind(p_period_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  p private.perf_periods;
  v_count int;
begin
  select * into p from private.perf_periods where id = p_period_id for update;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p.stage not in ('goals', 'review') then
    raise exception 'Bu aşamada bekleyen yok' using errcode = '22023';
  end if;
  with waiting as (
    select x.employee_id from private.perf_participants x
    where x.period_id = p.id and p.stage = 'goals' and p.goal_weight > 0 and not x.exempt_goals
      and not exists (select 1 from private.perf_goals g where g.period_id = p.id and g.employee_id = x.employee_id)
    union
    select x.employee_id from private.perf_participants x
    where x.period_id = p.id and p.stage = 'review'
      and not private.perf_complete(p.id, x.employee_id, private.perf_scores(p.id, x.employee_id, 'self'))
    union
    select x.manager_employee_id from private.perf_participants x
    where x.period_id = p.id and p.stage = 'review'
      and not private.perf_complete(p.id, x.employee_id, private.perf_scores(p.id, x.employee_id, 'manager'))
    union
    select q.peer_employee_id from private.perf_peers q
    where q.period_id = p.id and p.stage = 'review' and p.use_peers and not exists (
      select 1 from private.perf_reviews r where r.period_id = p.id and r.employee_id = q.employee_id
        and r.kind = 'peer' and r.author_employee_id = q.peer_employee_id
        and private.perf_complete(p.id, q.employee_id, r.scores))
  ), sent as (
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select p.tenant_id, e.id, 'performance_reminder', jsonb_build_object('title', p.name, 'period_id', p.id)
    from waiting w join public.employees e on e.id = w.employee_id and e.user_id is not null and e.status <> 'left'
    where not exists (select 1 from public.notifications n where n.employee_id = e.id and n.kind = 'performance_reminder'
      and n.data ->> 'period_id' = p.id::text and n.created_at > now() - interval '1 day')
    returning 1
  )
  select count(*) into v_count from sent;
  return v_count;
end
$$;

drop function public.perf_periods(uuid);
drop function private.perf_periods(uuid);
create function private.perf_periods(p_tenant_id uuid)
returns table (id uuid, name text, stage text, goal_weight int, goals_due date, review_due date, calibration_due date,
  use_peers boolean, use_calibration boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.name, p.stage, p.goal_weight, p.goals_due, p.review_due, p.calibration_due, p.use_peers, p.use_calibration
  from private.perf_periods p
  where p.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'performance')
    and (private.has_permission(p_tenant_id, 'performance.manage')
      or exists (select 1 from private.perf_participants x where x.period_id = p.id
        and private.perf_me(p_tenant_id) in (x.employee_id, x.manager_employee_id))
      or exists (select 1 from private.perf_peers q where q.period_id = p.id
        and q.peer_employee_id = private.perf_me(p_tenant_id)))
  order by p.created_on desc, p.name
$$;

create or replace function private.perf_people(p_period_id uuid)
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
      private.perf_final(x.computed_score, x.calibrated_score) as score
    from private.perf_participants x
    where x.period_id = p.id and (x.employee_id = v_me or x.manager_employee_id = v_me or v_hr)
    union all
    select q.employee_id, 'peer', null from private.perf_peers q
    where q.period_id = p.id and q.peer_employee_id = v_me and p.use_peers
  )
  select m.employee_id, e.first_name || ' ' || e.last_name, m.role,
    private.perf_complete(p.id, m.employee_id, case when m.role = 'peer' then (
        select r.scores from private.perf_reviews r where r.period_id = p.id and r.employee_id = m.employee_id
          and r.kind = 'peer' and r.author_employee_id = v_me)
      else private.perf_scores(p.id, m.employee_id, case m.role when 'hr' then 'manager' else m.role end) end),
    case when (m.role in ('hr', 'manager') and p.stage in ('calibration', 'shared'))
      or (m.role = 'self' and p.stage = 'shared') then m.score end
  from mine m join public.employees e on e.id = m.employee_id
  order by m.role = 'self' desc, e.first_name, e.last_name;
end
$$;

-- The whole period for HR, one row per person. HR's own row carries no one else's answers.
create function private.perf_overview(p_period_id uuid)
returns table (employee_id uuid, full_name text, job text, team text, manager_id uuid, manager_name text, goals int,
  exempt boolean, self_done boolean, self_score numeric, manager_done boolean, manager_score numeric,
  peers_total int, peers_done int, peer_score numeric, raw_score numeric, calibrated_score numeric,
  calibration_reason text, stale boolean, acknowledged_on date, planned boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  p private.perf_periods;
  v_me uuid;
  v_done boolean;
begin
  select * into p from private.perf_periods q where q.id = p_period_id;
  if p.id is null or not private.has_permission(p.tenant_id, 'performance.manage')
    or not private.tenant_has_feature(p.tenant_id, 'performance') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_me := private.perf_me(p.tenant_id);
  v_done := p.stage in ('calibration', 'shared');
  return query
  select e.id, e.first_name || ' ' || e.last_name, pos.name, d.name, m.id, m.first_name || ' ' || m.last_name,
    (select count(*)::int from private.perf_goals g where g.period_id = p.id and g.employee_id = e.id),
    x.exempt_goals,
    private.perf_complete(p.id, e.id, s.self), case when o.mine then null else private.perf_weighted(p.id, e.id, s.self) end,
    private.perf_complete(p.id, e.id, s.boss), case when o.mine then null else private.perf_weighted(p.id, e.id, s.boss) end,
    (select count(*)::int from private.perf_peers q where q.period_id = p.id and q.employee_id = e.id),
    (select count(*)::int from private.perf_reviews r where r.period_id = p.id and r.employee_id = e.id and r.kind = 'peer'),
    case when not o.mine then (select round(avg(private.perf_weighted(p.id, e.id, r.scores)), 2) from private.perf_reviews r
      where r.period_id = p.id and r.employee_id = e.id and r.kind = 'peer') end,
    case when v_done and not o.mine then x.computed_score end,
    case when v_done and not o.mine and x.computed_score is not null then x.calibrated_score end,
    case when v_done and not o.mine then x.calibration_reason end,
    v_done and not o.mine and x.calibrated_score is not null and x.calibrated_against is distinct from x.computed_score,
    x.acknowledged_on, coalesce(cardinality(x.plan), 0) > 0
  from private.perf_participants x
  join public.employees e on e.id = x.employee_id
  left join public.positions pos on pos.id = e.position_id
  left join public.departments d on d.id = pos.department_id
  left join public.employees m on m.id = x.manager_employee_id
  cross join lateral (select private.perf_scores(p.id, e.id, 'self') as self, private.perf_scores(p.id, e.id, 'manager') as boss) s
  cross join lateral (select coalesce(e.id = v_me, false) as mine) o
  where x.period_id = p.id
  order by e.first_name, e.last_name;
end
$$;

create or replace function private.perf_view(p_period_id uuid, p_employee_id uuid)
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
  v_mine private.perf_reviews;
begin
  select * into p from private.perf_periods where id = p_period_id;
  select * into x from private.perf_participants where period_id = p_period_id and employee_id = p_employee_id;
  v_me := private.perf_me(p.tenant_id);
  v_hr := coalesce(private.has_permission(p.tenant_id, 'performance.manage'), false);
  v_self := coalesce(v_me = x.employee_id, false);
  v_boss := coalesce(v_me = x.manager_employee_id, false);
  v_peer := p.use_peers and exists (select 1 from private.perf_peers q where q.period_id = p.id
    and q.employee_id = x.employee_id and q.peer_employee_id = v_me);
  if x.employee_id is null or not (v_self or v_boss or v_peer or v_hr) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- HR who is the person reviewed is just the person.
  if v_self then v_hr := false; end if;
  v_open := v_hr or (v_boss and p.stage <> 'goals') or (v_self and p.stage = 'shared');
  select * into v_mine from private.perf_reviews r where r.period_id = p.id and r.employee_id = x.employee_id
    and r.author_employee_id = v_me and r.kind = case when v_self then 'self' when v_boss then 'manager' else 'peer' end;
  return jsonb_build_object(
    'goals', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'weight', g.weight)
      order by g.weight desc, g.title) from private.perf_goals g
      where g.period_id = p.id and g.employee_id = x.employee_id), '[]'),
    'competencies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'weight', c.weight)
      order by c.weight desc, c.name) from private.perf_competencies c where c.period_id = p.id), '[]'),
    'mine', case when v_mine.id is not null then jsonb_build_object('scores', v_mine.scores, 'comment', v_mine.comment) end,
    'self', case when v_self or v_boss or v_hr then
      (select jsonb_build_object('scores', r.scores, 'comment', r.comment) from private.perf_reviews r
        where r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'self') end,
    'manager', case when v_boss or v_hr or (v_self and p.stage = 'shared') then
      (select jsonb_build_object('scores', r.scores, 'comment', r.comment) from private.perf_reviews r
        where r.period_id = p.id and r.employee_id = x.employee_id and r.kind = 'manager'
          and r.author_employee_id = x.manager_employee_id) end,
    'peers', case when p.use_peers and (v_open and p.stage <> 'review' or v_hr) then (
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
    'peer_ids', case when p.use_peers and (v_boss or v_hr) then (select coalesce(jsonb_agg(q.peer_employee_id), '[]')
      from private.perf_peers q where q.period_id = p.id and q.employee_id = x.employee_id) end,
    'score', case when ((v_hr or v_boss) and p.stage in ('calibration', 'shared')) or (v_self and p.stage = 'shared')
      then private.perf_final(x.computed_score, x.calibrated_score) end,
    'calibration_reason', case when v_hr and p.stage in ('calibration', 'shared') then x.calibration_reason end,
    'exempt', x.exempt_goals,
    'manager_id', x.manager_employee_id,
    'manager_name', (select e.first_name || ' ' || e.last_name from public.employees e where e.id = x.manager_employee_id),
    'acknowledged_on', case when v_self or v_boss or v_hr then x.acknowledged_on end,
    'plan', case when p.stage = 'shared' and (v_self or v_boss or v_hr) then to_jsonb(x.plan) end,
    -- Earlier shared results the caller could already open.
    'history', case when v_self or v_boss or v_hr then (select coalesce(jsonb_agg(jsonb_build_object(
          'name', q.name, 'score', private.perf_final(y.computed_score, y.calibrated_score)) order by q.created_on, q.name), '[]')
      from private.perf_participants y join private.perf_periods q on q.id = y.period_id
      where y.employee_id = x.employee_id and q.id <> p.id and q.stage = 'shared' and q.created_on <= p.created_on
        and y.computed_score is not null and (v_self or v_hr or y.manager_employee_id = v_me)) else '[]' end);
end
$$;

-- Same visibility as the screen: no score before calibration, none without data.
select pg_temp.patch('private.performance_report(uuid)',
  $a$      else coalesce(x.calibrated_score, x.computed_score) end$a$,
  $b$      when q.stage in ('calibration', 'shared') then private.perf_final(x.computed_score, x.calibrated_score) end$b$);
select pg_temp.patch('private.performance_report(uuid)',
  $a$case when q.stage = 'shared' then coalesce(x.calibrated_score, x.computed_score) end$a$,
  $b$case when q.stage = 'shared' then private.perf_final(x.computed_score, x.calibrated_score) end$b$);
select pg_temp.patch('private.performance_report(uuid)',
  $a$case when q.stage in ('calibration', 'shared') then coalesce(x.calibrated_score, x.computed_score) end
      when$a$,
  $b$case when q.stage in ('calibration', 'shared') then private.perf_final(x.computed_score, x.calibrated_score) end
      when$b$);

select pg_temp.patch('private.export_tenant_data(uuid, boolean)',
  $a$'score', coalesce(x.calibrated_score, x.computed_score), 'reason', x.calibration_reason,$a$,
  $b$'score', coalesce(x.calibrated_score, x.computed_score), 'reason', x.calibration_reason,
        'exempt_goals', x.exempt_goals, 'acknowledged_on', x.acknowledged_on, 'plan', array_to_string(x.plan, ' | '),$b$);

create function public.perf_scope(p_tenant_id uuid, p_min_days int, p_excluded uuid[])
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.perf_scope(p_tenant_id, p_min_days, p_excluded) $$;
create function public.perf_create(p_tenant_id uuid, p_name text, p_goal_weight int, p_competencies jsonb, p_options jsonb default '{}')
returns uuid language sql security invoker set search_path = ''
as $$ select private.perf_create(p_tenant_id, p_name, p_goal_weight, p_competencies, p_options) $$;
create function public.perf_advance(p_period_id uuid, p_accept_missing boolean default false)
returns text language sql security invoker set search_path = ''
as $$ select private.perf_advance(p_period_id, p_accept_missing) $$;
create function public.perf_back(p_period_id uuid, p_reason text)
returns text language sql security invoker set search_path = ''
as $$ select private.perf_back(p_period_id, p_reason) $$;
create function public.perf_exempt(p_period_id uuid, p_employee_id uuid, p_exempt boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_exempt(p_period_id, p_employee_id, p_exempt) $$;
create function public.perf_handover(p_period_id uuid, p_employee_id uuid, p_manager_id uuid, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_handover(p_period_id, p_employee_id, p_manager_id, p_reason) $$;
create function public.perf_ack(p_period_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.perf_ack(p_period_id) $$;
create function public.perf_save_plan(p_period_id uuid, p_employee_id uuid, p_plan text[])
returns void language sql security invoker set search_path = ''
as $$ select private.perf_save_plan(p_period_id, p_employee_id, p_plan) $$;
create function public.perf_remind(p_period_id uuid)
returns int language sql security invoker set search_path = ''
as $$ select private.perf_remind(p_period_id) $$;
create function public.perf_periods(p_tenant_id uuid)
returns table (id uuid, name text, stage text, goal_weight int, goals_due date, review_due date, calibration_due date,
  use_peers boolean, use_calibration boolean)
language sql security invoker set search_path = ''
as $$ select * from private.perf_periods(p_tenant_id) $$;
create function public.perf_overview(p_period_id uuid)
returns table (employee_id uuid, full_name text, job text, team text, manager_id uuid, manager_name text, goals int,
  exempt boolean, self_done boolean, self_score numeric, manager_done boolean, manager_score numeric,
  peers_total int, peers_done int, peer_score numeric, raw_score numeric, calibrated_score numeric,
  calibration_reason text, stale boolean, acknowledged_on date, planned boolean)
language sql security invoker set search_path = ''
as $$ select * from private.perf_overview(p_period_id) $$;

do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.proname in ('perf_scope', 'perf_create', 'perf_advance', 'perf_back',
      'perf_exempt', 'perf_handover', 'perf_ack', 'perf_save_plan', 'perf_remind', 'perf_periods', 'perf_overview') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
