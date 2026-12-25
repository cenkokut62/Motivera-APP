-- Open sessions and remote sign-out (doc §22.3): every person sees their own sign-ins and can end them. A session is a
-- row in auth.sessions; deleting it ends the refresh token. shortcut: an access token already handed out works until it
-- expires (at most an hour); check session_id in the permission functions if that window has to close.

-- Which sign-in a device's push token came with. Null: registered before this migration.
alter table private.push_tokens add column session_id uuid;

create or replace function private.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.push_tokens (token, user_id, platform, session_id)
  values (p_token, (select auth.uid()), p_platform, private.try_uuid((select auth.jwt() ->> 'session_id')))
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform,
    session_id = excluded.session_id, updated_at = now();
end
$$;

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
      where e.id = private.try_uuid(l.recipient ->> 'employee_id')
        -- A phone signed out from somewhere else gets nothing until it signs in again.
        and (pt.session_id is null or exists (select 1 from auth.sessions s where s.id = pt.session_id))), '{}'),
    t.slug, l.run_id, coalesce(f.name, l.data ->> 'title')
  from leased l join public.tenants t on t.id = l.tenant_id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id;
end
$$;

create function private.my_sessions()
returns table (id uuid, created_at timestamptz, last_seen_at timestamptz, user_agent text, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  -- refreshed_at has no time zone and is UTC.
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at), s.user_agent,
    s.id is not distinct from private.try_uuid((select auth.jwt() ->> 'session_id'))
  from auth.sessions s
  where s.user_id = (select auth.uid()) and (s.not_after is null or s.not_after > now())
  order by 5 desc, 3 desc
$$;
create function public.my_sessions()
returns table (id uuid, created_at timestamptz, last_seen_at timestamptz, user_agent text, is_current boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_sessions() $$;

-- p_session_id null: every session but this one. Returns how many were ended.
create function private.end_sessions(p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current uuid := private.try_uuid((select auth.jwt() ->> 'session_id'));
  v_count integer;
begin
  if (select auth.uid()) is null or v_current is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from auth.sessions s where s.user_id = (select auth.uid()) and s.id <> v_current
    and (p_session_id is null or s.id = p_session_id);
  get diagnostics v_count = row_count;
  if p_session_id is null then
    -- Also the tokens of unknown origin; this device registers again at its next start.
    delete from private.push_tokens where user_id = (select auth.uid()) and session_id is distinct from v_current;
  end if;
  return v_count;
end
$$;
create function public.end_session(p_session_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select case when p_session_id is null then false else private.end_sessions(p_session_id) > 0 end $$;
create function public.end_other_sessions()
returns integer language sql security invoker set search_path = ''
as $$ select private.end_sessions(null) $$;

revoke all on function private.my_sessions(), public.my_sessions(), private.end_sessions(uuid), public.end_session(uuid),
  public.end_other_sessions() from public, anon;
grant execute on function private.my_sessions(), public.my_sessions(), private.end_sessions(uuid), public.end_session(uuid),
  public.end_other_sessions() to authenticated;
