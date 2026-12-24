-- HQ automation rules (doc §18): when this happens, for these firms, do that. Read and written with
-- hq.automations.manage and hq.tenants.view; checked every 15 minutes.
-- * A rule works once per firm for as long as the firm stays in the state (trial ending, at risk, payment failed, setup
--   open); when the firm leaves the state and comes back it works again. New firms and low ratings are single moments
--   and count only from when the rule was switched on.
-- * The open run is the memory of that: runs are never cleaned up, they go when the firm is anonymized.
-- * An owner already chosen is never replaced. Mails go only to people who may open firms.

-- When the person rated, so that an old rating does not count as new.
alter table private.support_tickets add column rated_at timestamptz;

create table private.automation_rules (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  event text not null check (event in ('new_firm', 'trial_ending', 'at_risk', 'payment_failed', 'setup_open', 'low_rating')),
  -- Days for trial_ending and setup_open, highest rating for low_rating, else null.
  threshold int,
  -- {plans: [id or 'none'], sectors: [], ranges: [], tags: [], owner: 'none' | 'some'}; a missing key does not matter.
  conditions jsonb not null default '{}',
  -- {assign: 'turn' | user, tag: text, task: {title, days, to: 'owner' | 'none' | user}, email: {owner: bool, roles: []}}
  actions jsonb not null,
  -- null: off.
  enabled_at timestamptz,
  created_at timestamptz not null default clock_timestamp()
);
alter table private.automation_rules enable row level security;
create trigger audit_automation_rules after insert or update or delete on private.automation_rules
  for each row execute function private.write_audit_log();

create table private.automation_runs (
  id uuid primary key default gen_random_uuid(),
  rule_id uuid references private.automation_rules (id) on delete set null,
  rule_name text not null,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- The ticket for low_rating, else empty.
  key text not null default '',
  -- The firm was in the state when the rule was switched on and HQ chose to leave it alone.
  skipped boolean not null default false,
  -- What came of each action: done, kept, full, nobody, unassigned; email: number of people.
  results jsonb,
  -- sqlstate; the actions were undone.
  error text,
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz
);
create unique index automation_runs_open on private.automation_runs (rule_id, tenant_id, key) where ended_at is null;
create index automation_runs_rule on private.automation_runs (rule_id, created_at desc);
create index automation_runs_tenant on private.automation_runs (tenant_id);
create index automation_runs_recent on private.automation_runs (created_at desc) where not skipped;
alter table private.automation_runs enable row level security;

-- Firms the event is true for now; p_since matters for the single moments only.
create function private.automation_events(p_event text, p_threshold int, p_since timestamptz)
returns table (tenant_id uuid, key text)
language sql stable security definer set search_path = ''
as $$
  select t.id, '' from public.tenants t
  where t.status <> 'anonymized' and case p_event
    when 'new_firm' then t.created_at >= p_since and exists (select 1 from public.tenant_signups g where g.tenant_id = t.id)
    when 'trial_ending' then t.status = 'trial' and t.trial_ends_at > now()
      and t.trial_ends_at < now() + make_interval(days => p_threshold)
    when 'at_risk' then private.tenant_health(t.id) ->> 'level' = 'risk'
    when 'payment_failed' then exists (
      select 1 from public.tenant_subscriptions s where s.tenant_id = t.id and s.status = 'past_due')
    when 'setup_open' then t.status in ('trial', 'active') and t.created_at < now() - make_interval(days => p_threshold)
      and exists (select 1 from private.setup_state(t.id) x where not x.done)
    else false end
  union all
  select k.tenant_id, k.id::text from private.support_tickets k join public.tenants t on t.id = k.tenant_id
  where p_event = 'low_rating' and t.status <> 'anonymized' and k.rating <= p_threshold and k.rated_at >= p_since
$$;

