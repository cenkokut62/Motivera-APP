-- HQ security screen (doc §16, decisions 2026-12-25): security events, IP / phone / firm blocks and alert e-mails.
-- * Events are counted per minute, kind, IP (and phone for SMS codes), kept 90 days. No e-mail address is stored.
-- * IP and phone blocks are applied by the BFF. A firm block is the existing "locked" status, held until lifted.
--   shortcut: calls that go to Supabase directly are not stopped by an IP or phone block.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.security.manage', 'security');
-- sync:hq-permissions:end

insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.security.manage' from public.hq_roles r where r.name = 'Yönetici';

create table private.security_events (
  kind text not null check (kind in ('login_failed', 'login_locked', 'rate_limited', 'sms_code', 'blocked')),
  ip inet,
  phone text check (length(phone) <= 20),
  path text not null default '' check (length(path) <= 100),
  bucket timestamptz not null default date_trunc('minute', now()),
  hits int not null check (hits > 0),
  constraint security_events_once unique nulls not distinct (kind, ip, phone, path, bucket)
);
create index security_events_bucket on private.security_events (bucket desc);
alter table private.security_events enable row level security;

create table private.security_blocks (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ip', 'phone', 'tenant')),
  -- An address as inet writes it, a +90… number, or a firm id.
  value text not null,
  reason text not null check (length(btrim(reason)) between 3 and 500),
  -- null: until lifted.
  until timestamptz,
  -- Firm blocks: the status to go back to.
  previous_status public.tenant_status,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  lifted_at timestamptz,
  lifted_by uuid references auth.users (id) on delete set null
);
create unique index security_blocks_open on private.security_blocks (kind, value) where lifted_at is null;
alter table private.security_blocks enable row level security;
create trigger audit_security_blocks after insert or update or delete on private.security_blocks
  for each row execute function private.write_audit_log_redacted();

create table private.security_thresholds (
  kind text primary key check (kind in ('login_failed', 'login_locked', 'rate_limited', 'sms_code')),
  hits int not null check (hits between 1 and 100000),
  minutes int not null check (minutes between 1 and 1440),
  enabled boolean not null default true,
  alerted_at timestamptz
);
alter table private.security_thresholds enable row level security;
insert into private.security_thresholds (kind, hits, minutes) values
  ('login_failed', 30, 10), ('login_locked', 20, 60), ('rate_limited', 50, 10), ('sms_code', 20, 10);

------------------------------------------------------------------------------
-- Firm blocks: the lock stays whatever else moves the status (subscription, trial).
------------------------------------------------------------------------------
create function private.hold_blocked_tenant()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status in ('trial', 'active') and exists (select 1 from private.security_blocks b
    where b.kind = 'tenant' and b.value = new.id::text and b.lifted_at is null) then
    if (select auth.uid()) is not null then
      raise exception 'firm is under a security block, lift it first' using errcode = '22023';
    end if;
    update private.security_blocks set previous_status = new.status
    where kind = 'tenant' and value = new.id::text and lifted_at is null;
    new.status := 'locked';
  end if;
  return new;
end
$$;
create trigger hold_blocked_tenant before update of status on public.tenants
  for each row execute function private.hold_blocked_tenant();

-- A subscription that ends while the firm is blocked moves nothing (locked already), so lifting must not reopen it.
create function private.note_blocked_subscription()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status in ('canceled', 'unpaid', 'incomplete_expired') then
    update private.security_blocks set previous_status = 'locked'
    where kind = 'tenant' and value = new.tenant_id::text and lifted_at is null;
  end if;
  return null;
end
$$;
create trigger note_blocked_subscription after insert or update of status on public.tenant_subscriptions
  for each row execute function private.note_blocked_subscription();

