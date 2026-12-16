-- Signup builds nothing the firm did not ask for (decision 2026-12-16):
-- * no template roles and no organization; the firm creates its own roles and structure,
-- * the owner gets one role, "Firma Sahibi", holding every permission,
-- * the owner's card has no organization and no position: the owner is outside the org chart
--   until someone places the card in a position. Every other card still needs a position.

alter table public.employees
  alter column organization_id drop not null,
  alter column position_id drop not null,
  add constraint employees_position_org_check check ((position_id is null) = (organization_id is null));

create or replace function private.inherit_employee_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name <> 'employees' then
    select e.tenant_id into new.tenant_id from public.employees e where e.id = new.employee_id;
  elsif new.position_id is not null then
    select p.tenant_id, p.organization_id into new.tenant_id, new.organization_id
    from public.positions p where p.id = new.position_id;
  else
    -- shortcut: checked on the card only; a later owner transfer leaves the old owner's card as is.
    if not exists (select 1 from public.tenants t
        where t.id = new.tenant_id and t.owner_user_id = new.user_id) then
      raise exception 'Pozisyon zorunludur' using errcode = '23502';
    end if;
    new.organization_id := null;
    new.location_id := null;
  end if;
  return new;
end
$$;

drop trigger inherit_tenant on public.employees;
create trigger inherit_tenant before insert or update of position_id, user_id on public.employees
  for each row execute function private.inherit_employee_tenant();

create or replace function private.create_owner_card(p_tenant_id uuid, p_user_id uuid, p_phone text, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp uuid;
  v_name text;
begin
  select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1))
  into v_name from auth.users u where u.id = p_user_id;

  insert into public.employees (tenant_id, user_id, employee_no, first_name, last_name, hire_date,
    hire_date_verified, contract_type)
  values (
    p_tenant_id, p_user_id, '1',
    left(coalesce(nullif(regexp_replace(v_name, '\s+\S+$', ''), v_name), v_name), 100),
    -- One-word names: the card shows "-" until the owner fixes it.
    left(case when v_name ~ '\s' then substring(v_name from '\S+$') else '-' end, 100),
    current_date, false, 'indefinite'
  )
  returning id into v_emp;
  insert into public.employee_personal (employee_id, mobile_phone) values (v_emp, p_phone);
  return v_emp;
end
$$;

create or replace function public.create_tenant_with_owner(p_name text, p_slug text, p_owner_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_role uuid;
begin
  insert into public.tenants (name, slug, owner_user_id, trial_ends_at)
  values (p_name, p_slug, p_owner_user_id, now() + interval '14 days')
  returning id into v_tenant;
  insert into public.tenant_members (tenant_id, user_id) values (v_tenant, p_owner_user_id);

  insert into public.roles (tenant_id, name, description)
  values (v_tenant, 'Firma Sahibi', 'Firmanın tüm yetkileri. Kayıtta firma sahibine verilir.')
  returning id into v_role;
  -- shortcut: keys added by later migrations are not added here; the owner holds them anyway
  -- (has_permission), only the role's list in the panel lags. Backfill if firms rely on the list.
  insert into public.role_permissions (role_id, tenant_id, permission_key)
  select v_role, v_tenant, p.key from public.permissions p;
  insert into public.role_assignments (tenant_id, user_id, role_id) values (v_tenant, p_owner_user_id, v_role);
  return v_tenant;
end
$$;

comment on function private.seed_tenant_roles(uuid) is
  'Not called at signup since 2026-12-16 (firms create their own roles). Kept for test fixtures.';