-- The same answers as in the firm list (hq_tenants).
create function private.automation_fits(p_tenant_id uuid, c jsonb)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (not c ? 'plans' or (c -> 'plans') ? coalesce(s.plan_id::text, 'none'))
    and (not c ? 'sectors' or coalesce((c -> 'sectors') ? coalesce(f.sector, g.sector), false))
    and (not c ? 'ranges' or coalesce((c -> 'ranges') ? g.employee_range, false))
    and (not c ? 'tags' or exists (select 1 from unnest(a.tags) x (tag), jsonb_array_elements_text(c -> 'tags') y (tag)
      where lower(x.tag) = lower(y.tag)))
    and (not c ? 'owner' or (a.owner_id is null) = (c ->> 'owner' = 'none'))
  from public.tenants t
  left join public.tenant_signups g on g.tenant_id = t.id
  left join public.tenant_profiles f on f.tenant_id = t.id
  left join public.tenant_subscriptions s on s.tenant_id = t.id
  left join private.tenant_care a on a.tenant_id = t.id
  where t.id = p_tenant_id
$$;

-- The preview and the work itself both ask here.
create function private.automation_matches(p_event text, p_threshold int, p_conditions jsonb, p_since timestamptz)
returns table (tenant_id uuid, key text)
language sql stable security definer set search_path = ''
as $$
  select e.tenant_id, e.key from private.automation_events(p_event, p_threshold, p_since) e
  where private.automation_fits(e.tenant_id, p_conditions)
$$;

create function private.run_automation(r private.automation_rules, p_tenant_id uuid, p_key text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_run uuid;
  v_owner uuid;
  v_new uuid;
  v_tags text[];
  v_tag text := btrim(r.actions ->> 'tag');
  v_task jsonb := r.actions -> 'task';
  v_mail jsonb := r.actions -> 'email';
  v_to uuid;
  v_people uuid[];
  v_results jsonb := '{}';
begin
  insert into private.automation_runs (rule_id, rule_name, tenant_id, key) values (r.id, r.name, p_tenant_id, p_key)
  returning id into v_run;
  begin
    if r.actions ? 'assign' then
      -- As at signup: two at once must not both take the same turn.
      perform pg_advisory_xact_lock(hashtextextended('tenant-assign', 0));
    end if;
    select c.owner_id, c.tags into v_owner, v_tags from private.tenant_care c where c.tenant_id = p_tenant_id;
    v_tags := coalesce(v_tags, '{}');

    if r.actions ? 'assign' then
      if v_owner is not null then
        v_results := v_results || '{"assign": "kept"}';
      else
        if r.actions ->> 'assign' = 'turn' then
          select q.user_id into v_new from private.auto_assign_queue() q where q.turn = 1;
        else
          select x.id into v_new from private.care_staff() x (id) where x.id = (r.actions ->> 'assign')::uuid;
        end if;
        if v_new is null then
          v_results := v_results || '{"assign": "nobody"}';
        else
          insert into private.tenant_care (tenant_id, owner_id) values (p_tenant_id, v_new)
          on conflict (tenant_id) do update set owner_id = excluded.owner_id;
          perform private.log_tenant_owner(p_tenant_id, v_new, true);
          v_owner := v_new;
          v_results := v_results || '{"assign": "done"}';
        end if;
      end if;
    end if;

    if r.actions ? 'tag' then
      if exists (select 1 from unnest(v_tags) x (tag) where lower(x.tag) = lower(v_tag)) then
        v_results := v_results || '{"tag": "kept"}';
      elsif cardinality(v_tags) >= 10 then
        v_results := v_results || '{"tag": "full"}';
      else
        insert into private.tenant_care (tenant_id, tags) values (p_tenant_id, array[v_tag])
        on conflict (tenant_id) do update set tags = private.tenant_care.tags || excluded.tags;
        v_results := v_results || '{"tag": "done"}';
      end if;
    end if;

    if v_task is not null then
      if v_task ->> 'to' = 'owner' then
        v_to := v_owner;
      elsif v_task ->> 'to' <> 'none' then
        v_to := (v_task ->> 'to')::uuid;
      end if;
      -- Left the team or may not open firms any more: the task stays, without a person.
      select x.id into v_to from private.care_staff() x (id) where x.id = v_to;
      insert into private.tenant_tasks (tenant_id, title, due_on, assignee_id)
      values (p_tenant_id, btrim(v_task ->> 'title'),
        (now() at time zone 'Europe/Istanbul')::date + (v_task ->> 'days')::int, v_to);
      v_results := v_results || jsonb_build_object('task',
        case when v_to is null and v_task ->> 'to' <> 'none' then 'unassigned' else 'done' end);
    end if;

    if v_mail is not null then
      select coalesce(array_agg(x.id), '{}') into v_people from private.care_staff() x (id)
      where ((v_mail ->> 'owner')::boolean and x.id = v_owner) or exists (
        select 1 from public.hq_role_assignments ra
        where ra.user_id = x.id and (v_mail -> 'roles') ? ra.role_id::text);
      -- Who just got the firm is already told by tenant_assigned.
      insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
      select t.id, 'automation:' || v_run || ':' || p.id, 'email', 'automation_alert', jsonb_build_object('user_id', p.id),
        jsonb_build_object('firm_id', t.id, 'tenant_name', t.name, 'rule_name', r.name, 'event', r.event, 'threshold', r.threshold)
      from public.tenants t, unnest(v_people) p (id)
      where t.id = p_tenant_id and p.id is distinct from v_new;
      v_results := v_results || jsonb_build_object('email', cardinality(v_people));
    end if;
    update private.automation_runs set results = v_results where id = v_run;
  exception when others then
    update private.automation_runs set error = sqlstate where id = v_run;
  end;
end
$$;

create function private.run_automations()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r private.automation_rules;
  m record;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('automations', 0)) then
    return;
  end if;
  -- Rules that assign come last: a signup waits for their lock.
  for r in select * from private.automation_rules x where x.enabled_at is not null
    order by x.actions ? 'assign', x.created_at
  loop
    begin
      -- Only the event ends a run. A condition may change through the rule's own work ("no owner yet").
      update private.automation_runs a set ended_at = now()
      where a.rule_id = r.id and a.ended_at is null and not exists (
        select 1 from private.automation_events(r.event, r.threshold, r.enabled_at) e
        where e.tenant_id = a.tenant_id and e.key = a.key);
      for m in select x.tenant_id, x.key
        from private.automation_matches(r.event, r.threshold, r.conditions, r.enabled_at) x
        where not exists (select 1 from private.automation_runs a
          where a.rule_id = r.id and a.tenant_id = x.tenant_id and a.key = x.key and a.ended_at is null)
        limit 200
      loop
        perform private.run_automation(r, m.tenant_id, m.key);
      end loop;
    exception when others then
      -- One rule never stops the others.
      raise warning 'automation % failed: %', r.id, sqlstate;
    end;
  end loop;
