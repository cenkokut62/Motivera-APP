-- Two-step sign-in for firm panels (doc §16): recommended for everyone who opens a panel, required when the firm says so.
-- The database asks for it, not only the screen: with a verified authenticator app, or in a firm that requires one, a
-- password alone (aal1) holds none of the firm's permissions. The mobile app has no code step: own card, own requests and
-- approvals assigned to the person need no permission and keep working there.
alter table public.tenants add column require_two_factor boolean not null default false;
grant select (require_two_factor) on public.tenants to authenticated;

create function private.second_factor_ok(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- service_role: our own server functions (create_employee_account and the like) act in the person's name after the BFF
  -- asked account_check as the person; the claims they set carry no aal.
  select coalesce((select auth.jwt() ->> 'aal') = 'aal2', false) or current_setting('role', true) = 'service_role' or not (
    exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified')
    or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.require_two_factor))
$$;
revoke all on function private.second_factor_ok(uuid) from public, anon;
grant execute on function private.second_factor_ok(uuid) to authenticated;

-- Below, each function is as it was but for second_factor_ok.
create or replace function private.holds_permission(p_tenant_id uuid, p_key text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select case
    -- Only an aal2 sign-in can be a support session. The session decides alone, also for an HQ person who is a member
    -- of the firm.
    when (select auth.jwt() ->> 'aal') = 'aal2' and private.support_session_id(p_tenant_id) is not null then
      p_key !~ '^employees\.(payroll|special|discipline|personal|documents)\.'
        and p_key not in ('employees.create', 'members.invite')
    else private.second_factor_ok(p_tenant_id) and exists (
      select 1
      from public.tenants t
      where t.id = p_tenant_id
        and (
          (t.owner_user_id = (select auth.uid())
            and (t.status in ('trial', 'active')
              or (t.status in ('locked', 'anonymization_ready') and p_key = 'panel.access')))
          or (t.status in ('trial', 'active') and exists (
            select 1
            from public.role_assignments ra
            join public.role_permissions rp on rp.role_id = ra.role_id
            where ra.tenant_id = p_tenant_id
              and ra.user_id = (select auth.uid())
              and ra.scope_type = 'tenant'
              and rp.permission_key = p_key))
        )
    )
  end
$$;

create or replace function private.has_permission_somewhere(p_tenant_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_tenant_id, p_key) or (private.permission_open(p_tenant_id, p_key)
    and private.second_factor_ok(p_tenant_id) and exists (
    select 1
    from public.role_assignments ra
    join public.tenants t on t.id = ra.tenant_id and t.status in ('trial', 'active')
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    join public.permissions pk on pk.key = p_key and pk.scopable
    where ra.tenant_id = p_tenant_id and ra.user_id = (select auth.uid()) and ra.scope_type <> 'tenant'
  ))
$$;

create or replace function private.scoped_access(p_employee_id uuid, p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    join public.positions p on p.id = e.position_id
    left join public.teams tm on tm.id = p.team_id
    join public.permissions pk on pk.key = p_key and pk.scopable
    join public.role_assignments ra on ra.tenant_id = e.tenant_id and ra.user_id = (select auth.uid())
      and ra.scope_type <> 'tenant'
    join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = p_key
    where e.id = p_employee_id and private.permission_open(e.tenant_id, p_key)
      and private.second_factor_ok(e.tenant_id)
      and ((select auth.jwt() ->> 'aal') is distinct from 'aal2' or private.support_session_id(e.tenant_id) is null)
      and case ra.scope_type
        when 'organization' then e.organization_id = ra.scope_id
        when 'location' then coalesce(e.location_id, p.location_id) = ra.scope_id
        when 'department' then ra.scope_id in (p.department_id, tm.department_id)
        when 'team' then p.team_id = ra.scope_id
        when 'own_team' then e.id in (select private.subordinates(e.tenant_id))
        else false
      end
  )
$$;

create or replace function private.require_chat_user(p_tenant_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.second_factor_ok(p_tenant_id)
    or not exists (select 1 from private.chat_users(p_tenant_id) u where u = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select auth.uid());
end
$$;

create or replace function private.can_join_chat_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.user_tenant_ids() t
    where p_topic = 'tenant:' || t || ':chat:' || (select auth.uid())
      and private.second_factor_ok(t)
      and (select auth.uid()) in (select private.chat_users(t)))
$$;

-- What only the owner does: address, data copy, handing the firm over, billing.
create or replace function private.exported_tenants(p_sensitive boolean)
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select t.id::text
  from public.tenants t
  where t.owner_user_id = (select auth.uid()) and t.status <> 'anonymized'
    and exists (select 1 from public.audit_log a
      where a.tenant_id = t.id and a.action = 'export' and a.actor_user_id = t.owner_user_id
        and a.created_at > now() - interval '1 hour'
        and (not p_sensitive or (a.new_data ->> 'sensitive')::boolean))
    and private.second_factor_ok(t.id)
$$;

create function private.require_second_factor(p_tenant_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.second_factor_ok(p_tenant_id) then
    raise exception 'second factor required' using errcode = '42501';
  end if;
end
$$;
revoke all on function private.require_second_factor(uuid) from public, anon;
grant execute on function private.require_second_factor(uuid) to authenticated;

create or replace function public.change_tenant_slug(p_tenant_id uuid, p_slug text)
returns void language sql security invoker set search_path = ''
as $$
  select private.require_second_factor(p_tenant_id);
  select private.change_tenant_slug(p_tenant_id, p_slug)
$$;
create or replace function public.answer_owner_transfer(p_tenant_id uuid, p_accept boolean) returns void
language sql security invoker set search_path = ''
as $$
  select private.require_second_factor(p_tenant_id);
  select private.answer_owner_transfer(p_tenant_id, p_accept)
$$;
create or replace function public.export_tenant_data(p_tenant_id uuid, p_sensitive boolean default false)
returns jsonb
language sql
set search_path = ''
set statement_timeout = '120s'
as $$
  select private.require_second_factor(p_tenant_id);
  select private.export_tenant_data(p_tenant_id, p_sensitive) || jsonb_build_object('tenant_profile',
    (select jsonb_agg(to_jsonb(p) - 'tenant_id' - 'logo_path') from public.tenant_profiles p
      where p.tenant_id = p_tenant_id))
$$;

alter policy "owner and hq read subscriptions" on public.tenant_subscriptions using (
  exists (select 1 from public.tenants t where t.id = tenant_id and t.owner_user_id = (select auth.uid())
    and private.second_factor_ok(t.id))
  or (select private.hq_has_permission('hq.tenants.view')));

-- The BFF asks as the person before it acts with its own key (billing, ownership transfer).
create function public.owned_tenant(p_slug text)
returns uuid
language sql stable security invoker set search_path = ''
as $$
  select t.id from public.tenants t
  where t.slug = p_slug and t.owner_user_id = (select auth.uid()) and private.second_factor_ok(t.id)
$$;
revoke all on function public.owned_tenant(text) from public, anon;
grant execute on function public.owned_tenant(text) to authenticated;

------------------------------------------------------------------------------
-- Opening the panel
------------------------------------------------------------------------------
-- Answers for the person's role alone and says what is still missing, so that the panel can ask for the code instead of
-- turning the person away. second_factor: ok, verify (has an app, code not entered yet) or enroll (the firm requires one).
drop function public.panel_access(text);
create function private.panel_access(p_slug text)
returns table (tenant_id uuid, tenant_name text, second_factor text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, case when private.second_factor_ok(t.id) then 'ok'
    when exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified') then 'verify'
    else 'enroll' end
  from public.tenants t
  where t.slug = p_slug and (private.has_permission(t.id, 'panel.access')
    or (not private.second_factor_ok(t.id) and (t.owner_user_id = (select auth.uid())
        and t.status in ('trial', 'active', 'locked', 'anonymization_ready')
      or t.status in ('trial', 'active') and exists (
        select 1 from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'panel.access'
        where ra.tenant_id = t.id and ra.user_id = (select auth.uid()) and ra.scope_type = 'tenant'))))
$$;
create function public.panel_access(p_slug text)
returns table (tenant_id uuid, tenant_name text, second_factor text)
language sql stable security invoker set search_path = ''
as $$ select * from private.panel_access(p_slug) $$;
revoke all on function private.panel_access(text), public.panel_access(text) from public, anon;
grant execute on function private.panel_access(text), public.panel_access(text) to authenticated;

------------------------------------------------------------------------------
-- The firm's switch
------------------------------------------------------------------------------
create function private.set_require_two_factor(p_tenant_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_on is null or not private.has_permission(p_tenant_id, 'settings.edit') then
    raise exception 'settings.edit required' using errcode = '42501';
  end if;
  -- Whoever locks the door must hold the key. A support visit changes nobody's sign-in.
  if auth.jwt() ->> 'aal' is distinct from 'aal2' or private.support_session_id(p_tenant_id) is not null then
    raise exception 'Önce kendi hesabınızda iki adımlı doğrulamayı kurun.' using errcode = 'P0001';
  end if;
  update public.tenants set require_two_factor = p_on where id = p_tenant_id and require_two_factor <> p_on;
  if found then
    -- Open panels ask for the code now, not at their next error.
    perform realtime.send(jsonb_build_object('table', 'tenants'), 'changed', 'tenant:' || p_tenant_id || ':access', true);
  end if;
end
$$;
create function public.set_require_two_factor(p_tenant_id uuid, p_on boolean) returns void
language sql security invoker set search_path = ''
as $$ select private.set_require_two_factor(p_tenant_id, p_on) $$;

------------------------------------------------------------------------------
-- A lost phone: HQ takes the app off the account, with a reason
------------------------------------------------------------------------------
alter table public.tenant_lifecycle_events drop constraint tenant_lifecycle_events_event_check,
  add constraint tenant_lifecycle_events_event_check check (event in ('status', 'owner', 'billing', 'two_factor'));

create function private.hq_two_factor_users(p_tenant_id uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return query select distinct f.user_id from auth.mfa_factors f
  where f.status = 'verified' and (f.user_id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    or f.user_id = (select t.owner_user_id from public.tenants t where t.id = p_tenant_id));
end
$$;
create function public.hq_two_factor_users(p_tenant_id uuid) returns setof uuid
language sql stable security invoker set search_path = ''
as $$ select private.hq_two_factor_users(p_tenant_id) $$;

create function private.hq_reset_two_factor(p_tenant_id uuid, p_user_id uuid, p_reason text)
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
  if length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  -- The same account opens HQ: that app is not a firm's matter.
  if exists (select 1 from public.hq_staff s where s.user_id = p_user_id) then
    raise exception 'Bu kişi HQ ekibinden. Doğrulaması firma sayfasından sıfırlanamaz.' using errcode = 'P0001';
  end if;
  select t.status into v_status from public.tenants t where t.id = p_tenant_id and (t.owner_user_id = p_user_id
    or exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = p_user_id));
  if not found then
    raise exception 'person not found' using errcode = 'P0002';
  end if;
  delete from auth.mfa_factors where user_id = p_user_id;
  if not found then
    raise exception 'Bu kişide kurulu iki adımlı doğrulama yok.' using errcode = 'P0001';
  end if;
  -- The lost phone may still be signed in.
  delete from auth.sessions where user_id = p_user_id;
  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason, event)
  values (p_tenant_id, (select auth.uid()), v_status, v_status, btrim(p_reason), 'two_factor');
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (p_tenant_id, (select auth.uid()), 'delete', 'two_factor', p_user_id::text);
end
$$;
create function public.hq_reset_two_factor(p_tenant_id uuid, p_user_id uuid, p_reason text) returns void
language sql security invoker set search_path = ''
as $$ select private.hq_reset_two_factor(p_tenant_id, p_user_id, p_reason) $$;

revoke all on function private.set_require_two_factor(uuid, boolean), public.set_require_two_factor(uuid, boolean),
  private.hq_two_factor_users(uuid), public.hq_two_factor_users(uuid),
  private.hq_reset_two_factor(uuid, uuid, text), public.hq_reset_two_factor(uuid, uuid, text) from public, anon;
grant execute on function private.set_require_two_factor(uuid, boolean), public.set_require_two_factor(uuid, boolean),
  private.hq_two_factor_users(uuid), public.hq_two_factor_users(uuid),
  private.hq_reset_two_factor(uuid, uuid, text), public.hq_reset_two_factor(uuid, uuid, text) to authenticated;
