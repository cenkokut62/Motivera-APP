-- The owner's "Firma Sahibi" role keeps every permission, also keys added by later migrations.
-- The owner already holds new keys in the database (has_permission checks tenants.owner_user_id), only the
-- role's own list in the panel lagged; this trigger adds each new key to the owner role of every firm, and
-- the backfill closes the gap for keys added so far.
-- The owner role is the role named "Firma Sahibi" that is assigned to the firm's owner.

create function private.owner_roles_get_permission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.role_permissions (role_id, tenant_id, permission_key)
  select r.id, r.tenant_id, new.key
  from public.roles r
  join public.tenants t on t.id = r.tenant_id
  where r.name = 'Firma Sahibi'
    and exists (select 1 from public.role_assignments ra
      where ra.role_id = r.id and ra.user_id = t.owner_user_id and ra.scope_type = 'tenant')
  on conflict do nothing;
  return null;
end
$$;
revoke all on function private.owner_roles_get_permission() from public, anon, authenticated;

create trigger owner_roles_get_permission after insert on public.permissions
  for each row execute function private.owner_roles_get_permission();

insert into public.role_permissions (role_id, tenant_id, permission_key)
select r.id, r.tenant_id, p.key
from public.roles r
join public.tenants t on t.id = r.tenant_id
cross join public.permissions p
where r.name = 'Firma Sahibi'
  and exists (select 1 from public.role_assignments ra
    where ra.role_id = r.id and ra.user_id = t.owner_user_id and ra.scope_type = 'tenant')
on conflict do nothing;