end
$$;

create function private.require_automations()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.automations.manage') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.automations.manage and hq.tenants.view required' using errcode = '42501';
  end if;
end
$$;

-- Raises 22023 unless the rule can work as it is written.
create function private.check_automation(p jsonb)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  c jsonb := p -> 'conditions';
  a jsonb := p -> 'actions';
  v_n int := (p ->> 'threshold')::int;
  ok boolean;
begin
  ok := length(btrim(p ->> 'name')) between 1 and 80
    and case p ->> 'event'
      when 'trial_ending' then v_n between 1 and 30
      when 'setup_open' then v_n between 1 and 60
      when 'low_rating' then v_n between 1 and 4
      when 'new_firm' then v_n is null when 'at_risk' then v_n is null when 'payment_failed' then v_n is null
      else false end
    and jsonb_typeof(c) = 'object' and jsonb_typeof(a) = 'object' and a <> '{}'
    and c - array['plans', 'sectors', 'ranges', 'tags', 'owner'] = '{}'
    and a - array['assign', 'tag', 'task', 'email'] = '{}'
    and (not c ? 'owner' or c ->> 'owner' in ('none', 'some'));
  ok := ok and not exists (select 1 from jsonb_each(c - 'owner') x
    where jsonb_typeof(x.value) <> 'array' or jsonb_array_length(x.value) not between 1 and 50);
  if ok and a ? 'assign' then
    ok := a ->> 'assign' = 'turn' or (a ->> 'assign')::uuid in (select private.care_staff());
  end if;
  if ok and a ? 'tag' then
    ok := length(btrim(a ->> 'tag')) between 1 and 30;
  end if;
  if ok and a ? 'task' then
    ok := length(btrim(a #>> '{task,title}')) between 3 and 200 and (a #>> '{task,days}')::int between 0 and 60
      and (a #>> '{task,to}' in ('owner', 'none') or (a #>> '{task,to}')::uuid in (select private.care_staff()));
  end if;
  if ok and a ? 'email' then
    ok := jsonb_typeof(a #> '{email,owner}') = 'boolean' and jsonb_typeof(a #> '{email,roles}') = 'array'
      and ((a #>> '{email,owner}')::boolean or jsonb_array_length(a #> '{email,roles}') between 1 and 50);
  end if;
  if ok is not true then
    raise exception 'invalid automation' using errcode = '22023';
  end if;
end
$$;

create function private.hq_automations()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_automations();
  return jsonb_build_object(
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'event', r.event,
        'threshold', r.threshold, 'conditions', r.conditions, 'actions', r.actions, 'enabled', r.enabled_at is not null,
        'runs', x.runs, 'failed', x.failed, 'last_at', x.last_at) order by r.created_at), '[]')
      from private.automation_rules r
      cross join lateral (select count(*) as runs, max(a.created_at) as last_at,
          count(*) filter (where a.error is not null and a.created_at > now() - interval '7 days') as failed
        from private.automation_runs a where a.rule_id = r.id and not a.skipped) x),
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'rule_id', a.rule_id, 'rule', a.rule_name,
        'firm_id', a.tenant_id, 'firm', a.firm, 'at', a.created_at, 'results', a.results, 'failed', a.error is not null)
        order by a.created_at desc), '[]')
      from (select y.*, t.name as firm from private.automation_runs y join public.tenants t on t.id = y.tenant_id
        where not y.skipped order by y.created_at desc limit 100) a),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
      from (select x.id, private.support_hq_name(x.id) as name from private.care_staff() x (id)) s),
    -- People of the role who would get a mail.
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'people', (
        select count(*) from public.hq_role_assignments ra
        where ra.role_id = r.id and ra.user_id in (select private.care_staff()))) order by r.name), '[]')
      from public.hq_roles r),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]') from public.plans p),
    'tags', (select coalesce(jsonb_agg(distinct g.tag), '[]')
      from private.tenant_care c cross join lateral unnest(c.tags) g (tag)),
    'turn', exists (select 1 from private.auto_assign_queue()));
