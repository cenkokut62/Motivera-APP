-- Leaving the firm is its own action (decision doc §6): a permission of its own, enforced on the card whatever writes
-- it, and "Ayrılış sürecinde" closes by itself the day after the last day.

-- sync:permissions:start
insert into public.permissions (key, module) values ('employees.offboard', 'employees');
-- sync:permissions:end
update public.permissions set scopable = true where key = 'employees.offboard';

-- Whoever could edit cards could already do this.
update public.role_templates set permission_keys = permission_keys || array['employees.offboard']
where 'employees.edit' = any (permission_keys);
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, 'employees.offboard' from public.role_permissions p
where p.permission_key = 'employees.edit'
on conflict do nothing;

create function private.guard_employee_exit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out boolean := new.status in ('leaving', 'left');
  v_was boolean := false;
begin
  if tg_op = 'UPDATE' then
    if (new.status, new.leave_date, new.leave_reason) is not distinct from (old.status, old.leave_date, old.leave_reason) then
      return new;
    end if;
    v_was := old.status in ('leaving', 'left');
  end if;
  -- The daily switch, the BFF and migrations have no user.
  if not (v_out or v_was) or (select auth.uid()) is null then
    return new;
  end if;
  if not (private.has_permission(new.tenant_id, 'employees.offboard')
      or (tg_op = 'UPDATE' and private.scoped_access(new.id, 'employees.offboard'))) then
    raise exception 'İşten ayırma yetkiniz yok.' using errcode = '42501';
  end if;
  if v_out then
    if new.leave_date is null or new.leave_reason is null then
      raise exception 'Ayrılış tarihi ve SGK çıkış kodu gerekli.' using errcode = '22023';
    end if;
    -- "left" ends the person's access at once, so it cannot be for a day still to come.
    if new.status = 'left' and new.leave_date > (now() at time zone 'Europe/Istanbul')::date then
      raise exception 'İleri tarihli ayrılışta durum “Ayrılış sürecinde” olur.' using errcode = '22023';
    end if;
    if exists (select 1 from public.tenants t where t.id = new.tenant_id and t.owner_user_id = new.user_id) then
      raise exception 'Firma sahibi ayrıldı olarak işaretlenemez. Önce sahipliği devredin.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end
$$;

create trigger employees_guard_exit before insert or update of status, leave_date, leave_reason on public.employees
  for each row execute function private.guard_employee_exit();

-- The day after the last day. One card that cannot be closed must not stop the others.
create function private.run_leavers()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select id from public.employees
    where status = 'leaving' and leave_reason is not null
      and leave_date < (now() at time zone 'Europe/Istanbul')::date
  loop
    begin
      update public.employees set status = 'left' where id = v_id;
    exception when others then
      raise warning 'run_leavers: employee %, %', v_id, sqlstate;
    end;
  end loop;
end
$$;

revoke all on function private.guard_employee_exit(), private.run_leavers() from public;

-- 00:05 in Istanbul.
select cron.schedule('leavers', '5 21 * * *', 'select private.run_leavers()');
