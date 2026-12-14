-- HQ tenants (PR 1.5, doc §14.3, §18 "Firmalar"): tenant list for HQ and manual lifecycle actions
-- (extend trial, activate after bank transfer, lock / unlock). Every action needs a reason and is
-- kept in tenant_lifecycle_events; the tenants row change is also in audit_log.
-- Not here: automatic trial expiry and reminders, anonymization queue (later PRs).

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.tenants.manage', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.tenants.manage' from public.hq_roles r where r.name = 'Yönetici';

------------------------------------------------------------------------------
-- HQ reads tenants with hq.tenants.view (was: any HQ staff)
------------------------------------------------------------------------------
drop policy "members and hq read tenants" on public.tenants;
create policy "members and hq read tenants"
  on public.tenants for select to authenticated
  using (id in (select private.user_tenant_ids()) or (select private.hq_has_permission('hq.tenants.view')));

drop policy "members and hq read memberships" on public.tenant_members;
create policy "members and hq read memberships"
  on public.tenant_members for select to authenticated
  using (tenant_id in (select private.user_tenant_ids())
    or (select private.hq_has_permission('hq.tenants.view')));

drop policy "hq read signups" on public.tenant_signups;
create policy "hq read signups"
  on public.tenant_signups for select to authenticated
  using ((select private.hq_has_permission('hq.tenants.view')));

------------------------------------------------------------------------------
-- Lifecycle history
------------------------------------------------------------------------------
create table public.tenant_lifecycle_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  from_status public.tenant_status not null,
  to_status public.tenant_status not null,
  trial_ends_at timestamptz,
  reason text not null check (length(btrim(reason)) between 3 and 500),
  created_at timestamptz not null default now()
);

create index tenant_lifecycle_events_tenant_idx on public.tenant_lifecycle_events (tenant_id, created_at desc);
create index tenant_lifecycle_events_actor_idx on public.tenant_lifecycle_events (actor_user_id);

alter table public.tenant_lifecycle_events enable row level security;
grant all on public.tenant_lifecycle_events to service_role;
grant select on public.tenant_lifecycle_events to authenticated;

create policy "hq read lifecycle events"
  on public.tenant_lifecycle_events for select to authenticated
  using ((select private.hq_has_permission('hq.tenants.view')));

------------------------------------------------------------------------------
-- The one way HQ changes a tenant's status. Unlock = extend the trial or activate.
-- Anonymization states are not set here (anonymization queue comes later).
------------------------------------------------------------------------------
create function private.hq_set_tenant_status(
  p_tenant_id uuid,
  p_status public.tenant_status,
  p_reason text,
  p_trial_ends_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_status public.tenant_status;
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  if p_status not in ('trial', 'active', 'locked') then
    raise exception 'status % is not set by hand', p_status using errcode = '22023';
  end if;
  if p_status = 'trial' and (p_trial_ends_at is null or p_trial_ends_at <= now()) then
    raise exception 'trial needs a future end date' using errcode = '22023';
  end if;

  select t.status into current_status from public.tenants t where t.id = p_tenant_id for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  if current_status = 'anonymized' then
    raise exception 'tenant is anonymized' using errcode = '22023';
  end if;
  if current_status = p_status and p_status <> 'trial' then
    raise exception 'tenant is already %', p_status using errcode = '22023';
  end if;

  update public.tenants
  set status = p_status,
      trial_ends_at = case when p_status = 'trial' then p_trial_ends_at else trial_ends_at end
  where id = p_tenant_id;

  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, trial_ends_at, reason)
  values (p_tenant_id, (select auth.uid()), current_status, p_status,
    case when p_status = 'trial' then p_trial_ends_at end, btrim(p_reason));
end
$$;

-- RPC entry point; the definer part stays out of the exposed schema (advisor 0029).
create function public.hq_set_tenant_status(
  p_tenant_id uuid,
  p_status public.tenant_status,
  p_reason text,
  p_trial_ends_at timestamptz default null
)
returns void
language sql
security invoker
set search_path = ''
as $$
  select private.hq_set_tenant_status(p_tenant_id, p_status, p_reason, p_trial_ends_at)
$$;

revoke all on function private.hq_set_tenant_status(uuid, public.tenant_status, text, timestamptz),
  public.hq_set_tenant_status(uuid, public.tenant_status, text, timestamptz) from public, anon;
grant execute on function private.hq_set_tenant_status(uuid, public.tenant_status, text, timestamptz),
  public.hq_set_tenant_status(uuid, public.tenant_status, text, timestamptz) to authenticated;

------------------------------------------------------------------------------
-- Realtime (doc §14.3): a status change reaches open panels at once (same topic as access changes).
------------------------------------------------------------------------------
create function private.notify_tenant_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('table', 'tenants'), 'changed', 'tenant:' || new.id || ':access', true);
  return null;
end
$$;

revoke all on function private.notify_tenant_status_change() from public, anon, authenticated;

create trigger notify_tenant_status_change after update of status on public.tenants
  for each row when (old.status is distinct from new.status)
  execute function private.notify_tenant_status_change();
