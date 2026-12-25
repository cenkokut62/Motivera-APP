-- HQ "Sistem izleme": run a scheduled job now, stop or start it, and mark its past failures as seen.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values ('hq.system.manage', 'system');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.system.manage' from public.hq_roles r where r.name = 'Yönetici';

-- Who did what; also what "seen" is read from.
create table private.job_actions (
  id uuid primary key default gen_random_uuid(),
  job text not null,
  action text not null check (action in ('run', 'pause', 'resume', 'ack')),
  actor_user_id uuid references auth.users (id) on delete set null,
  at timestamptz not null default clock_timestamp()
);
create index job_actions_job on private.job_actions (job, at desc);
alter table private.job_actions enable row level security;
revoke all on private.job_actions from public, anon, authenticated;

create or replace function private.hq_system()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.system.view') then
    raise exception 'hq.system.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'jobs', (
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last', greatest(r.last, a.ran), 'failed', coalesce(r.last_status = 'failed' and r.last_failed > coalesce(a.at, '-infinity'), false),
        'failures', coalesce(r.failures, 0), 'error', r.error, 'failed_at', r.last_failed,
        'late', coalesce(private.job_late(j.schedule, greatest(r.last, a.ran), now()), false)) order by j.jobname), '[]')
      from cron.job j
      -- Failures up to "seen" or a successful run by hand no longer count.
      left join (select x.job, max(x.at) at, max(x.at) filter (where x.action = 'run') ran
        from private.job_actions x where x.action in ('ack', 'run') group by x.job) a on a.job = j.jobname
      left join lateral (
        select max(d.start_time) last,
          (array_agg(d.status order by d.start_time desc nulls last))[1] last_status,
          max(d.start_time) filter (where d.status = 'failed') last_failed,
          count(*) filter (where d.status = 'failed' and d.start_time > now() - interval '24 hours'
            and d.start_time > coalesce(a.at, '-infinity')) failures,
          -- A kind, never the text: it may hold a value somebody typed.
          (array_agg(case
              when d.return_message = 'job startup timeout' then 'startup'
              when d.return_message ilike '%statement timeout%' then 'timeout'
              when d.return_message ilike '%deadlock%' or d.return_message ilike '%lock timeout%' then 'lock'
              else 'error' end order by d.start_time desc) filter (where d.status = 'failed'))[1] error
        from cron.job_run_details d where d.jobid = j.jobid
      ) r on true),
    'actions', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select h.job, h.action, h.at, p.full_name by_name from private.job_actions h
        left join public.user_profiles p on p.user_id = h.actor_user_id
        order by h.at desc limit 10) x),
    -- Never reported counts as late: these two always run.
    'workers', (
      select jsonb_agg(jsonb_build_object('name', w.name, 'schedule', w.schedule, 'last', r.last_run_at,
        'result', r.result, 'late', coalesce(private.job_late(w.schedule, r.last_run_at, now()), true)) order by w.name desc)
      from (values ('outbox', '* * * * *'), ('lifecycle', '0 * * * *')) w (name, schedule)
      left join private.worker_runs r on r.name = w.name),
    'lists', (
      select jsonb_agg(jsonb_build_object('source', s.source, 'checked', s.attempted_at, 'updated', s.updated_at,
        'items', s.items, 'error', s.error) order by s.source)
      from private.reference_sources s),
    'failed_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select o.tenant_id, t.name tenant_name, o.channel, o.template,
          case when o.last_error ~ '^[a-z_]{1,40}$' then o.last_error
            else coalesce('http_' || substring(o.last_error from 'HTTP (\d{3})'), 'other') end code,
          count(*) n, max(o.created_at) at
        from private.outbox o join public.tenants t on t.id = o.tenant_id
        where o.status = 'failed' and o.created_at > now() - interval '7 days'
        group by 1, 2, 3, 4, 5 order by at desc limit 50) x),
    -- As the senders pick them (webhook has none yet): a locked firm's messages wait on purpose, except support e-mails.
    'late_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select o.tenant_id, t.name tenant_name, o.channel, o.template, count(*) n, min(o.next_attempt_at) at
        from private.outbox o join public.tenants t on t.id = o.tenant_id
        where o.status = 'pending' and o.channel <> 'webhook' and o.next_attempt_at < now() - interval '15 minutes'
          and (t.status in ('trial', 'active')
            or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))
        group by 1, 2, 3, 4 order by at limit 50) x),
    'failed_flows', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select r.tenant_id, t.name tenant_name, f.name flow, count(*) n, max(r.ended_at) at
        from public.flow_runs r join public.tenants t on t.id = r.tenant_id
        join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where r.status = 'failed' and r.ended_at > now() - interval '7 days'
        group by 1, 2, 3 order by at desc limit 50) x),
    'late_steps', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select j.tenant_id, t.name tenant_name, f.name flow, count(*) n, min(j.due_at) at
        from private.flow_jobs j join public.tenants t on t.id = j.tenant_id
        join public.flow_runs r on r.id = j.run_id
        join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where j.done_at is null and j.due_at < now() - interval '15 minutes' and t.status in ('trial', 'active')
        group by 1, 2, 3 order by at limit 50) x),
    'database_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o));
end
$$;

-- p_action: run, pause, resume, ack. "outbox" and "lifecycle" are run by the API; here they are only noted.
create function private.hq_job_action(p_job text, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  j record;
  v_actor uuid := auth.uid();
  v_claims text := current_setting('request.jwt.claims', true);
begin
  if not private.hq_has_permission('hq.system.manage') then
    raise exception 'hq.system.manage required' using errcode = '42501';
  end if;
  select c.jobid, c.command into j from cron.job c where c.jobname = p_job;
  if j.jobid is null and not (p_job in ('outbox', 'lifecycle') and p_action = 'run') then
    raise exception 'unknown job' using errcode = '22023';
  end if;
  if p_action = 'run' and j.jobid is not null then
    -- As the scheduler runs it: with nobody signed in.
    perform set_config('request.jwt.claims', '', true);
    execute j.command;
    perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  elsif p_action in ('pause', 'resume') then
    perform cron.alter_job(j.jobid, active := p_action = 'resume');
  end if;
  insert into private.job_actions (job, action, actor_user_id) values (p_job, p_action, v_actor);
  insert into public.audit_log (actor_user_id, action, table_name, record_id, new_data)
  values (v_actor, 'update', 'system_job', p_job, jsonb_build_object('action', p_action));
end
$$;
create function public.hq_job_action(p_job text, p_action text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_job_action(p_job, p_action) $$;
-- A job may take longer than a request normally may (PostgREST applies this setting to the call).
alter function public.hq_job_action(text, text) set statement_timeout = '60s';
revoke all on function private.hq_job_action(text, text), public.hq_job_action(text, text) from public, anon;
grant execute on function private.hq_job_action(text, text), public.hq_job_action(text, text) to authenticated;
