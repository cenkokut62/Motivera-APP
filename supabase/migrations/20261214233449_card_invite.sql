-- Panel access starts from the personnel card (PR 2.5b, doc §6). The BFF (service_role) invites:
-- a new address gets the Supabase invite and is linked at once; an account that already signed in
-- somewhere (another tenant) gets an invitation e-mail and is linked only when it accepts.
-- Every member must have a card in the tenant (checked at commit).

------------------------------------------------------------------------------
-- Pending invitations of existing accounts. The token is e-mailed; only its hash is stored.
------------------------------------------------------------------------------
create table public.member_invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Shown on the card while the invitation waits; the invitee is not a member yet, so no profile is readable.
  email text not null,
  role_ids uuid[] not null,
  token_hash text not null unique,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  -- One open invitation per card; sending again replaces it.
  unique (employee_id)
);

create index member_invitations_tenant_idx on public.member_invitations (tenant_id);
create index member_invitations_user_idx on public.member_invitations (user_id);
create index member_invitations_created_by_idx on public.member_invitations (created_by);

alter table public.member_invitations enable row level security;
revoke all on public.member_invitations from anon, authenticated;
-- No token_hash for the client.
grant select (id, tenant_id, employee_id, email, created_at, expires_at)
  on public.member_invitations to authenticated;
grant delete on public.member_invitations to authenticated;
grant all on public.member_invitations to service_role;

create policy "members.invite reads invitations" on public.member_invitations for select to authenticated
  using (private.has_permission(tenant_id, 'members.invite'));
create policy "members.invite cancels invitations" on public.member_invitations for delete to authenticated
  using (private.has_permission(tenant_id, 'members.invite'));

------------------------------------------------------------------------------
-- Checks (as the inviter): may invite, may grant every role, one role opens the panel,
-- the card is in this tenant, has not left and is not tied to another account. Returns the
-- tenant and the card's name; no row when refused.
------------------------------------------------------------------------------
drop function public.invite_check(text, uuid[]);

