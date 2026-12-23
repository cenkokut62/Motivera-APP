-- The firm's logo for every member (mobile home screen). The file was already open to them, its path was not:
-- tenant_profiles is read with panel.access only, and the rest of the profile stays that way.
create function private.my_tenant_logos()
returns table (tenant_id uuid, logo_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.tenant_id, p.logo_path from public.tenant_profiles p
  where p.logo_path is not null and p.tenant_id in (select private.user_tenant_ids())
$$;

create function public.my_tenant_logos()
returns table (tenant_id uuid, logo_path text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_tenant_logos() $$;

revoke all on function private.my_tenant_logos(), public.my_tenant_logos() from public, anon, authenticated;
grant execute on function private.my_tenant_logos(), public.my_tenant_logos() to authenticated;
