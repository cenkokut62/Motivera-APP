-- HQ enters the public holidays (doc §2). The table is shared by every firm; only HQ writes it.
-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.holidays.manage', 'calendar');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.holidays.manage' from public.hq_roles r where r.name = 'Yönetici';

create function private.hq_save_holiday(p_day date, p_name text, p_half_day boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.holidays.manage') then
    raise exception 'hq.holidays.manage required' using errcode = '42501';
  end if;
  insert into public.holidays (day, name, half_day) values (p_day, btrim(p_name), coalesce(p_half_day, false))
  on conflict (day) do update set name = excluded.name, half_day = excluded.half_day;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (null, (select auth.uid()), 'update', 'holidays', p_day::text,
    jsonb_build_object('day', p_day, 'name', btrim(p_name), 'half_day', coalesce(p_half_day, false)));
end
$$;

create function private.hq_delete_holiday(p_day date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.holidays;
begin
  if not private.hq_has_permission('hq.holidays.manage') then
    raise exception 'hq.holidays.manage required' using errcode = '42501';
  end if;
  delete from public.holidays where day = p_day returning * into v;
  if v.day is null then
    return;
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, old_data)
  values (null, (select auth.uid()), 'delete', 'holidays', p_day::text, to_jsonb(v));
end
$$;

create function public.hq_save_holiday(p_day date, p_name text, p_half_day boolean default false) returns void
language sql security invoker set search_path = '' as $$ select private.hq_save_holiday(p_day, p_name, p_half_day) $$;
create function public.hq_delete_holiday(p_day date) returns void
language sql security invoker set search_path = '' as $$ select private.hq_delete_holiday(p_day) $$;

revoke all on function private.hq_save_holiday(date, text, boolean), private.hq_delete_holiday(date),
  public.hq_save_holiday(date, text, boolean), public.hq_delete_holiday(date) from public, anon;
grant execute on function private.hq_save_holiday(date, text, boolean), private.hq_delete_holiday(date),
  public.hq_save_holiday(date, text, boolean), public.hq_delete_holiday(date) to authenticated;
