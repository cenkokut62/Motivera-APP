-- HQ "Sistem izleme" (doc §18, §19): do the scheduled jobs run, and what got stuck.
-- * pg_cron keeps its own history; the two jobs Hostinger calls in the API report every finished run here.
-- * Counts, firm names and short codes. Error texts may hold a value somebody typed, so they are never returned.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.system.view', 'system');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.system.view' from public.hq_roles r where r.name = 'Yönetici';

create table private.worker_runs (
  name text primary key check (name in ('outbox', 'lifecycle')),
  last_run_at timestamptz not null,
  -- Counts of that run, no personal data.
  result jsonb not null
);
alter table private.worker_runs enable row level security;
revoke all on private.worker_runs from public, anon, authenticated;

create function public.worker_ran(p_name text, p_result jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into private.worker_runs (name, last_run_at, result) values (p_name, now(), p_result)
  on conflict (name) do update set last_run_at = excluded.last_run_at, result = excluded.result
$$;
revoke all on function public.worker_ran(text, jsonb) from public, anon, authenticated;
grant execute on function public.worker_ran(text, jsonb) to service_role;

-- Late: a quarter of an hour past the moment the next run was due. Null when it never ran or the schedule is
-- of a kind no job uses yet (weekly, lists).
create function private.job_late(p_schedule text, p_last timestamptz, p_now timestamptz)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_last < p_now - make_interval(mins => 15 + case
    when p_schedule = '* * * * *' then 1
    when p_schedule ~ '^\*/\d+ \* \* \* \*$' then substring(p_schedule from '^\*/(\d+)')::int
    when p_schedule ~ '^\d+ \* \* \* \*$' then 60
    when p_schedule ~ '^\d+ \d+ \* \* \*$' then 1440
  end)
$$;
revoke all on function private.job_late(text, timestamptz, timestamptz) from public, anon, authenticated;

create function private.hq_system()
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
        'last', r.last, 'failed', coalesce(r.last_status = 'failed', false), 'failures', coalesce(r.failures, 0),
        'late', coalesce(private.job_late(j.schedule, r.last, now()), false)) order by j.jobname), '[]')
      from cron.job j
      left join (
        select d.jobid, max(d.start_time) last,
          (array_agg(d.status order by d.start_time desc nulls last))[1] last_status,
          count(*) filter (where d.status = 'failed' and d.start_time > now() - interval '24 hours') failures
        from cron.job_run_details d group by d.jobid
      ) r on r.jobid = j.jobid),
    -- Never reported counts as late: these two always run.
    'workers', (
      select jsonb_agg(jsonb_build_object('name', w.name, 'schedule', w.schedule, 'last', r.last_run_at,
        'result', r.result, 'late', coalesce(private.job_late(w.schedule, r.last_run_at, now()), true)) order by w.name desc)
      from (values ('outbox', '* * * * *'), ('lifecycle', '0 * * * *')) w (name, schedule)
      left join private.worker_runs r on r.name = w.name),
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

create function public.hq_system()
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.hq_system() $$;

revoke all on function private.hq_system(), public.hq_system() from public, anon;
grant execute on function private.hq_system(), public.hq_system() to authenticated;

-- pg_cron never clears its own history: over 4,000 rows a day.
select cron.schedule('cron-history-cleanup', '50 2 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '14 days'$$);
