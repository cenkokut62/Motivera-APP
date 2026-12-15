-- Panel access is only a role permission (PR 2.5d, doc §6). Every card already has its account
-- (PR 2.5c), so the card-based invite and acceptance of PR 2.5b go: roles are assigned on the card
-- (role_assignments, members.edit and the grant rule, unchanged). When this was written the live
-- database had no open invitation and no member without a password.

select cron.unschedule('expired-member-invitations');

drop function public.accept_member_invitation(text);
drop function public.create_member_invitation(uuid, uuid, uuid, uuid[], uuid, text, text);
drop function public.add_invited_member(uuid, uuid, uuid, uuid[], uuid);
drop function public.invite_check(text, uuid, uuid[]);
drop function private.join_member(uuid, uuid, uuid, uuid[], uuid);
drop function private.join_conflict(uuid, uuid, uuid);
drop table public.member_invitations;

------------------------------------------------------------------------------
-- "Panele girebilenler" on the personnel list: cards whose account may sign in to this tenant's
-- panel (the owner, or a role holding panel.access). employees.view, like the list itself.
------------------------------------------------------------------------------
create function public.panel_employee_ids(p_tenant_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id
  from public.employees e
  join public.tenants t on t.id = e.tenant_id
  where e.tenant_id = p_tenant_id
    and e.user_id is not null
    and private.has_permission(p_tenant_id, 'employees.view')
    and (e.user_id = t.owner_user_id
      or exists (
        select 1 from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id
        where ra.tenant_id = p_tenant_id and ra.user_id = e.user_id
          and rp.permission_key = 'panel.access'))
$$;

revoke all on function public.panel_employee_ids(uuid) from public, anon;
grant execute on function public.panel_employee_ids(uuid) to authenticated;