create function public.invite_check(p_slug text, p_employee_id uuid, p_role_ids uuid[])
returns table (tenant_id uuid, tenant_name text, full_name text, card_user_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.name, e.first_name || ' ' || e.last_name, e.user_id
  from public.tenants t
  join public.employees e on e.tenant_id = t.id and e.id = p_employee_id and e.status <> 'left'
  where t.slug = p_slug
    and private.has_permission(t.id, 'members.invite')
    and coalesce(array_length(p_role_ids, 1), 0) = (
      select count(*) from public.roles r
      where r.tenant_id = t.id and r.id = any (p_role_ids) and private.can_grant_role(t.id, r.id)
    )
    and exists (
      select 1 from public.role_permissions rp
      where rp.tenant_id = t.id and rp.role_id = any (p_role_ids) and rp.permission_key = 'panel.access'
    )
$$;

revoke all on function public.invite_check(text, uuid, uuid[]) from public, anon;
grant execute on function public.invite_check(text, uuid, uuid[]) to authenticated;

------------------------------------------------------------------------------
-- Why this person cannot join with this card, or null: already_member | card_left | card_taken | user_has_card.
------------------------------------------------------------------------------
create function private.join_conflict(p_tenant_id uuid, p_user_id uuid, p_employee_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = p_user_id)
      then 'already_member'
    when not exists (select 1 from public.employees e where e.id = p_employee_id and e.tenant_id = p_tenant_id
        and e.status <> 'left')
      then 'card_left'
    when exists (select 1 from public.employees e where e.id = p_employee_id and e.user_id <> p_user_id)
      then 'card_taken'
    when exists (select 1 from public.employees e where e.tenant_id = p_tenant_id and e.user_id = p_user_id
        and e.id <> p_employee_id)
      then 'user_has_card'
  end
$$;

-- Member + card link + roles in one step: 'added' or the conflict.
create function private.join_member(
  p_tenant_id uuid, p_user_id uuid, p_employee_id uuid, p_role_ids uuid[], p_actor uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  conflict text := private.join_conflict(p_tenant_id, p_user_id, p_employee_id);
begin
  if conflict is not null then
    return conflict;
  end if;
  update public.employees set user_id = p_user_id where id = p_employee_id and tenant_id = p_tenant_id;
  insert into public.tenant_members (tenant_id, user_id) values (p_tenant_id, p_user_id);
  insert into public.role_assignments (tenant_id, user_id, role_id, created_by)
  select p_tenant_id, p_user_id, r.id, p_actor
  from public.roles r where r.tenant_id = p_tenant_id and r.id = any (p_role_ids);
  delete from public.member_invitations where employee_id = p_employee_id;
  return 'added';
end
$$;

revoke all on function private.join_conflict(uuid, uuid, uuid), private.join_member(uuid, uuid, uuid, uuid[], uuid)
  from public, anon, authenticated;

drop function public.add_invited_member(uuid, uuid, uuid[], uuid);

-- New address (Supabase invite sent): joins at once; setting the password is the acceptance.
create function public.add_invited_member(
  p_tenant_id uuid, p_user_id uuid, p_employee_id uuid, p_role_ids uuid[], p_actor uuid
)
returns text
language sql
security definer
set search_path = ''
as $$
  select private.join_member(p_tenant_id, p_user_id, p_employee_id, p_role_ids, p_actor)
$$;

-- Existing account: stores the invitation; the BFF e-mails the token. 'invited' or the conflict.
create function public.create_member_invitation(
  p_tenant_id uuid, p_user_id uuid, p_employee_id uuid, p_role_ids uuid[], p_actor uuid,
  p_email text, p_token_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  conflict text := private.join_conflict(p_tenant_id, p_user_id, p_employee_id);
begin
  if conflict is not null then
    return conflict;
  end if;
  insert into public.member_invitations (tenant_id, employee_id, user_id, email, role_ids, token_hash, created_by)
  values (p_tenant_id, p_employee_id, p_user_id, p_email, p_role_ids, p_token_hash, p_actor)
  on conflict (employee_id) do update set user_id = excluded.user_id, email = excluded.email,
    role_ids = excluded.role_ids, token_hash = excluded.token_hash, created_by = excluded.created_by,
    created_at = now(), expires_at = now() + interval '7 days';
  return 'invited';
end
$$;

-- The e-mailed link proves the address. Single use; the slug lets the page send the person to sign in.
create function public.accept_member_invitation(p_token_hash text)
returns table (slug text, result text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  inv public.member_invitations;
begin
  delete from public.member_invitations i where i.token_hash = p_token_hash returning * into inv;
  if inv.id is null or inv.expires_at < now() then
    return;
  end if;
  return query select t.slug,
    private.join_member(inv.tenant_id, inv.user_id, inv.employee_id, inv.role_ids, inv.created_by)
  from public.tenants t where t.id = inv.tenant_id;
end
$$;

revoke all on function public.add_invited_member(uuid, uuid, uuid, uuid[], uuid),
  public.create_member_invitation(uuid, uuid, uuid, uuid[], uuid, text, text),
  public.accept_member_invitation(text) from public, anon, authenticated;
grant execute on function public.add_invited_member(uuid, uuid, uuid, uuid[], uuid),
  public.create_member_invitation(uuid, uuid, uuid, uuid[], uuid, text, text),
  public.accept_member_invitation(text) to service_role;

------------------------------------------------------------------------------
-- Every member has a card in the tenant (doc §6). Deferred: signup and invites add the member
-- and the card link in the same transaction.
------------------------------------------------------------------------------
create function private.member_has_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.tenant_members m where m.tenant_id = new.tenant_id and m.user_id = new.user_id)
    and not exists (select 1 from public.employees e where e.tenant_id = new.tenant_id and e.user_id = new.user_id) then
    raise exception 'Her yetkilinin bu firmada bir personel kartı olmalı.' using errcode = 'P0001';
  end if;
  return null;
end
$$;

revoke all on function private.member_has_card() from public, anon, authenticated;

create constraint trigger tenant_members_need_card after insert on public.tenant_members
  deferrable initially deferred
  for each row execute function private.member_has_card();

-- Expired invitations hold an e-mail address with no purpose left (KVKK §17): removed daily.
select cron.schedule('expired-member-invitations', '17 3 * * *',
  $$delete from public.member_invitations where expires_at < now()$$);
