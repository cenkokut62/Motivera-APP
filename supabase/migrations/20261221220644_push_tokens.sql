-- Expo Push (Faz 3, doc §12/§13): the server side. The mobile app registers its Expo push token after sign-in and
-- removes it on sign-out; every in-app notification of a person with a token also queues one push (outbox channel
-- 'push'), which the BFF sends through Expo's push API.
-- * private.push_tokens: one row per device token (token is unique; signing in on a device with another account moves it).
--   Not readable from the client; register/remove go through RPCs that act only on the caller's own rows.
-- * Trigger on notifications: queues the push only when the person has a token. The push text is built by the
--   BFF from the notification kind and carries no requester name or form value (lock-screen privacy, CLAUDE.md rule 10).
-- * claim_push / drop_push_token: service_role only (BFF). Tokens Expo reports as DeviceNotRegistered are dropped.

create table private.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index push_tokens_user on private.push_tokens (user_id);
alter table private.push_tokens enable row level security;

create function private.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.push_tokens (token, user_id, platform)
  values (p_token, (select auth.uid()), p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end
$$;

create function private.remove_push_token(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.push_tokens where token = p_token and user_id = (select auth.uid())
$$;

create function public.register_push_token(p_token text, p_platform text)
returns void language sql security invoker set search_path = ''
as $$ select private.register_push_token(p_token, p_platform) $$;

create function public.remove_push_token(p_token text)
returns void language sql security invoker set search_path = ''
as $$ select private.remove_push_token(p_token) $$;

revoke all on function private.register_push_token(text, text), private.remove_push_token(text),
  public.register_push_token(text, text), public.remove_push_token(text) from public, anon, authenticated;
grant execute on function private.register_push_token(text, text), private.remove_push_token(text),
  public.register_push_token(text, text), public.remove_push_token(text) to authenticated;

-- A notification becomes a push when its person has a device token.
create function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
    where e.id = new.employee_id) then
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (new.tenant_id, new.run_id, 'push:' || new.id, 'push', new.kind,
      jsonb_build_object('employee_id', new.employee_id),
      jsonb_build_object('decision', new.data -> 'decision'))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;
create trigger notifications_queue_push after insert on public.notifications
  for each row execute function private.queue_push();

-- Due pushes, leased for ten minutes like claim_outbox. tokens may be empty (the person signed out meanwhile).
create function public.claim_push(p_limit int default 25)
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
  select l.id, l.template, l.data, l.attempts,
    coalesce((select array_agg(pt.token) from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
      where e.id = private.try_uuid(l.recipient ->> 'employee_id')), '{}'),
    t.slug, l.run_id, f.name
  from leased l join public.tenants t on t.id = l.tenant_id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id;
end
$$;

create function public.drop_push_token(p_token text)
returns void
language sql
security definer
set search_path = ''
as $$ delete from private.push_tokens where token = p_token $$;

revoke all on function public.claim_push(int), public.drop_push_token(text) from public, anon, authenticated;
grant execute on function public.claim_push(int), public.drop_push_token(text) to service_role;

-- Old pushes nobody sent (app never opened, tenant locked) do not pile up.
select cron.schedule('push-outbox-cleanup', '17 3 * * *',
  $$delete from private.outbox where channel = 'push' and created_at < now() - interval '7 days'$$);