-- A blocked firm does not count down to anonymization and gets no "pay to open" reminders.
create or replace function private.locked_since(p_tenant_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(e.created_at) from public.tenant_lifecycle_events e
  where e.tenant_id = p_tenant_id and e.to_status = 'locked' and e.event = 'status'
    and not exists (select 1 from private.security_blocks b
      where b.kind = 'tenant' and b.value = p_tenant_id::text and b.lifted_at is null)
$$;

-- For the BFF: no checkout while blocked.
create function public.tenant_blocked(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.security_blocks b
    where b.kind = 'tenant' and b.value = p_tenant_id::text and b.lifted_at is null)
$$;

create function private.lift_security_block(p_id uuid, p_actor uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v private.security_blocks;
  v_status public.tenant_status;
begin
  update private.security_blocks set lifted_at = now(), lifted_by = p_actor
  where id = p_id and lifted_at is null returning * into v;
  if v.id is null or v.kind <> 'tenant' or v.previous_status is null then
    return;
  end if;
  select status into v_status from public.tenants where id = v.value::uuid for update;
  if v_status = 'locked' and v.previous_status = 'locked' then
    -- It stays locked, and the 30 days before anonymization start over: no reminder went out during the block.
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (v.value::uuid, p_actor, 'locked', 'locked', 'Güvenlik engeli kalktı');
  elsif v_status = 'locked' then
    update public.tenants set status = v.previous_status where id = v.value::uuid;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (v.value::uuid, p_actor, 'locked', v.previous_status, 'Güvenlik engeli kalktı');
  end if;
end
$$;

-- Every five minutes: timed blocks end, old events go.
create function private.security_housekeeping()
returns void
language plpgsql security definer set search_path = ''
as $$
declare r record;
begin
  for r in select id from private.security_blocks where lifted_at is null and until <= now() loop
    perform private.lift_security_block(r.id, null);
  end loop;
  delete from private.security_events where bucket < now() - interval '90 days';
  -- A lifted address or number goes with the events; firm blocks hold no personal data.
  delete from private.security_blocks where kind <> 'tenant' and lifted_at < now() - interval '90 days';
end
$$;
select cron.schedule('security-housekeeping', '*/5 * * * *', 'select private.security_housekeeping()');

------------------------------------------------------------------------------
-- For the BFF
------------------------------------------------------------------------------
-- Addresses and numbers to turn away now.
create function public.security_blocklist()
returns table (kind text, value text)
language sql stable security definer set search_path = ''
as $$
  select b.kind, b.value from private.security_blocks b
  where b.kind in ('ip', 'phone') and b.lifted_at is null and (b.until is null or b.until > now())
$$;

-- p_rows: [{kind, ip, phone, path, hits}], counted by the BFF for a few seconds. Returns the alerts to send:
-- a threshold crossed, at most one an hour for each kind.
create function public.record_security_events(p_rows jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_emails jsonb;
  v_alerts jsonb := '[]';
  t record;
  v_hits bigint;
begin
  insert into private.security_events as e (kind, ip, phone, path, hits)
  select r.kind, case when pg_input_is_valid(r.ip, 'inet') then r.ip::inet end, r.phone, coalesce(r.path, ''), sum(r.hits)
  from jsonb_to_recordset(p_rows) as r(kind text, ip text, phone text, path text, hits int)
  group by 1, 2, 3, 4
  on conflict on constraint security_events_once do update set hits = e.hits + excluded.hits;

  for t in select * from private.security_thresholds s
    where s.enabled and (s.alerted_at is null or s.alerted_at < now() - interval '1 hour') for update skip locked loop
    select sum(e.hits) into v_hits from private.security_events e
    where e.kind = t.kind and e.bucket >= date_trunc('minute', now() - make_interval(mins => t.minutes));
    if v_hits >= t.hits then
      update private.security_thresholds set alerted_at = now() where kind = t.kind;
      v_alerts := v_alerts || jsonb_build_object('kind', t.kind, 'hits', v_hits, 'minutes', t.minutes);
    end if;
  end loop;

  if v_alerts = '[]' then
    return jsonb_build_object('alerts', v_alerts, 'emails', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(distinct u.email), '[]') into v_emails
  from public.hq_role_assignments a
  join public.hq_role_permissions p on p.role_id = a.role_id and p.permission_key = 'hq.security.manage'
  join auth.users u on u.id = a.user_id and u.email is not null;
  return jsonb_build_object('alerts', v_alerts, 'emails', v_emails);
end
$$;

------------------------------------------------------------------------------
-- For HQ
------------------------------------------------------------------------------
create function private.check_hq_security()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.security.manage') then
    raise exception 'hq.security.manage required' using errcode = '42501';
  end if;
end
$$;

create function private.hq_security()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.check_hq_security();
  return jsonb_build_object(
    'totals', (select coalesce(jsonb_object_agg(x.kind, x.hits), '{}') from (
      select e.kind, sum(e.hits) as hits from private.security_events e
      where e.bucket > now() - interval '24 hours' group by e.kind) x),
    'events', (select coalesce(jsonb_agg(x order by x.at desc), '[]') from (
      select e.kind, host(e.ip) as ip, e.phone, e.path, e.bucket as at, e.hits
      from private.security_events e order by e.bucket desc limit 200) x),
    'blocks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'kind', b.kind, 'value', b.value,
        'name', case when b.kind = 'tenant' then (select t.name from public.tenants t where t.id::text = b.value) end,
        'reason', b.reason, 'until', b.until, 'created_at', b.created_at,
        'by', private.support_hq_name(b.created_by)) order by b.created_at desc), '[]')
      from private.security_blocks b where b.lifted_at is null and (b.until is null or b.until > now())),
    'thresholds', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'hits', s.hits, 'minutes', s.minutes,
        'enabled', s.enabled) order by s.kind) from private.security_thresholds s),
    'firms', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name), '[]')
      from public.tenants t where t.status <> 'anonymized'));
