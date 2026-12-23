-- Firm ownership moves to another person (doc §5, decision 2026-12-23).
-- * The owner starts it (the BFF checks their password first) and the new owner accepts within seven days.
-- * HQ can move it with a reason when the owner cannot be reached; its own permission, hq.tenants.transfer.
-- * The "Firma Sahibi" role moves along. The old owner keeps their card and any other role.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.tenants.transfer', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.tenants.transfer' from public.hq_roles r where r.name = 'Yönetici';

-- One open request per firm. An expired one is ignored and replaced by the next.
create table private.owner_transfers (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  from_user_id uuid not null references auth.users (id) on delete cascade,
  to_employee_id uuid not null references public.employees (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);
alter table private.owner_transfers enable row level security;
create index owner_transfers_from_idx on private.owner_transfers (from_user_id);
create index owner_transfers_to_idx on private.owner_transfers (to_employee_id);

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed'));

-- An owner change by HQ stands in the firm's history with its reason; the status does not move.
alter table public.tenant_lifecycle_events add column event text not null default 'status'
  check (event in ('status', 'owner'));

-- An owner change in a locked firm must not restart its 30 locked days.
create or replace function private.locked_since(p_tenant_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(e.created_at) from public.tenant_lifecycle_events e
  where e.tenant_id = p_tenant_id and e.to_status = 'locked' and e.event = 'status'
$$;

/** Why this card cannot own the firm, in the person's words; null when it can. */
create function private.owner_refusal(p_tenant_id uuid, p_employee_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when e.id is null then 'Bu personel kartı bulunamadı.'
    when e.status <> 'active' then 'Yalnızca aktif çalışan firma sahibi olabilir.'
    when e.user_id is null then 'Bu kişinin giriş hesabı yok. Önce kartından hesap açın.'
    when e.user_id = t.owner_user_id then 'Bu kişi zaten firma sahibi.'
    when u.email is null then 'Bu kişinin hesabında e-posta yok. Panele e-posta ile girilir.'
    when exists (select 1 from private.account_deletions d where d.user_id = e.user_id)
      then 'Bu kişi hesabını siliyor.'
  end
  from public.tenants t
  left join public.employees e on e.id = p_employee_id and e.tenant_id = t.id
  left join auth.users u on u.id = e.user_id
  where t.id = p_tenant_id
$$;

create function private.owner_mail(p_tenant_id uuid, p_user_id uuid, p_template text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  select t.id, p_template || ':' || gen_random_uuid(), 'email', p_template,
    jsonb_build_object('user_id', p_user_id), jsonb_build_object('tenant_name', t.name)
  from public.tenants t where t.id = p_tenant_id
$$;

/** Moves the ownership and the owner's role, and tells both people. The caller has checked who may do this. */
create function private.move_owner(p_tenant_id uuid, p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old uuid;
  v_new uuid;
  v_role uuid;
  v_no text;
begin
  select t.owner_user_id into v_old from public.tenants t where t.id = p_tenant_id for update;
  v_no := private.owner_refusal(p_tenant_id, p_employee_id);
  if v_no is not null then
    raise exception '%', v_no using errcode = 'P0001';
  end if;
  select e.user_id into v_new from public.employees e where e.id = p_employee_id;
  select r.id into v_role from public.roles r
  join public.role_assignments ra on ra.role_id = r.id and ra.user_id = v_old and ra.scope_type = 'tenant'
  where r.tenant_id = p_tenant_id and r.name = 'Firma Sahibi';

  update public.tenants set owner_user_id = v_new where id = p_tenant_id;
  if v_role is not null then
    delete from public.role_assignments where tenant_id = p_tenant_id and user_id = v_old and role_id = v_role;
    insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
    values (p_tenant_id, v_new, v_role, (select auth.uid())) on conflict do nothing;
  end if;
  delete from private.owner_transfers where tenant_id = p_tenant_id;
  delete from public.notifications where tenant_id = p_tenant_id and kind = 'owner_offer';
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (p_tenant_id, (select auth.uid()), 'update', 'tenant_owner', p_employee_id::text);

  insert into public.notifications (tenant_id, employee_id, kind, data)
  select p_tenant_id, e.id, 'owner_changed', jsonb_build_object('own', e.user_id = v_new,
    'subject_name', (select n.first_name || ' ' || n.last_name from public.employees n where n.id = p_employee_id))
  from public.employees e where e.tenant_id = p_tenant_id and e.user_id in (v_old, v_new);
  perform private.owner_mail(p_tenant_id, v_old, 'owner_changed');
  perform private.owner_mail(p_tenant_id, v_new, 'owner_changed');
end
$$;

/** Called by the BFF after it checked the owner's password. */
create function public.start_owner_transfer(p_actor uuid, p_slug text, p_employee_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  v_no text;
  v_to uuid;
  v_until timestamptz;
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  select * into t from public.tenants x where x.slug = p_slug for update;
  if t.id is null or t.owner_user_id is distinct from p_actor or t.status not in ('trial', 'active') then
    raise exception 'owner required' using errcode = '42501';
  end if;
  v_no := private.owner_refusal(t.id, p_employee_id);
  select e.user_id into v_to from public.employees e where e.id = p_employee_id;
  -- They accept in the panel, so they must be able to enter it.
  if v_no is null and not private.user_has_permission(t.id, v_to, 'panel.access') then
    v_no := 'Bu kişi web paneline giremiyor. Önce kartından panel yetkisi olan bir rol verin.';
  end if;
  if v_no is not null then
    raise exception '%', v_no using errcode = 'P0001';
  end if;

  delete from public.notifications where tenant_id = t.id and kind = 'owner_offer';
  insert into private.owner_transfers (tenant_id, from_user_id, to_employee_id) values (t.id, p_actor, p_employee_id)
  on conflict (tenant_id) do update set from_user_id = excluded.from_user_id,
    to_employee_id = excluded.to_employee_id, expires_at = excluded.expires_at
  returning expires_at into v_until;
  insert into public.notifications (tenant_id, employee_id, kind) values (t.id, p_employee_id, 'owner_offer');
  perform private.owner_mail(t.id, v_to, 'owner_offer');
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (t.id, p_actor, 'insert', 'owner_transfers', p_employee_id::text);
  return v_until;
end
$$;

/** The open request, for the two people it is about; nothing for anyone else. */
create function private.my_owner_transfer(p_tenant_id uuid)
returns table (to_name text, expires_at timestamptz, incoming boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select e.first_name || ' ' || e.last_name, o.expires_at, e.user_id = (select auth.uid())
  from private.owner_transfers o
  join public.tenants t on t.id = o.tenant_id and t.owner_user_id = o.from_user_id
  join public.employees e on e.id = o.to_employee_id
  where o.tenant_id = p_tenant_id and o.expires_at > now()
    and (select auth.uid()) in (o.from_user_id, e.user_id)
$$;

/** true: the new owner accepts. false: the new owner declines, or the owner takes the request back. */
create function private.answer_owner_transfer(p_tenant_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select m.incoming, o.to_employee_id, o.from_user_id into v
  from private.my_owner_transfer(p_tenant_id) m
  join private.owner_transfers o on o.tenant_id = p_tenant_id
  for update of o;
  if not found then
    raise exception 'Bu devir isteği artık geçerli değil.' using errcode = 'P0001';
  end if;
  if p_accept then
    if not v.incoming or not exists (select 1 from public.tenants t
      where t.id = p_tenant_id and t.status in ('trial', 'active')) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    perform private.move_owner(p_tenant_id, v.to_employee_id);
    return;
  end if;
  delete from private.owner_transfers where tenant_id = p_tenant_id;
  delete from public.notifications where tenant_id = p_tenant_id and kind = 'owner_offer';
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (p_tenant_id, (select auth.uid()), 'delete', 'owner_transfers', v.to_employee_id::text);
  if v.incoming then
    insert into public.notifications (tenant_id, employee_id, kind)
    select p_tenant_id, e.id, 'owner_declined' from public.employees e
    where e.tenant_id = p_tenant_id and e.user_id = v.from_user_id;
  end if;
end
$$;

------------------------------------------------------------------------------
-- HQ
------------------------------------------------------------------------------
create function private.hq_owner_candidates(p_tenant_id uuid)
returns table (employee_id uuid, full_name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.transfer') then
    raise exception 'hq.tenants.transfer required' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, u.email::text
  from public.employees e join auth.users u on u.id = e.user_id
  where e.tenant_id = p_tenant_id and private.owner_refusal(p_tenant_id, e.id) is null
  order by 2;
end
$$;

create function private.hq_transfer_owner(p_tenant_id uuid, p_employee_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.tenant_status;
begin
  if not private.hq_has_permission('hq.tenants.transfer') then
    raise exception 'hq.tenants.transfer required' using errcode = '42501';
  end if;
  select t.status into v_status from public.tenants t where t.id = p_tenant_id for update;
  if v_status is null or v_status = 'anonymized' then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  perform private.move_owner(p_tenant_id, p_employee_id);
  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason, event)
  values (p_tenant_id, (select auth.uid()), v_status, v_status, btrim(p_reason), 'owner');
end
$$;

create function public.my_owner_transfer(p_tenant_id uuid)
returns table (to_name text, expires_at timestamptz, incoming boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_owner_transfer(p_tenant_id) $$;
create function public.answer_owner_transfer(p_tenant_id uuid, p_accept boolean) returns void
language sql security invoker set search_path = ''
as $$ select private.answer_owner_transfer(p_tenant_id, p_accept) $$;
create function public.hq_owner_candidates(p_tenant_id uuid)
returns table (employee_id uuid, full_name text, email text)
language sql stable security invoker set search_path = ''
as $$ select * from private.hq_owner_candidates(p_tenant_id) $$;
create function public.hq_transfer_owner(p_tenant_id uuid, p_employee_id uuid, p_reason text) returns void
language sql security invoker set search_path = ''
as $$ select private.hq_transfer_owner(p_tenant_id, p_employee_id, p_reason) $$;

-- Mail about the ownership also reaches a locked firm.
create or replace function public.claim_outbox(p_limit int default 25)
returns table (id uuid, channel text, template text, data jsonb, attempts int, to_email text, to_phone text,
  to_name text, tenant_slug text, flow_name text, subject_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and (t.status in ('trial', 'active')
      or ((o.template like 'support\_%' or o.template like 'owner\_%') and t.status in ('locked', 'anonymization_ready')))
    where o.status = 'pending' and o.channel in ('email', 'sms') and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.channel, l.template, l.data, l.attempts,
    case when e.id is not null then coalesce(e.work_email, p.personal_email)
      when su.id is not null then su.email
      when (l.recipient ->> 'tenant_owner')::boolean then u.email
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' like '%@%' then l.recipient #>> '{}' end,
    case when e.id is not null then p.mobile_phone
      when (l.recipient ->> 'tenant_owner')::boolean then op.mobile_phone
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' ~ '^\+[1-9][0-9]{7,14}$' then l.recipient #>> '{}' end,
    case when su.id is not null then split_part((select up.full_name from public.user_profiles up where up.user_id = su.id), ' ', 1)
      else coalesce(e.first_name, oe.first_name) end,
    t.slug, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), '')
  from leased l
  join public.tenants t on t.id = l.tenant_id
  left join public.employees e on e.id = private.try_uuid(l.recipient ->> 'employee_id') and e.tenant_id = l.tenant_id
  left join public.employee_personal p on p.employee_id = e.id
  left join auth.users su on su.id = private.try_uuid(l.recipient ->> 'user_id')
  left join auth.users u on u.id = t.owner_user_id
  left join public.employees oe on oe.user_id = t.owner_user_id and oe.tenant_id = t.id
  left join public.employee_personal op on op.employee_id = oe.id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id;
end
$$;

-- Only the sentence for owners changed: they can hand the firm over themselves now.
create or replace function private.request_account_deletion()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_after timestamptz;
begin
  if v_user is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.tenants t where t.owner_user_id = v_user) then
    raise exception 'Firma sahibinin hesabı silinemez. Önce web panelindeki Firma profili sayfasından sahipliği devredin.'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.hq_staff s where s.user_id = v_user) then
    raise exception 'Motivera ekibinin hesabı uygulamadan silinemez.' using errcode = 'P0001';
  end if;

  insert into private.account_deletions (user_id) values (v_user)
  on conflict (user_id) do nothing returning delete_after into v_after;
  if v_after is null then
    -- Asked before: the first date stands, and nobody is told twice.
    select d.delete_after into v_after from private.account_deletions d where d.user_id = v_user;
    return v_after;
  end if;

  insert into public.notifications (tenant_id, employee_id, kind, data)
  select s.tenant_id, h.id, 'account_deletion', jsonb_build_object('subject_id', s.id,
    'subject_name', s.first_name || ' ' || s.last_name, 'delete_after', v_after)
  from public.employees s
  join public.employees h on h.tenant_id = s.tenant_id and h.user_id is not null and h.user_id <> v_user
    and h.status <> 'left' and private.user_has_permission(h.tenant_id, h.user_id, 'members.invite')
  where s.user_id = v_user and s.status <> 'left';
  perform private.audit_account_deletion(v_user, 'insert');
  return v_after;
end
$$;

revoke all on function private.owner_refusal(uuid, uuid), private.owner_mail(uuid, uuid, text),
  private.move_owner(uuid, uuid), public.start_owner_transfer(uuid, text, uuid),
  private.my_owner_transfer(uuid), private.answer_owner_transfer(uuid, boolean),
  private.hq_owner_candidates(uuid), private.hq_transfer_owner(uuid, uuid, text),
  public.my_owner_transfer(uuid), public.answer_owner_transfer(uuid, boolean),
  public.hq_owner_candidates(uuid), public.hq_transfer_owner(uuid, uuid, text) from public, anon, authenticated;
grant execute on function private.my_owner_transfer(uuid), private.answer_owner_transfer(uuid, boolean),
  private.hq_owner_candidates(uuid), private.hq_transfer_owner(uuid, uuid, text),
  public.my_owner_transfer(uuid), public.answer_owner_transfer(uuid, boolean),
  public.hq_owner_candidates(uuid), public.hq_transfer_owner(uuid, uuid, text) to authenticated;
grant execute on function public.start_owner_transfer(uuid, text, uuid) to service_role;
