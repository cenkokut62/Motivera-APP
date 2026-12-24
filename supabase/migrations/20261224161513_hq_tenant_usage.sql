-- HQ firm page: usage, quota and trouble of one firm; health of every firm (doc §18, decision 2026-12-24).
-- * private.tenant_health is the only place with the thresholds: 7 days unused is "watch", 14 days "risk".
-- * "Used" now also counts opening the panel or the app (sign-in sessions), not only changes and requests.
-- * Counts only: no names, and for payroll, discipline and health data only whether the module is used at all.

-- Everybody with an account at the firm: panel members and staff who did not leave.
create function private.tenant_people(p_tenant_id uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id
  union
  select e.user_id from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id is not null and e.status <> 'left'
$$;

-- A session is refreshed while the panel or the app is open; signing out deletes it, the sign-in time stays.
create function private.user_last_seen(p_user_id uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select greatest((select u.last_sign_in_at from auth.users u where u.id = p_user_id),
    (select max(greatest(s.created_at, s.refreshed_at at time zone 'UTC')) from auth.sessions s where s.user_id = p_user_id))
$$;

create function private.tenant_last_activity(p_tenant_id uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select greatest(
    (select max(private.user_last_seen(p.id)) from private.tenant_people(p_tenant_id) p (id)),
    -- HQ, support visits and the system do not count.
    (select l.created_at from public.audit_log l
      where l.tenant_id = p_tenant_id and l.support_session_id is null and exists (
        select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = l.actor_user_id)
      order by l.created_at desc limit 1),
    (select r.started_at from public.flow_runs r
      where r.tenant_id = p_tenant_id and r.started_by is not null order by r.started_at desc limit 1))
$$;

-- { level: good | watch | risk | null, reasons: [keys, worst first], last_activity_at }. Labels: packages/shared tenant-list.ts.
create function private.tenant_health(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.tenants;
  s public.tenant_subscriptions;
  v_risk text[] := '{}';
  v_watch text[] := '{}';
  v_last timestamptz;
  v_idle interval;
begin
  select * into t from public.tenants x where x.id = p_tenant_id;
  if t.id is null or t.status = 'anonymized' then
    return jsonb_build_object('level', null, 'reasons', '[]'::jsonb, 'last_activity_at', null);
  end if;
  v_last := private.tenant_last_activity(t.id);
  if t.status in ('locked', 'anonymization_ready') then
    return jsonb_build_object('level', 'risk', 'reasons', jsonb_build_array('locked'), 'last_activity_at', v_last);
  end if;

  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id;
  if s.status = 'past_due' then v_risk := v_risk || 'past_due'::text; end if;
  if s.status in ('active', 'trialing', 'past_due') and s.cancel_at_period_end then
    v_risk := v_risk || 'canceling'::text;
  end if;
  -- A firm nobody used yet is idle since it signed up.
  v_idle := now() - coalesce(v_last, t.created_at);
  if v_idle >= interval '14 days' then v_risk := v_risk || 'idle_14'::text;
  elsif v_idle >= interval '7 days' then v_watch := v_watch || 'idle_7'::text;
  end if;
  if t.status = 'trial' and t.trial_ends_at < now() + interval '7 days' then v_watch := v_watch || 'trial_ending'::text; end if;
  if t.created_at < now() - interval '7 days'
    and exists (select 1 from private.setup_state(t.id) x where not x.done) then
    v_watch := v_watch || 'setup_open'::text;
  end if;
  -- As hq_system counts them.
  if exists (select 1 from public.flow_runs f where f.tenant_id = t.id and f.status = 'failed' and f.ended_at > now() - interval '7 days')
    or exists (select 1 from private.flow_jobs j where j.tenant_id = t.id and j.done_at is null and j.due_at < now() - interval '15 minutes') then
    v_watch := v_watch || 'flows_stuck'::text;
  end if;
  if exists (select 1 from private.outbox o where o.tenant_id = t.id and (
    o.status = 'failed' and o.created_at > now() - interval '7 days'
    or o.status = 'pending' and o.channel <> 'webhook' and o.next_attempt_at < now() - interval '15 minutes')) then
    v_watch := v_watch || 'messages_stuck'::text;
  end if;
  return jsonb_build_object(
    'level', case when v_risk <> '{}' then 'risk' when v_watch <> '{}' then 'watch' else 'good' end,
    'reasons', to_jsonb(v_risk || v_watch), 'last_activity_at', v_last);
end
$$;

-- Unchanged but for health and the wider last_activity_at.
create or replace function private.hq_tenants(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_support boolean := private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage');
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status,
      'trial_ends_at', t.trial_ends_at, 'created_at', t.created_at,
      'owner_name', coalesce(nullif(o.full_name, ''), o.email), 'owner_email', o.email,
      'email_domain', g.email_domain, 'personal_email', coalesce(g.is_personal_email, false),
      'employee_range', g.employee_range,
      -- The firm keeps its sector current in the profile; the signup answer is the fallback.
      'sector', coalesce(f.sector, g.sector), 'logo_path', f.logo_path,
      'members', (select count(*) from public.tenant_members m where m.tenant_id = t.id),
      'employees', (select count(*) from public.employees e where e.tenant_id = t.id and e.status <> 'left'),
      'setup_done', st.done, 'setup_total', st.total, 'setup_hidden', t.setup_hidden_at is not null,
      'plan_id', p.id, 'plan', p.name, 'subscription', s.status,
      -- As hq_overview counts it: today's package price, a year as twelve months.
      'monthly', case when s.status in ('active', 'past_due') then
        round(s.seats * case s.billing_interval when 'year' then p.yearly_price / 12.0 else p.monthly_price end) end,
      'last_activity_at', h.v -> 'last_activity_at', 'health', h.v -> 'level', 'health_reasons', h.v -> 'reasons',
      'open_tickets', case when v_support then (select count(*) from private.support_tickets k
        where k.tenant_id = t.id and k.status in ('open', 'waiting')) end
    ) order by t.created_at desc), '[]')
    from public.tenants t
    left join public.user_profiles o on o.user_id = t.owner_user_id
    left join public.tenant_signups g on g.tenant_id = t.id
    left join public.tenant_profiles f on f.tenant_id = t.id
    left join public.tenant_subscriptions s on s.tenant_id = t.id
    left join public.plans p on p.id = s.plan_id
    cross join lateral (select count(*) filter (where x.done) as done, count(*) as total
      from private.setup_state(t.id) x) st
    cross join lateral (select private.tenant_health(t.id) as v) h
    where p_tenant_id is null or t.id = p_tenant_id);
end
$$;

-- The size without the permission check, for the owner's and HQ's functions.
create function private.tenant_storage_bytes(p_tenant_id uuid)
returns bigint
language sql stable security definer set search_path = ''
as $$
  -- Every path starts with the tenant id. A range instead of split_part, for the index; "0" follows "/".
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id in ('avatars', 'chat-files', 'documents', 'library', 'logos', 'request-files')
    and o.name collate "C" >= p_tenant_id || '/' and o.name collate "C" < p_tenant_id || '0'
$$;

create or replace function private.tenant_storage(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'used_bytes', private.tenant_storage_bytes(p_tenant_id),
    'limit_gb', (select p.storage_gb from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
      where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')));
end
$$;

create function private.hq_tenant_usage(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_from timestamptz := (v_today - 29)::timestamp at time zone 'Europe/Istanbul';
  v_month timestamptz := date_trunc('month', now() at time zone 'Europe/Istanbul') at time zone 'Europe/Istanbul';
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id) then
    return null;
  end if;
  return jsonb_build_object(
    'people', (
      select jsonb_build_object(
        'employees', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'),
        'accounts', count(*),
        'seen', count(*) filter (where p.seen >= v_from),
        'panel', count(*) filter (where p.panel),
        'panel_seen', count(*) filter (where p.panel and p.seen >= v_from),
        'app', count(*) filter (where p.app))
      from (
        select private.user_last_seen(x.id) seen,
          exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = x.id) panel,
          exists (select 1 from private.push_tokens k where k.user_id = x.id) app
        from private.tenant_people(p_tenant_id) x (id)) p),
    -- One save counts once, however many rows it wrote; an Excel import is one, too.
    'days', (
      select jsonb_agg(jsonb_build_object('day', d.day, 'n', coalesce(a.n, 0)) order by d.day)
      from (select (v_today - g)::date as day from generate_series(0, 29) g) d
      left join (
        select (x.at at time zone 'Europe/Istanbul')::date as day, count(*) n from (
          select distinct l.actor_user_id, l.created_at as at from public.audit_log l
          where l.tenant_id = p_tenant_id and l.created_at >= v_from and l.support_session_id is null
            and exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = l.actor_user_id)
          union all
          select r.started_by, r.started_at from public.flow_runs r
          where r.tenant_id = p_tenant_id and r.started_at >= v_from and r.started_by is not null) x
        group by 1) a on a.day = d.day),
    -- n and recent are null where a number would say something about people's private data.
    'modules', (
      select jsonb_agg(jsonb_build_object('key', f.key, 'open', private.tenant_has_feature(p_tenant_id, f.key),
        'used', coalesce(u.used, u.n > 0, false), 'n', u.n, 'recent', u.recent) order by f.pos)
      from unnest(private.all_features()) with ordinality f (key, pos)
      left join (
        select private.flow_feature(v.flow_id) as key, count(*) n, count(*) filter (where r.started_at >= v_from) recent, null::boolean used
          from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where r.tenant_id = p_tenant_id group by 1
        union all
        select 'hr_documents', count(*), count(*) filter (where x.created_at >= v_from), null
          from public.employee_documents x where x.tenant_id = p_tenant_id
        union all
        select 'hr_checklists', count(*), count(*) filter (where x.started_at >= v_from), null
          from public.checklist_runs x where x.tenant_id = p_tenant_id
        union all
        select 'hr_fields', count(*), count(*) filter (where x.created_at >= v_from), null
          from public.custom_fields x where x.tenant_id = p_tenant_id
        union all
        select 'announcements', count(*), count(*) filter (where x.published_at >= v_from), null
          from public.announcements x where x.tenant_id = p_tenant_id and x.published_at is not null
        union all
        select 'chat', count(*), count(*) filter (where x.created_at >= v_from), null
          from private.chat_messages x where x.tenant_id = p_tenant_id and x.event is null
        union all
        select 'documents', count(*), count(*) filter (where x.created_at >= v_from), null
          from public.company_documents x where x.tenant_id = p_tenant_id
        union all
        select 'assets', count(*), count(*) filter (where x.created_at >= v_from), null
          from public.assets x where x.tenant_id = p_tenant_id
        union all
        select 'reports', count(*), count(*) filter (where x.created_at >= v_from), null
          from public.saved_reports x where x.tenant_id = p_tenant_id
        union all
        select 'hr_payroll', null, null, exists (select 1 from private.employee_salaries x where x.tenant_id = p_tenant_id)
          or exists (select 1 from private.employee_secure x where x.tenant_id = p_tenant_id)
        union all
        select 'hr_discipline', null, null, exists (select 1 from public.employee_discipline x where x.tenant_id = p_tenant_id)
        union all
        select 'hr_special', null, null, exists (select 1 from private.employee_special x where x.tenant_id = p_tenant_id)
      ) u on u.key = f.key),
    -- Limits are null without a package or when the package has none; nothing stops a firm at its limit yet.
    'quota', (
      select jsonb_build_object(
        'storage_bytes', private.tenant_storage_bytes(p_tenant_id), 'storage_gb', max(p.storage_gb),
        'flows', (select count(distinct v.flow_id) from public.flow_versions v
          where v.tenant_id = p_tenant_id and v.status = 'published'), 'flow_limit', max(p.flow_limit),
        'sms', (select count(*) from private.outbox o where o.tenant_id = p_tenant_id and o.channel = 'sms'
          and o.status = 'sent' and o.created_at >= v_month), 'sms_limit', max(p.sms_per_month))
      from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
      where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')),
    -- The same rules as hq_system, for one firm.
    'failed_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select o.channel, o.template,
          case when o.last_error ~ '^[a-z_]{1,40}$' then o.last_error
            else coalesce('http_' || substring(o.last_error from 'HTTP (\d{3})'), 'other') end code,
          count(*) n, max(o.created_at) at
        from private.outbox o
        where o.tenant_id = p_tenant_id and o.status = 'failed' and o.created_at > now() - interval '7 days'
        group by 1, 2, 3 order by at desc limit 20) x),
    'late_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select o.channel, o.template, count(*) n, min(o.next_attempt_at) at
        from private.outbox o join public.tenants t on t.id = o.tenant_id
        where o.tenant_id = p_tenant_id and o.status = 'pending' and o.channel <> 'webhook'
          and o.next_attempt_at < now() - interval '15 minutes'
          and (t.status in ('trial', 'active')
            or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))
        group by 1, 2 order by at limit 20) x),
    'failed_flows', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select f.name flow, count(*) n, max(r.ended_at) at
        from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where r.tenant_id = p_tenant_id and r.status = 'failed' and r.ended_at > now() - interval '7 days'
        group by 1 order by at desc limit 20) x),
    'late_steps', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select f.name flow, count(*) n, min(j.due_at) at
        from private.flow_jobs j join public.tenants t on t.id = j.tenant_id join public.flow_runs r on r.id = j.run_id
        join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where j.tenant_id = p_tenant_id and j.done_at is null and j.due_at < now() - interval '15 minutes'
          and t.status in ('trial', 'active')
        group by 1 order by at limit 20) x));
end
$$;

create function public.hq_tenant_usage(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_usage(p_tenant_id) $$;

revoke all on function private.tenant_people(uuid), private.user_last_seen(uuid), private.tenant_last_activity(uuid),
  private.tenant_health(uuid), private.tenant_storage_bytes(uuid),
  private.hq_tenant_usage(uuid), public.hq_tenant_usage(uuid) from public, anon, authenticated;
grant execute on function private.hq_tenant_usage(uuid), public.hq_tenant_usage(uuid) to authenticated;
