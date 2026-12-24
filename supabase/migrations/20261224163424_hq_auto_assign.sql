-- New trial firms get somebody of HQ who looks after them, in turn (doc §18).
-- * HQ chooses the roles and switches it on; hq.automations.manage. Off until then.
-- * Fair turn: who got a firm this way longest ago is next; who never got one comes first. Firms given by hand
--   do not change the turn. People who cannot open firms or never signed in are passed over.
-- * Every change of the person is kept for the timeline and goes when the firm is anonymized.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.automations.manage', 'automations');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.automations.manage' from public.hq_roles r where r.name = 'Yönetici';

create table private.auto_assign_settings (
  -- One row for the whole team.
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  role_ids uuid[] not null default '{}',
  check (not enabled or cardinality(role_ids) > 0)
);
insert into private.auto_assign_settings default values;
alter table private.auto_assign_settings enable row level security;
create trigger audit_auto_assign_settings after update on private.auto_assign_settings
  for each row execute function private.write_audit_log();

create table private.tenant_assignments (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  owner_id uuid references auth.users (id) on delete set null,
  -- null: automatic, or the person is gone.
  actor_id uuid references auth.users (id) on delete set null,
  automatic boolean not null,
  created_at timestamptz not null default clock_timestamp()
);
create index tenant_assignments_tenant on private.tenant_assignments (tenant_id);
create index tenant_assignments_turn on private.tenant_assignments (owner_id, created_at desc) where automatic;
create index tenant_assignments_actor on private.tenant_assignments (actor_id);
alter table private.tenant_assignments enable row level security;

-- Keeps who got the firm and tells them by e-mail, unless they took it themselves.
create function private.log_tenant_owner(p_tenant_id uuid, p_owner_id uuid, p_automatic boolean)
returns void
language sql security definer set search_path = ''
as $$
  insert into private.tenant_assignments (tenant_id, owner_id, actor_id, automatic)
  values (p_tenant_id, p_owner_id, (select auth.uid()), p_automatic);
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  select t.id, 'tenant-assigned:' || gen_random_uuid(), 'email', 'tenant_assigned',
    jsonb_build_object('user_id', p_owner_id), jsonb_build_object('firm_id', t.id, 'tenant_name', t.name)
  from public.tenants t where t.id = p_tenant_id and p_owner_id is distinct from (select auth.uid());
$$;

-- The people of the chosen roles; the first one gets the next firm.
create function private.auto_assign_queue()
returns table (user_id uuid, last_at timestamptz, turn bigint)
language sql stable security definer set search_path = ''
as $$
  select h.user_id, l.at, row_number() over (order by l.at nulls first, h.created_at, h.user_id)
  from public.hq_staff h
  join auth.users u on u.id = h.user_id and u.last_sign_in_at is not null
  cross join lateral (select max(g.created_at) as at from private.tenant_assignments g
    where g.owner_id = h.user_id and g.automatic) l
  where h.user_id in (select private.care_staff()) and exists (
    select 1 from public.hq_role_assignments ra, private.auto_assign_settings s
    where ra.user_id = h.user_id and ra.role_id = any (s.role_ids))
$$;

create function private.auto_assign_tenant()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid;
begin
  if not (select s.enabled from private.auto_assign_settings s) then
    return null;
  end if;
  -- Two signups at once must not both go to the same person.
  perform pg_advisory_xact_lock(hashtextextended('tenant-assign', 0));
  select q.user_id into v_user from private.auto_assign_queue() q where q.turn = 1;
  if v_user is not null then
    insert into private.tenant_care (tenant_id, owner_id) values (new.tenant_id, v_user);
    perform private.log_tenant_owner(new.tenant_id, v_user, true);
  end if;
  return null;
exception when others then
  -- A signup never fails because of this; the firm just stays without a person.
  raise warning 'auto assign failed: %', sqlstate;
  return null;
end
$$;
-- Only firms that sign up themselves have this row.
create trigger auto_assign_tenant after insert on public.tenant_signups
  for each row execute function private.auto_assign_tenant();

create function private.hq_auto_assign()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.automations.manage') then
    raise exception 'hq.automations.manage required' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'enabled', s.enabled,
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'chosen', r.id = any (s.role_ids),
        'people', (select count(*) from public.hq_role_assignments ra where ra.role_id = r.id),
        'opens_firms', exists (select 1 from public.hq_role_permissions rp
          where rp.role_id = r.id and rp.permission_key = 'hq.tenants.view')) order by r.name), '[]')
      from public.hq_roles r),
    'queue', (select coalesce(jsonb_agg(jsonb_build_object('id', q.user_id, 'name', private.support_hq_name(q.user_id),
        'last_at', q.last_at,
        'firms', (select count(*) from private.tenant_care c where c.owner_id = q.user_id)) order by q.turn), '[]')
      from private.auto_assign_queue() q))
    from private.auto_assign_settings s);
end
$$;

