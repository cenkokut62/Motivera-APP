-- HQ start page: what needs attention, the firms, the income and whether the background work runs (doc §18).
-- Each part comes only to someone who may open the page behind it. Counts and firm names, no personal data.
create function private.hq_overview()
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
          'created_at', r.created_at, 'setup_done', r.done) order by r.created_at desc), '[]')
        from (
          select t.id, t.name, t.status, t.created_at,
            (select count(*) filter (where st.done) from private.setup_state(t.id) st) done
          from public.tenants t where t.status <> 'anonymized'
          order by t.created_at desc limit 5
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

create function public.hq_overview()
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.hq_overview() $$;

revoke all on function private.hq_overview(), public.hq_overview() from public, anon;
grant execute on function private.hq_overview(), public.hq_overview() to authenticated;