end
$$;

-- total: firms it would work for today; for a single moment, those of the last 30 days.
-- waiting: of these, the firms this rule has not worked for yet.
create function private.hq_preview_automation(p_id uuid, p_rule jsonb)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_moment boolean := p_rule ->> 'event' in ('new_firm', 'low_rating');
begin
  perform private.require_automations();
  perform private.check_automation(p_rule);
  return (
    with m as (
      select x.tenant_id, bool_or(not v_moment and not exists (
        select 1 from private.automation_runs a join private.automation_rules r on r.id = a.rule_id
        where a.rule_id = p_id and r.event = p_rule ->> 'event'
          and a.tenant_id = x.tenant_id and a.key = x.key and a.ended_at is null)) as waiting
      from private.automation_matches(p_rule ->> 'event', (p_rule ->> 'threshold')::int, p_rule -> 'conditions',
        now() - interval '30 days') x
      group by x.tenant_id)
    select jsonb_build_object('total', count(*), 'waiting', count(*) filter (where m.waiting),
      'firms', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) order by f.name), '[]')
        from (select t.id, t.name from m join public.tenants t on t.id = m.tenant_id order by t.name limit 10) f))
    from m);
end
$$;

create function private.hq_save_automation(p_id uuid, p_rule jsonb, p_enabled boolean, p_include_current boolean)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  o private.automation_rules;
  r private.automation_rules;