create function private.hq_set_auto_assign(p_enabled boolean, p_role_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  -- Roles deleted meanwhile are dropped.
  v_roles uuid[] := (select coalesce(array_agg(r.id order by r.name), '{}') from public.hq_roles r where r.id = any (p_role_ids));
begin
  if not private.hq_has_permission('hq.automations.manage') then
    raise exception 'hq.automations.manage required' using errcode = '42501';
  end if;
  if p_enabled and cardinality(v_roles) = 0 then
    raise exception 'choose a role' using errcode = '22023';
  end if;
  update private.auto_assign_settings set enabled = p_enabled, role_ids = v_roles;
end
$$;

create function public.hq_auto_assign()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_auto_assign() $$;
create function public.hq_set_auto_assign(p_enabled boolean, p_role_ids uuid[])
returns void language sql security invoker set search_path = ''
as $$ select private.hq_set_auto_assign(p_enabled, p_role_ids) $$;

revoke all on function private.log_tenant_owner(uuid, uuid, boolean), private.auto_assign_queue(),
  private.auto_assign_tenant(), private.hq_auto_assign(), private.hq_set_auto_assign(boolean, uuid[]),
  public.hq_auto_assign(), public.hq_set_auto_assign(boolean, uuid[]) from public, anon, authenticated;
grant execute on function private.hq_auto_assign(), private.hq_set_auto_assign(boolean, uuid[]),
  public.hq_auto_assign(), public.hq_set_auto_assign(boolean, uuid[]) to authenticated;

-- Unchanged but for keeping who got the firm.
create or replace function private.hq_set_tenant_care(p_tenant_id uuid, p_owner_id uuid, p_tags text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tags text[];
  v_old uuid := (select c.owner_id from private.tenant_care c where c.tenant_id = p_tenant_id);
begin
  perform private.require_tenant_care(p_tenant_id);
  if p_owner_id is not null and p_owner_id not in (select private.care_staff())
    and not exists (select 1 from private.tenant_care c where c.tenant_id = p_tenant_id and c.owner_id = p_owner_id) then
    raise exception 'owner may not see firms' using errcode = '22023';
  end if;
  -- Trimmed, each once whatever its case, in the order given.
  select coalesce(array_agg(g.tag order by g.pos), '{}') into v_tags from (
    select distinct on (lower(y.tag)) y.tag, y.pos from (
      select regexp_replace(btrim(x.tag), '\s+', ' ', 'g') as tag, x.pos
      from unnest(p_tags) with ordinality x (tag, pos)) y
    where y.tag <> '' order by lower(y.tag), y.pos) g;
  if cardinality(v_tags) > 10 or exists (select 1 from unnest(v_tags) g (tag) where length(g.tag) > 30) then
    raise exception 'invalid tags' using errcode = '22023';
  end if;
  insert into private.tenant_care (tenant_id, owner_id, tags) values (p_tenant_id, p_owner_id, v_tags)
  on conflict (tenant_id) do update set owner_id = excluded.owner_id, tags = excluded.tags;
  if p_owner_id is not null and p_owner_id is distinct from v_old then
    perform private.log_tenant_owner(p_tenant_id, p_owner_id, false);
  end if;
end
$$;

-- Unchanged but for who looks after the firm.
create or replace function private.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_support boolean := private.support_hq(false);
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'by', x.by, 'text', x.text,
      'from', x.f, 'to', x.t, 'until', x.until, 'ref', x.ref) order by x.at desc), '[]')
    from (
      select * from (
        select 'created' as kind, t.created_at as at, null::text as by, null::text as text,
          null::text as f, null::text as t, null::timestamptz as until, null::uuid as ref
          from public.tenants t where t.id = p_tenant_id
        union all
        select e.event, e.created_at, private.support_hq_name(e.actor_user_id), e.reason,
          e.from_status::text, e.to_status::text, e.trial_ends_at, null
          from public.tenant_lifecycle_events e where e.tenant_id = p_tenant_id
        union all
        select 'assigned', g.created_at, case when g.automatic then 'Otomatik atama' else private.support_hq_name(g.actor_id) end,
          private.support_hq_name(g.owner_id), null, null, null, null
          from private.tenant_assignments g where g.tenant_id = p_tenant_id
        union all
        select 'visit', s.started_at, s.user_name, s.reason, null, null, null, null
          from private.support_sessions s where s.tenant_id = p_tenant_id
        union all
        select 'note', n.created_at, private.support_hq_name(n.author_id), n.body, null, null, null, null
          from private.tenant_notes n where n.tenant_id = p_tenant_id
        union all
        select 'task', k.done_at, private.support_hq_name(k.done_by), k.title, null, null, null, null
          from private.tenant_tasks k where k.tenant_id = p_tenant_id and k.done_at is not null
        union all
        select 'ticket', i.created_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id
        union all
        select 'solved', i.resolved_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id and i.resolved_at is not null
      ) a order by a.at desc limit 200
    ) x);
end
$$;
