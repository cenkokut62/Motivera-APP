-- Zimmet screen redesign (doc §10).
-- * assets.warranty_until; asset_assignments.return_condition (ok / damaged / missing).
-- * assign_assets / return_assets: several items in one request, all or nothing. Damaged or missing needs a note.
-- * asset_history: who held an item, for assets.manage.
-- * list_assets adds the holder's unit, status and last day, and the warranty; no 1000 row cut (read in ranges).
-- * "Still with a leaver" now includes people who are leaving, in asset_leavers and overview alike.
-- Backward compatible: save_asset gains a defaulted last argument, list_assets and employee_assets gain last columns.

alter table public.assets add column warranty_until date;
alter table public.asset_assignments add column return_condition text
  check (return_condition in ('ok', 'damaged', 'missing'));

drop function public.save_asset(uuid, uuid, text, text, text, text, text),
  private.save_asset(uuid, uuid, text, text, text, text, text);
create function private.save_asset(p_tenant_id uuid, p_id uuid, p_tag text, p_name text, p_category text,
  p_serial_no text, p_note text, p_warranty_until date default null)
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
    insert into public.assets (tenant_id, tag, name, category, serial_no, note, warranty_until)
    values (p_tenant_id, btrim(p_tag), btrim(p_name), nullif(btrim(p_category), ''), nullif(btrim(p_serial_no), ''),
      nullif(btrim(p_note), ''), p_warranty_until)
    returning id into v_id;
  else
    update public.assets set tag = btrim(p_tag), name = btrim(p_name), category = nullif(btrim(p_category), ''),
      serial_no = nullif(btrim(p_serial_no), ''), note = nullif(btrim(p_note), ''), warranty_until = p_warranty_until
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
create function public.save_asset(p_tenant_id uuid, p_id uuid, p_tag text, p_name text, p_category text,
  p_serial_no text, p_note text, p_warranty_until date default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_asset(p_tenant_id, p_id, p_tag, p_name, p_category, p_serial_no, p_note, p_warranty_until) $$;

-- Each item goes through private.assign_asset: same checks, one notification per item (confirm clears it by id).
create function private.assign_assets(p_asset_ids uuid[], p_employee_id uuid, p_note text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  n integer := 0;
begin
  if coalesce(cardinality(p_asset_ids), 0) not between 1 and 50 then
    raise exception 'Bir ile 50 arası kalem seçin' using errcode = '22023';
  end if;
  for v_id in select distinct x from unnest(p_asset_ids) x order by x loop
    perform private.assign_asset(v_id, p_employee_id, p_note);
    n := n + 1;
  end loop;
  return n;
end
$$;
create function public.assign_assets(p_asset_ids uuid[], p_employee_id uuid, p_note text)
returns integer language sql security invoker set search_path = ''
as $$ select private.assign_assets(p_asset_ids, p_employee_id, p_note) $$;

-- p_items: [{"id": assignment id, "condition": "ok" | "damaged" | "missing", "note": text}]
create function private.return_assets(p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  n integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'Bir ile 50 arası kalem seçin' using errcode = '22023';
  end if;
  for r in select x from jsonb_array_elements(p_items) x order by x ->> 'id' loop
    if coalesce(r ->> 'condition', '') not in ('ok', 'damaged', 'missing') then
      raise exception 'İade durumu seçin' using errcode = '22023';
    end if;
    if r ->> 'condition' <> 'ok' and btrim(coalesce(r ->> 'note', '')) = '' then
      raise exception 'Hasarlı ya da eksik eşyada ne olduğunu yazın' using errcode = '22023';
    end if;
    perform private.return_asset((r ->> 'id')::uuid, r ->> 'note');
    update public.asset_assignments set return_condition = r ->> 'condition' where id = (r ->> 'id')::uuid;
    n := n + 1;
  end loop;
  return n;
end
$$;
create function public.return_assets(p_items jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.return_assets(p_items) $$;

-- Names come from here: assets.manage alone cannot read employee cards.
create function private.asset_history(p_asset_id uuid)
returns table (assignment_id uuid, employee_id uuid, holder_name text, assigned_at timestamptz,
  confirmed_at timestamptz, returned_at timestamptz, note text, return_note text, return_condition text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.assets a
      where a.id = p_asset_id and private.has_permission(a.tenant_id, 'assets.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.id, s.employee_id, e.first_name || ' ' || e.last_name, s.assigned_at, s.confirmed_at, s.returned_at,
    s.note, s.return_note, s.return_condition
  from public.asset_assignments s join public.employees e on e.id = s.employee_id
  where s.asset_id = p_asset_id
  order by s.assigned_at desc
  limit 100;
end
$$;
create function public.asset_history(p_asset_id uuid)
returns table (assignment_id uuid, employee_id uuid, holder_name text, assigned_at timestamptz,
  confirmed_at timestamptz, returned_at timestamptz, note text, return_note text, return_condition text)
language sql stable security invoker set search_path = ''
as $$ select * from private.asset_history(p_asset_id) $$;

drop function public.list_assets(uuid), private.list_assets(uuid);
create function private.list_assets(p_tenant_id uuid)
returns table (id uuid, tag text, name text, category text, serial_no text, note text, status text,
  assignment_id uuid, holder_id uuid, holder_name text, assigned_at timestamptz, confirmed_at timestamptz,
  holder_unit text, holder_status text, holder_leave_on date, warranty_until date)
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
    s.id, s.employee_id, e.first_name || ' ' || e.last_name, s.assigned_at, s.confirmed_at,
    d.name, e.status, case when e.status in ('leaving', 'left') then e.leave_date end, a.warranty_until
  from public.assets a
  left join public.asset_assignments s on s.asset_id = a.id and s.returned_at is null
  left join public.employees e on e.id = s.employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where a.tenant_id = p_tenant_id
  order by a.status = 'retired', lower(a.tag), a.id;
end
$$;
create function public.list_assets(p_tenant_id uuid)
returns table (id uuid, tag text, name text, category text, serial_no text, note text, status text,
  assignment_id uuid, holder_id uuid, holder_name text, assigned_at timestamptz, confirmed_at timestamptz,
  holder_unit text, holder_status text, holder_leave_on date, warranty_until date)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_assets(p_tenant_id) $$;

drop function public.employee_assets(uuid), private.employee_assets(uuid);
create function private.employee_assets(p_employee_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz, note text, return_note text,
  return_condition text)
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
    s.return_note, s.return_condition
  from public.asset_assignments s join public.assets a on a.id = s.asset_id
  where s.employee_id = p_employee_id
  order by s.returned_at is not null, s.assigned_at desc
  limit 200;
end
$$;
create function public.employee_assets(p_employee_id uuid)
returns table (assignment_id uuid, asset_id uuid, tag text, name text, category text, serial_no text,
  assigned_at timestamptz, confirmed_at timestamptz, returned_at timestamptz, note text, return_note text,
  return_condition text)
language sql stable security invoker set search_path = ''
as $$ select * from private.employee_assets(p_employee_id) $$;

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch('private.asset_leavers(uuid)', $p$e.status = 'left'$p$, $p$e.status in ('leaving', 'left')$p$);
select pg_temp.patch('private.overview(uuid)',
  $p$s.returned_at is null and e.status = 'left'$p$, $p$s.returned_at is null and e.status in ('leaving', 'left')$p$);
select pg_temp.patch('private.export_tenant_data(uuid,boolean)',
  $p$'status', a.status, 'note', a.note)$p$,
  $p$'status', a.status, 'note', a.note, 'warranty_until', a.warranty_until)$p$);
select pg_temp.patch('private.export_tenant_data(uuid,boolean)',
  $p$'return_note', s.return_note)$p$, $p$'return_note', s.return_note, 'return_condition', s.return_condition)$p$);

revoke all on function
  private.save_asset(uuid, uuid, text, text, text, text, text, date),
  public.save_asset(uuid, uuid, text, text, text, text, text, date),
  private.assign_assets(uuid[], uuid, text), public.assign_assets(uuid[], uuid, text),
  private.return_assets(jsonb), public.return_assets(jsonb),
  private.asset_history(uuid), public.asset_history(uuid),
  private.list_assets(uuid), public.list_assets(uuid),
  private.employee_assets(uuid), public.employee_assets(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_asset(uuid, uuid, text, text, text, text, text, date),
  public.save_asset(uuid, uuid, text, text, text, text, text, date),
  private.assign_assets(uuid[], uuid, text), public.assign_assets(uuid[], uuid, text),
  private.return_assets(jsonb), public.return_assets(jsonb),
  private.asset_history(uuid), public.asset_history(uuid),
  private.list_assets(uuid), public.list_assets(uuid),
  private.employee_assets(uuid), public.employee_assets(uuid)
  to authenticated;
