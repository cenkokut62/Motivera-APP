-- HQ: visits to every firm's panel in one list, the state of a firm's door next to its support ticket, and the real
-- number of setup steps (a package without flows has no "policies" step, so its bar never filled up).

/** Is the firm's panel open to the team, and its address for the link in the request. Support staff may not open the firm's page. */
create function private.hq_support_door(p_tenant_id uuid)
returns table (slug text, until timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (private.hq_has_permission('hq.support.manage') or private.hq_has_permission('hq.support.view')
      or private.hq_has_permission('hq.tenants.access') or private.hq_has_permission('hq.tenants.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select t.slug, case when t.support_access_until > now() then t.support_access_until end
  from public.tenants t where t.id = p_tenant_id;
end
$$;

/** Visits to all firms, newest first; the next page starts before the last one shown. */
create function private.hq_support_visits(p_before timestamptz default null, p_limit integer default 50)
returns table (id uuid, tenant_id uuid, tenant_name text, name text, reason text, started_at timestamptz,
  ends_at timestamptz, open boolean, actions bigint, views bigint)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return query
  select s.id, s.tenant_id, t.name, s.user_name, s.reason, s.started_at, least(s.ended_at, s.ends_at),
    s.ended_at is null and s.ends_at > now(), l.actions, l.views
  from (select * from private.support_sessions x where p_before is null or x.started_at < p_before
    order by x.started_at desc limit least(greatest(coalesce(p_limit, 50), 1), 100)) s
  join public.tenants t on t.id = s.tenant_id
  cross join lateral (select count(*) filter (where a.action <> 'view') actions, count(*) filter (where a.action = 'view') views
    from public.audit_log a where a.support_session_id = s.id) l
  order by s.started_at desc;
end
$$;
create index support_sessions_started on private.support_sessions (started_at desc);

create function public.hq_support_door(p_tenant_id uuid)
returns table (slug text, until timestamptz)
language sql stable set search_path = '' as $$ select * from private.hq_support_door(p_tenant_id) $$;
create function public.hq_support_visits(p_before timestamptz default null, p_limit integer default 50)
returns table (id uuid, tenant_id uuid, tenant_name text, name text, reason text, started_at timestamptz,
  ends_at timestamptz, open boolean, actions bigint, views bigint)
language sql stable set search_path = '' as $$ select * from private.hq_support_visits(p_before, p_limit) $$;

revoke all on function private.hq_support_door(uuid), public.hq_support_door(uuid),
  private.hq_support_visits(timestamptz, integer), public.hq_support_visits(timestamptz, integer)
  from public, anon, authenticated;
grant execute on function private.hq_support_door(uuid), public.hq_support_door(uuid),
  private.hq_support_visits(timestamptz, integer), public.hq_support_visits(timestamptz, integer) to authenticated;

-- Unchanged but for the total.
create or replace function private.hq_setup_progress()
returns table (tenant_id uuid, done int, total int, hidden_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return query
  select t.id, st.done, st.total, t.setup_hidden_at
  from public.tenants t
  cross join lateral (select (count(*) filter (where s.done))::int as done, count(*)::int as total
    from private.setup_state(t.id) s) st;
end
$$;

-- Unchanged but for setup_total.
create or replace function private.hq_overview()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb := '{}';
begin
  if not private.is_hq() then
    raise exception 'hq only' using errcode = '42501';
  end if;

  if private.hq_has_permission('hq.tenants.view') then
    v := v || jsonb_build_object(
      'firms', (
        select jsonb_build_object(
          'trial', count(*) filter (where t.status = 'trial'),
          'active', count(*) filter (where t.status = 'active'),
          'locked', count(*) filter (where t.status in ('locked', 'anonymization_ready')),
          'new', count(*) filter (where t.created_at > now() - interval '30 days'))
        from public.tenants t where t.status <> 'anonymized'),
      -- At today's package prices; a firm that joined earlier may still pay the old one.
      'income', (
        select jsonb_build_object(
          'monthly', coalesce(round(sum(s.seats * case s.billing_interval
            when 'year' then p.yearly_price / 12.0 else p.monthly_price end)), 0),
          'subscriptions', count(*),
          'seats', coalesce(sum(s.seats), 0))
        from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
        where s.status in ('active', 'past_due')),
      'attention', (
        select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'at', x.at)
          order by x.rank, x.at), '[]')
        from (
          select * from (
            select t.id, t.name, 'past_due' kind, s.current_period_end at, 1 rank
            from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
            where s.status = 'past_due' and t.status <> 'anonymized'
            union all
            select t.id, t.name, 'anonymization_ready', null, 2
            from public.tenants t where t.status = 'anonymization_ready'
            union all
            select t.id, t.name, 'trial_ending', t.trial_ends_at, 3
            from public.tenants t where t.status = 'trial' and t.trial_ends_at < now() + interval '7 days'
            union all
            select t.id, t.name, 'canceling', s.current_period_end, 4
            from public.tenant_subscriptions s join public.tenants t on t.id = s.tenant_id
            where s.status = 'active' and s.cancel_at_period_end and t.status <> 'anonymized'
            union all
            select t.id, t.name, 'locked', null, 5 from public.tenants t where t.status = 'locked'
          ) a order by a.rank, a.at limit 20
        ) x),
      'recent', (
        select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'status', r.status,
          'created_at', r.created_at, 'setup_done', r.done, 'setup_total', r.total) order by r.created_at desc), '[]')
        from (
          select t.*, st.done, st.total
          from (select x.id, x.name, x.status, x.created_at from public.tenants x where x.status <> 'anonymized'
            order by x.created_at desc limit 5) t
          cross join lateral (select count(*) filter (where s.done) done, count(*) total
            from private.setup_state(t.id) s) st
        ) r),
      'system', jsonb_build_object(
        'failed_messages', (select count(*) from private.outbox o
          where o.status = 'failed' and o.created_at > now() - interval '7 days'),
        -- As the senders pick them (webhook has none yet): a locked firm's messages wait on purpose, except support e-mails.
        'late_messages', (select count(*) from private.outbox o join public.tenants t on t.id = o.tenant_id
          where o.status = 'pending' and o.channel <> 'webhook' and o.next_attempt_at < now() - interval '15 minutes'
            and (t.status in ('trial', 'active')
              or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))),
        'late_steps', (select count(*) from private.flow_jobs j join public.tenants t on t.id = j.tenant_id
          where j.done_at is null and j.due_at < now() - interval '15 minutes'
            and t.status in ('trial', 'active')),
        'failed_flows', (select count(*) from public.flow_runs f
          where f.status = 'failed' and f.ended_at > now() - interval '7 days')));
  end if;

  if private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage') then
    v := v || jsonb_build_object('support', (
      select jsonb_build_object(
        'open', count(*) filter (where s.status in ('open', 'waiting')),
        'waiting', count(*) filter (where s.waiting_since is not null),
        'mine', count(*) filter (where s.waiting_since is not null and s.assignee_id = (select auth.uid())),
        'unassigned', count(*) filter (where s.status in ('open', 'waiting') and s.assignee_id is null),
        'oldest', min(s.waiting_since))
      from private.support_tickets s where s.status in ('open', 'waiting')));
  end if;
  return v;
end
$$;
