-- Assets / zimmet, first part (Faz 4; doc §10): the firm's items, who holds them, digital handover and return.
-- * public.assets: an item with a firm-unique tag (zimmet no), name, category, serial number and a status:
--   in_stock, assigned (derived from an open assignment) or retired (out of use; only an item in stock can be retired).
-- * public.asset_assignments: one row per handover: who, when, by whom, the person's confirmation of receipt (digital
--   handover receipt, confirmed_at) and the return (returned_at, note). At most one open assignment per item.
-- * Permission assets.manage (İK template) manages items and assignments; every person reads their own items
--   (my_assets) and confirms receipt (confirm_asset). A person with an assigned item gets an in-app notification
--   (kind asset_assigned; the push path sends it, text: "Size zimmet verildi" + the item name).
-- * Everything is written through RPCs; the tables are readable by managers. Audit log rows are written for both tables.
-- * Shortcut: no QR label, no category list, no offboarding block and no bulk import yet (later parts).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('assets.manage', 'assets');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['assets.manage'] where name = 'İK';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned'));

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  tag text not null check (length(btrim(tag)) between 1 and 40),
  name text not null check (length(btrim(name)) between 1 and 150),
  category text check (length(category) <= 60),
  serial_no text check (length(serial_no) <= 80),
  note text check (length(note) <= 500),
  status text not null default 'in_stock' check (status in ('in_stock', 'assigned', 'retired')),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (id, tenant_id)
);
create unique index assets_tag_per_tenant on public.assets (tenant_id, lower(btrim(tag)));
create index assets_tenant on public.assets (tenant_id, status);

create table public.asset_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  asset_id uuid not null,
  employee_id uuid not null,
  assigned_at timestamptz not null default now(),
  assigned_by uuid default auth.uid(),
  note text check (length(note) <= 300),
  confirmed_at timestamptz,
  returned_at timestamptz,
  returned_by uuid,
  return_note text check (length(return_note) <= 300),
  foreign key (asset_id, tenant_id) references public.assets (id, tenant_id) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check (returned_at is null or returned_at >= assigned_at)
);
create unique index asset_one_open_assignment on public.asset_assignments (asset_id) where returned_at is null;
create index asset_assignments_employee on public.asset_assignments (employee_id, assigned_at desc);

alter table public.assets enable row level security;
alter table public.asset_assignments enable row level security;
revoke all on public.assets, public.asset_assignments from anon, authenticated;
grant all on public.assets, public.asset_assignments to service_role;
grant select on public.assets, public.asset_assignments to authenticated;
create policy assets_manager_read on public.assets for select to authenticated
  using (private.has_permission(tenant_id, 'assets.manage'));
create policy asset_assignments_manager_read on public.asset_assignments for select to authenticated
  using (private.has_permission(tenant_id, 'assets.manage'));
create trigger audit_assets after insert or update or delete on public.assets
  for each row execute function private.write_audit_log_redacted();
create trigger audit_asset_assignments after insert or update or delete on public.asset_assignments
  for each row execute function private.write_audit_log_redacted();