begin
  perform private.require_automations();
  perform private.check_automation(p_rule);
  -- Not while the rules are at work.
  perform pg_advisory_xact_lock(hashtextextended('automations', 0));
  if p_id is not null then
    select * into o from private.automation_rules x where x.id = p_id for update;
    if not found then
      raise exception 'automation not found' using errcode = 'P0002';
    end if;
  end if;
  r := o;
  r.id := coalesce(p_id, gen_random_uuid());
  r.name := btrim(p_rule ->> 'name');
  r.event := p_rule ->> 'event';
  r.threshold := (p_rule ->> 'threshold')::int;
  r.conditions := p_rule -> 'conditions';
  r.actions := p_rule -> 'actions';
  r.enabled_at := case when not p_enabled then null
    when o.enabled_at is not null and o.event = r.event then o.enabled_at else now() end;
  if p_id is null then
    insert into private.automation_rules (id, name, event, threshold, conditions, actions, enabled_at)
    values (r.id, r.name, r.event, r.threshold, r.conditions, r.actions, r.enabled_at);
  else
    update private.automation_rules set name = r.name, event = r.event, threshold = r.threshold, conditions = r.conditions,
      actions = r.actions, enabled_at = r.enabled_at where id = r.id;
    if o.event <> r.event then
      update private.automation_runs set ended_at = now() where rule_id = r.id and ended_at is null;
    end if;
  end if;
  if p_enabled and not p_include_current and r.event not in ('new_firm', 'low_rating') then
    insert into private.automation_runs (rule_id, rule_name, tenant_id, key, skipped)
    select r.id, r.name, x.tenant_id, x.key, true
    from private.automation_matches(r.event, r.threshold, r.conditions, r.enabled_at) x
    on conflict (rule_id, tenant_id, key) where ended_at is null do nothing;
  end if;
  return r.id;
end
$$;