end
$$;

-- p_days null: until lifted.
create function private.hq_security_block(p_kind text, p_value text, p_reason text, p_days int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_value text := btrim(p_value);
  v_status public.tenant_status;
  v_old uuid;
begin
  perform private.check_hq_security();
  if p_days is not null and p_days not between 1 and 365 then
    raise exception 'bad duration' using errcode = '22023';
  end if;
  if p_kind = 'ip' then
    -- One address, not a range.
    if not pg_input_is_valid(v_value, 'inet') or position('/' in v_value) > 0 then
      raise exception 'not an address' using errcode = '22023';
    end if;
    v_value := host(v_value::inet);
  elsif p_kind = 'phone' then
    if v_value !~ '^\+[1-9][0-9]{7,14}$' then
      raise exception 'not a phone number' using errcode = '22023';
    end if;
  elsif p_kind = 'tenant' then
    select t.status into v_status from public.tenants t
    where t.id = private.try_uuid(v_value) and t.status <> 'anonymized' for update;
    if v_status is null then
      raise exception 'unknown firm' using errcode = '22023';
    end if;
  else
    raise exception 'unknown kind' using errcode = '22023';
  end if;

  -- A block that ran out but is not yet cleared makes way.
  select b.id into v_old from private.security_blocks b
  where b.kind = p_kind and b.value = v_value and b.lifted_at is null and b.until <= now();
  if v_old is not null then
    perform private.lift_security_block(v_old, null);
    if p_kind = 'tenant' then
      select t.status into v_status from public.tenants t where t.id = v_value::uuid;
    end if;
  end if;
  if exists (select 1 from private.security_blocks b where b.kind = p_kind and b.value = v_value and b.lifted_at is null) then
    raise exception 'already blocked' using errcode = '23505';
  end if;

  if p_kind = 'tenant' and v_status in ('trial', 'active') then
    update public.tenants set status = 'locked' where id = v_value::uuid;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (v_value::uuid, (select auth.uid()), v_status, 'locked', 'Güvenlik engeli: ' || btrim(p_reason));
  end if;
  insert into private.security_blocks (kind, value, reason, until, previous_status)
  values (p_kind, v_value, btrim(p_reason), now() + make_interval(days => p_days), v_status);
end
$$;

create function private.hq_security_unblock(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.check_hq_security();
  perform private.lift_security_block(p_id, (select auth.uid()));
end
$$;

create function private.hq_security_threshold(p_kind text, p_hits int, p_minutes int, p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.check_hq_security();
  update private.security_thresholds set hits = p_hits, minutes = p_minutes, enabled = p_enabled where kind = p_kind;
end
$$;

create function public.hq_security()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_security() $$;
create function public.hq_security_block(p_kind text, p_value text, p_reason text, p_days int default null)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_security_block(p_kind, p_value, p_reason, p_days) $$;
create function public.hq_security_unblock(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_security_unblock(p_id) $$;
create function public.hq_security_threshold(p_kind text, p_hits int, p_minutes int, p_enabled boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_security_threshold(p_kind, p_hits, p_minutes, p_enabled) $$;

revoke all on function private.hold_blocked_tenant(), private.note_blocked_subscription(), private.lift_security_block(uuid, uuid),
  private.security_housekeeping(), private.check_hq_security(), private.hq_security(),
  private.hq_security_block(text, text, text, int), private.hq_security_unblock(uuid),
  private.hq_security_threshold(text, int, int, boolean), public.hq_security(),
  public.hq_security_block(text, text, text, int), public.hq_security_unblock(uuid),
  public.hq_security_threshold(text, int, int, boolean), public.tenant_blocked(uuid), public.security_blocklist(),
  public.record_security_events(jsonb) from public, anon, authenticated;
grant execute on function private.hq_security(), private.hq_security_block(text, text, text, int),
  private.hq_security_unblock(uuid), private.hq_security_threshold(text, int, int, boolean), public.hq_security(),
  public.hq_security_block(text, text, text, int), public.hq_security_unblock(uuid),
  public.hq_security_threshold(text, int, int, boolean) to authenticated;
grant execute on function public.tenant_blocked(uuid), public.security_blocklist(), public.record_security_events(jsonb)
  to service_role;
