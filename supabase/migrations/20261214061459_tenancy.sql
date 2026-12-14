-- Tenancy foundation: tenants ("Firma" in UI) and their members.
-- Every tenant-scoped table added later follows the same pattern:
--   tenant_id uuid not null references public.tenants, RLS on,
--   policies using (tenant_id in (select private.user_tenant_ids())).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  -- Format only; reserved slugs are checked in app code (packages/shared).
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$'),
  created_at timestamptz not null default now()
);

create table public.tenant_members (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create index tenant_members_user_id_idx on public.tenant_members (user_id);

-- Tenants the current user belongs to. SECURITY DEFINER so policies on
-- tenant_members can use it without recursing into their own RLS.
create function private.user_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tm.tenant_id
  from public.tenant_members tm
  where tm.user_id = (select auth.uid())
$$;

revoke all on function private.user_tenant_ids() from public;
grant execute on function private.user_tenant_ids() to authenticated;

alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;

-- Browser roles never write these tables directly: tenant signup and membership
-- changes go through the server (BFF / service_role). Only reads are allowed.
-- Explicit grants: this project gives new public tables no default privileges.
revoke all on public.tenants, public.tenant_members from anon, authenticated;
grant select on public.tenants, public.tenant_members to authenticated;
grant all on public.tenants, public.tenant_members to service_role;

create policy "members read own tenants"
  on public.tenants for select
  to authenticated
  using (id in (select private.user_tenant_ids()));

create policy "members read memberships of own tenants"
  on public.tenant_members for select
  to authenticated
  using (tenant_id in (select private.user_tenant_ids()));
