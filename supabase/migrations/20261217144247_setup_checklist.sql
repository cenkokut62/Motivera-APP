-- Setup checklist on the panel's Genel bakış (UX audit 2026-12-17, PR U3).
-- Steps are read from the firm's data, never stored: organization, roles, personnel, privacy
-- notice, a published policy. Only the owner hides the list; HQ sees each firm's progress.
-- (Working calendars join the list when their screen ships, F2.3b.)

alter table public.tenants add column setup_hidden_at timestamptz;

-- No permission check: callers below check first.
create function private.setup_state(p_tenant_id uuid)
returns table (step text, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (values
    ('organization', exists (select 1 from public.organizations o where o.tenant_id = p_tenant_id)),
    -- Signup creates "Firma Sahibi"; a second role means the firm made its own.
    ('roles', (select count(*) from public.roles r where r.tenant_id = p_tenant_id) > 1),
    ('employees', exists (
      select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id is distinct from t.owner_user_id)),
    ('legal_texts', exists (
      select 1 from public.tenant_legal_texts l
      where l.tenant_id = p_tenant_id and l.kind = 'privacy_notice')),
    ('policies', exists (
      select 1 from public.policy_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published'))
  ) s (step, done)
$$;
revoke all on function private.setup_state(uuid) from public, anon, authenticated;

create function private.setup_steps(p_tenant_id uuid)
returns table (step text, done boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_permission(p_tenant_id, 'panel.access')
          or private.hq_has_permission('hq.tenants.view')) then
    raise exception 'panel.access required' using errcode = '42501';
  end if;
  return query select * from private.setup_state(p_tenant_id);
end
$$;

create function private.set_setup_hidden(p_tenant_id uuid, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tenants set setup_hidden_at = case when p_hidden then now() end
  where id = p_tenant_id and owner_user_id = (select auth.uid());
  if not found then
    raise exception 'only the owner hides the setup list' using errcode = '42501';
  end if;
end
$$;

create function private.hq_setup_progress()
returns table (tenant_id uuid, done int, total int, hidden_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return query
  select t.id, (select count(*) filter (where s.done) from private.setup_state(t.id) s)::int, 5,
    t.setup_hidden_at
  from public.tenants t;
end
$$;

revoke all on function private.setup_steps(uuid), private.set_setup_hidden(uuid, boolean),
  private.hq_setup_progress() from public, anon;
grant execute on function private.setup_steps(uuid), private.set_setup_hidden(uuid, boolean),
  private.hq_setup_progress() to authenticated;

-- RPC entry points; the definer parts stay out of the exposed schema (advisor 0029).
create function public.setup_steps(p_tenant_id uuid)
returns table (step text, done boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.setup_steps(p_tenant_id) $$;

create function public.set_setup_hidden(p_tenant_id uuid, p_hidden boolean)
returns void
language sql security invoker set search_path = ''
as $$ select private.set_setup_hidden(p_tenant_id, p_hidden) $$;

create function public.hq_setup_progress()
returns table (tenant_id uuid, done int, total int, hidden_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.hq_setup_progress() $$;

revoke all on function public.setup_steps(uuid), public.set_setup_hidden(uuid, boolean),
  public.hq_setup_progress() from public, anon;
grant execute on function public.setup_steps(uuid), public.set_setup_hidden(uuid, boolean),
  public.hq_setup_progress() to authenticated;