create function private.save_asset(p_tenant_id uuid, p_id uuid, p_tag text, p_name text, p_category text,
  p_serial_no text, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := p_id;
begin
  if not private.has_permission(p_tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.assets (tenant_id, tag, name, category, serial_no, note)
    values (p_tenant_id, btrim(p_tag), btrim(p_name), nullif(btrim(p_category), ''), nullif(btrim(p_serial_no), ''),
      nullif(btrim(p_note), ''))
    returning id into v_id;
  else
    update public.assets set tag = btrim(p_tag), name = btrim(p_name), category = nullif(btrim(p_category), ''),
      serial_no = nullif(btrim(p_serial_no), ''), note = nullif(btrim(p_note), '')
    where id = v_id and tenant_id = p_tenant_id and status <> 'retired';
    if not found then
      raise exception 'Zimmet kalemi bulunamadı ya da kullanım dışı' using errcode = '22023';
    end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Bu zimmet numarası zaten kullanılıyor' using errcode = '23505';
end
$$;

create function private.assign_asset(p_asset_id uuid, p_employee_id uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assets;
  v_id uuid;
begin
  select * into a from public.assets where id = p_asset_id for update;
  if a.id is null or not private.has_permission(a.tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if a.status <> 'in_stock' then
    raise exception 'Bu kalem depoda değil' using errcode = '22023';
  end if;
  if not exists (select 1 from public.employees e
      where e.id = p_employee_id and e.tenant_id = a.tenant_id and e.status <> 'left') then
    raise exception 'Çalışan bulunamadı' using errcode = '22023';
  end if;
  insert into public.asset_assignments (tenant_id, asset_id, employee_id, note)
  values (a.tenant_id, a.id, p_employee_id, nullif(btrim(p_note), ''))
  returning id into v_id;
  update public.assets set status = 'assigned' where id = a.id;
  insert into public.notifications (tenant_id, employee_id, kind, data)
  values (a.tenant_id, p_employee_id, 'asset_assigned', jsonb_build_object('title', a.name, 'assignment_id', v_id));
  return v_id;
end
$$;

create function private.return_asset(p_assignment_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.asset_assignments;
begin
  select * into s from public.asset_assignments where id = p_assignment_id for update;
  if s.id is null or not private.has_permission(s.tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.returned_at is not null then
    raise exception 'Bu zimmet zaten iade alınmış' using errcode = '22023';
  end if;
  update public.asset_assignments set returned_at = now(), returned_by = (select auth.uid()),
    return_note = nullif(btrim(p_note), '') where id = s.id;
  update public.assets set status = 'in_stock' where id = s.asset_id;
end
$$;

create function private.retire_asset(p_asset_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.assets;
begin
  select * into a from public.assets where id = p_asset_id for update;
  if a.id is null or not private.has_permission(a.tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if a.status <> 'in_stock' then
    raise exception 'Yalnızca depodaki kalem kullanım dışı bırakılır' using errcode = '22023';
  end if;
  update public.assets set status = 'retired' where id = a.id;
end
$$;

-- The person confirms they received the item (digital handover receipt).
create function private.confirm_asset(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.asset_assignments;
begin
  select a.* into s from public.asset_assignments a
  join public.employees e on e.id = a.employee_id
  where a.id = p_assignment_id and e.user_id = (select auth.uid()) and e.status <> 'left' for update of a;
  if s.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if s.returned_at is not null then
    raise exception 'Bu zimmet iade edilmiş' using errcode = '22023';
  end if;
  update public.asset_assignments set confirmed_at = coalesce(confirmed_at, now()) where id = s.id;
  update public.notifications set read_at = now()
  where employee_id = s.employee_id and kind = 'asset_assigned' and read_at is null
    and data ->> 'assignment_id' = s.id::text;
end
$$;

create function private.list_assets(p_tenant_id uuid)
returns table (id uuid, tag text, name text, category text, serial_no text, note text, status text,
  assignment_id uuid, holder_id uuid, holder_name text, assigned_at timestamptz, confirmed_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select a.id, a.tag, a.name, a.category, a.serial_no, a.note, a.status,
    s.id, s.employee_id, e.first_name || ' ' || e.last_name, s.assigned_at, s.confirmed_at
  from public.assets a
  left join public.asset_assignments s on s.asset_id = a.id and s.returned_at is null
  left join public.employees e on e.id = s.employee_id
  where a.tenant_id = p_tenant_id
  order by a.status = 'retired', lower(a.tag)
  limit 1000;
end
$$;

-- A person's items, open first: managers read anyone's, a person reads their own.
create function private.employee_assets(p_employee_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz, note text, return_note text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not (private.is_my_employee(p_employee_id)
      or exists (select 1 from public.employees x
        where x.id = p_employee_id and private.has_permission(x.tenant_id, 'assets.manage'))) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.id, a.id, a.tag, a.name, a.category, a.serial_no, s.assigned_at, s.confirmed_at, s.returned_at, s.note,
    s.return_note
  from public.asset_assignments s join public.assets a on a.id = s.asset_id
  where s.employee_id = p_employee_id
  order by s.returned_at is not null, s.assigned_at desc
  limit 200;
end
$$;

create function private.my_assets(p_tenant_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, note text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, a.id, a.tag, a.name, a.category, a.serial_no, s.assigned_at, s.confirmed_at, s.note
  from public.asset_assignments s
  join public.assets a on a.id = s.asset_id
  join public.employees e on e.id = s.employee_id
  where s.tenant_id = p_tenant_id and s.returned_at is null and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by s.assigned_at desc
$$;

create function public.save_asset(p_tenant_id uuid, p_id uuid, p_tag text, p_name text, p_category text,
  p_serial_no text, p_note text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_asset(p_tenant_id, p_id, p_tag, p_name, p_category, p_serial_no, p_note) $$;
create function public.assign_asset(p_asset_id uuid, p_employee_id uuid, p_note text)
returns uuid language sql security invoker set search_path = ''
as $$ select private.assign_asset(p_asset_id, p_employee_id, p_note) $$;
create function public.return_asset(p_assignment_id uuid, p_note text)
returns void language sql security invoker set search_path = ''
as $$ select private.return_asset(p_assignment_id, p_note) $$;
create function public.retire_asset(p_asset_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.retire_asset(p_asset_id) $$;
create function public.confirm_asset(p_assignment_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.confirm_asset(p_assignment_id) $$;
create function public.list_assets(p_tenant_id uuid)
returns table (id uuid, tag text, name text, category text, serial_no text, note text, status text,
  assignment_id uuid, holder_id uuid, holder_name text, assigned_at timestamptz, confirmed_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_assets(p_tenant_id) $$;
create function public.employee_assets(p_employee_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz, note text, return_note text)
language sql stable security invoker set search_path = ''
as $$ select * from private.employee_assets(p_employee_id) $$;
create function public.my_assets(p_tenant_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, note text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_assets(p_tenant_id) $$;

revoke all on function
  private.save_asset(uuid, uuid, text, text, text, text, text), private.assign_asset(uuid, uuid, text),
  private.return_asset(uuid, text), private.retire_asset(uuid), private.confirm_asset(uuid),
  private.list_assets(uuid), private.employee_assets(uuid), private.my_assets(uuid),
  public.save_asset(uuid, uuid, text, text, text, text, text), public.assign_asset(uuid, uuid, text),
  public.return_asset(uuid, text), public.retire_asset(uuid), public.confirm_asset(uuid),
  public.list_assets(uuid), public.employee_assets(uuid), public.my_assets(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_asset(uuid, uuid, text, text, text, text, text), private.assign_asset(uuid, uuid, text),
  private.return_asset(uuid, text), private.retire_asset(uuid), private.confirm_asset(uuid),
  private.list_assets(uuid), private.employee_assets(uuid), private.my_assets(uuid),
  public.save_asset(uuid, uuid, text, text, text, text, text), public.assign_asset(uuid, uuid, text),
  public.return_asset(uuid, text), public.retire_asset(uuid), public.confirm_asset(uuid),
  public.list_assets(uuid), public.employee_assets(uuid), public.my_assets(uuid)
  to authenticated;
