-- Assets, bulk add in one request: all rows or none, the error names the line.
-- Rows: jsonb array of {tag, name, category, serial_no}; at most 200. Each row goes through private.save_asset, so
-- the permission check, the unique tag rule and the audit log are the same as adding one by one.
create function private.import_assets(p_tenant_id uuid, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  i integer := 0;
begin
  if not private.has_permission(p_tenant_id, 'assets.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 200 then
    raise exception 'Bir ile 200 arası satır gerekli' using errcode = '22023';
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    begin
      perform private.save_asset(p_tenant_id, null, r ->> 'tag', r ->> 'name', r ->> 'category', r ->> 'serial_no', null);
    exception when others then
      raise exception 'Satır %: %', i, case sqlstate
        when '23505' then 'Bu zimmet numarası zaten kullanılıyor'
        when '23502' then 'Zimmet numarası ve ad gerekli'
        when '23514' then 'Zimmet numarası ve ad gerekli, uzunluk sınırını aşmayın'
        else sqlerrm end using errcode = '22023';
    end;
  end loop;
  return i;
end
$$;

create function public.import_assets(p_tenant_id uuid, p_rows jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.import_assets(p_tenant_id, p_rows) $$;

revoke all on function private.import_assets(uuid, jsonb), public.import_assets(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.import_assets(uuid, jsonb), public.import_assets(uuid, jsonb) to authenticated;