create function private.hq_delete_automation(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_automations();
  delete from private.automation_rules where id = p_id;
end
$$;

create function public.hq_automations()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_automations() $$;
create function public.hq_preview_automation(p_id uuid, p_rule jsonb)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_preview_automation(p_id, p_rule) $$;
create function public.hq_save_automation(p_id uuid, p_rule jsonb, p_enabled boolean, p_include_current boolean)
returns uuid language sql security invoker set search_path = ''
as $$ select private.hq_save_automation(p_id, p_rule, p_enabled, p_include_current) $$;
create function public.hq_delete_automation(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_delete_automation(p_id) $$;

revoke all on function private.automation_events(text, int, timestamptz), private.automation_fits(uuid, jsonb),
  private.automation_matches(text, int, jsonb, timestamptz), private.run_automation(private.automation_rules, uuid, text),
  private.run_automations(), private.require_automations(), private.check_automation(jsonb),
  private.hq_automations(), private.hq_preview_automation(uuid, jsonb),
  private.hq_save_automation(uuid, jsonb, boolean, boolean), private.hq_delete_automation(uuid),
  public.hq_automations(), public.hq_preview_automation(uuid, jsonb),
  public.hq_save_automation(uuid, jsonb, boolean, boolean), public.hq_delete_automation(uuid)
  from public, anon, authenticated;
grant execute on function private.hq_automations(), private.hq_preview_automation(uuid, jsonb),
  private.hq_save_automation(uuid, jsonb, boolean, boolean), private.hq_delete_automation(uuid),
  public.hq_automations(), public.hq_preview_automation(uuid, jsonb),
  public.hq_save_automation(uuid, jsonb, boolean, boolean), public.hq_delete_automation(uuid) to authenticated;

select cron.schedule('hq-automations', '*/15 * * * *', 'select private.run_automations()');

-- Unchanged but for keeping when.
create or replace function private.support_rate(p_ticket_id uuid, p_rating integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, false, true);
begin
  if t.opened_by is distinct from (select auth.uid()) or t.status not in ('resolved', 'closed') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update private.support_tickets set rating = p_rating, rated_at = now() where id = t.id;
  perform private.support_emit(t, 'change', false, true);
end
$$;

-- Unchanged but for the HQ mails about a locked firm.
create or replace function public.claim_outbox(p_limit int default 25)
returns table (id uuid, channel text, template text, data jsonb, attempts int, to_email text, to_phone text,
  to_name text, tenant_slug text, flow_name text, subject_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and (t.status in ('trial', 'active')
      or ((o.template like 'support\_%' or o.template like 'owner\_%'
        or o.template in ('tenant_assigned', 'automation_alert')) and t.status in ('locked', 'anonymization_ready')))
    where o.status = 'pending' and o.channel in ('email', 'sms') and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.channel, l.template, l.data, l.attempts,
    case when e.id is not null then coalesce(e.work_email, p.personal_email)
      when su.id is not null then su.email
      when (l.recipient ->> 'tenant_owner')::boolean then u.email
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' like '%@%' then l.recipient #>> '{}' end,
    case when e.id is not null then p.mobile_phone
      when (l.recipient ->> 'tenant_owner')::boolean then op.mobile_phone
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' ~ '^\+[1-9][0-9]{7,14}$' then l.recipient #>> '{}' end,
    case when su.id is not null then split_part((select up.full_name from public.user_profiles up where up.user_id = su.id), ' ', 1)
      else coalesce(e.first_name, oe.first_name) end,
    t.slug, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), '')
  from leased l
  join public.tenants t on t.id = l.tenant_id
  left join public.employees e on e.id = private.try_uuid(l.recipient ->> 'employee_id') and e.tenant_id = l.tenant_id
  left join public.employee_personal p on p.employee_id = e.id
  left join auth.users su on su.id = private.try_uuid(l.recipient ->> 'user_id')
  left join auth.users u on u.id = t.owner_user_id
  left join public.employees oe on oe.user_id = t.owner_user_id and oe.tenant_id = t.id
  left join public.employee_personal op on op.employee_id = oe.id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id;
end
$$;

-- Unchanged but for the rules that worked.
create or replace function private.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_support boolean := private.support_hq(false);
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'by', x.by, 'text', x.text,
      'from', x.f, 'to', x.t, 'until', x.until, 'ref', x.ref) order by x.at desc), '[]')
    from (
      select * from (
        select 'created' as kind, t.created_at as at, null::text as by, null::text as text,
          null::text as f, null::text as t, null::timestamptz as until, null::uuid as ref
          from public.tenants t where t.id = p_tenant_id
        union all
        select e.event, e.created_at, private.support_hq_name(e.actor_user_id), e.reason,
          e.from_status::text, e.to_status::text, e.trial_ends_at, null
          from public.tenant_lifecycle_events e where e.tenant_id = p_tenant_id
        union all
        select 'assigned', g.created_at, case when g.automatic then 'Otomatik atama' else private.support_hq_name(g.actor_id) end,
          private.support_hq_name(g.owner_id), null, null, null, null
          from private.tenant_assignments g where g.tenant_id = p_tenant_id
        union all
        select 'automation', a.created_at, 'Otomasyon', a.rule_name, null, null, null, null
          from private.automation_runs a where a.tenant_id = p_tenant_id and not a.skipped and a.error is null
        union all
        select 'visit', s.started_at, s.user_name, s.reason, null, null, null, null
          from private.support_sessions s where s.tenant_id = p_tenant_id
        union all
        select 'note', n.created_at, private.support_hq_name(n.author_id), n.body, null, null, null, null
          from private.tenant_notes n where n.tenant_id = p_tenant_id
        union all
        select 'task', k.done_at, private.support_hq_name(k.done_by), k.title, null, null, null, null
          from private.tenant_tasks k where k.tenant_id = p_tenant_id and k.done_at is not null
        union all
        select 'ticket', i.created_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id
        union all
        select 'solved', i.resolved_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id and i.resolved_at is not null
      ) a order by a.at desc limit 200
    ) x);
end
$$;
