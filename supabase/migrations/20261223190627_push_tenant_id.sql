-- Push: the firm's permanent id next to its address. The address (slug) can change, so the app needs the id to find the
-- right firm. Added when the row is handed out, so pushes already in the queue carry it too.
create or replace function public.claim_push(p_limit int default 25)
returns table (id uuid, kind text, data jsonb, attempts int, tokens text[], tenant_slug text, run_id uuid, flow_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and t.status in ('trial', 'active')
    where o.status = 'pending' and o.channel = 'push' and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.template, coalesce(l.data, '{}') || jsonb_build_object('tenant_id', l.tenant_id), l.attempts,
    coalesce((select array_agg(pt.token) from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
      where e.id = private.try_uuid(l.recipient ->> 'employee_id')), '{}'),
    t.slug, l.run_id, coalesce(f.name, l.data ->> 'title')
  from leased l join public.tenants t on t.id = l.tenant_id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id;
end
$$;
