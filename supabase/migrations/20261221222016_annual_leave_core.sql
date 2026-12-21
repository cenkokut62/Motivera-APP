-- Annual leave core (Faz 4, F4.1; doc §10): entitlement, balance and the ledger. The request flow comes in F4.2.
-- * Entitlement follows İş Kanunu md. 53 and is computed, not stored: on each work anniversary the person earns
--   14 days (years 1-5), 20 days (6-14), 26 days (15+); under 18 or from 50 at least 20. The numbers are policy
--   parameters L-01..L-04 of the "Yıllık İzin Yönetmeliği" template; a firm without that policy gets the legal values.
--   Shortcut: changing a parameter recomputes past accruals (no stored accrual rows); revisit if firms need history.
-- * public.leave_entries is the ledger: 'opening' (balance on the go-live date, at most one per person; earlier
--   accruals and entries are ignored), 'adjust' (HR correction, signed) and 'used' (written by the flow engine in
--   F4.2, negative). Unused leave carries over without expiry (decision 2026-12-22).
-- * employees.leave.view / .edit are person-bound (role scopes apply); a person reads their own leave.
--   employee_leave(person) returns the numbers (annual_days = what the next anniversary earns); the card and the mobile app use it.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.leave.view', 'employees'),
  ('employees.leave.edit', 'employees');
-- sync:permissions:end
update public.permissions set scopable = true where key in ('employees.leave.view', 'employees.leave.edit');
update public.role_templates
set permission_keys = permission_keys || array['employees.leave.view', 'employees.leave.edit']
where name = 'İK';

-- Policy template ---------------------------------------------------------------------------------------
insert into public.policy_templates (key, name, summary, body, sort) values
('annual_leave', 'Yıllık İzin Yönetmeliği',
 'Yıllık izin hakedişi (İş Kanunu md. 53), yarım gün izin ve talep kuralları.',
 $body$## 1. Amaç
Bu yönetmelik, çalışanların yıllık ücretli izin hakkını ve izin taleplerinin şartlarını belirler.

## 2. Hakediş
Çalışan, işe giriş tarihinin her yıl dönümünde yıllık izin hakkı kazanır. Gün sayıları kanundaki alt sınırlardan az olamaz; firma daha fazla tanımlayabilir.

## 3. Devir
Kullanılmayan izin sonraki yıla devreder, hak kaybolmaz.$body$, 2)
on conflict (key) do nothing;

insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort) values
('annual_leave', 'L-01', 'İlk 5 yıl hakedişi', 'Hakediş',
 'Hizmet süresi 1 ile 5 yıl (5 dahil) arasında olan çalışan her yıl dönümünde {value} izin kazanır.',
 'Kanuni alt sınır 14 gündür.', 'number', 'gün', null, null, '14', 1),
('annual_leave', 'L-02', '5-15 yıl hakedişi', 'Hakediş',
 'Hizmet süresi 5 yıldan fazla, 15 yıldan az olan çalışan her yıl dönümünde {value} izin kazanır.',
 'Kanuni alt sınır 20 gündür.', 'number', 'gün', null, null, '20', 2),
('annual_leave', 'L-03', '15 yıl ve üzeri hakedişi', 'Hakediş',
 'Hizmet süresi 15 yıl ve üzeri olan çalışan her yıl dönümünde {value} izin kazanır.',
 'Kanuni alt sınır 26 gündür.', 'number', 'gün', null, null, '26', 3),
('annual_leave', 'L-04', '18 yaş altı ve 50 yaş üstü alt sınırı', 'Hakediş',
 'On sekiz yaşından küçük ve elli yaşından büyük çalışana yıllık izin {value} günden az verilmez.',
 'Kanuni alt sınır 20 gündür. Yaş, hak kazanılan yıl dönümündeki yaştır.', 'number', 'gün', null, null, '20', 4),
('annual_leave', 'L-05', 'Yarım gün izin', 'Talep',
 'Yarım gün izin talep edilebilir mi: {value}.',
 'Kapalıysa izin yalnızca tam gün olarak istenir.', 'boolean', null, null, null, 'true', 5)
on conflict (template_key, code) do nothing;

-- Ledger ------------------------------------------------------------------------------------------------
create table public.leave_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('opening', 'adjust', 'used')),
  days numeric(6, 1) not null,
  on_date date not null default current_date,
  run_id uuid references public.flow_runs (id) on delete set null,
  note text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check (days <> 0 or kind = 'opening'),
  check (kind <> 'used' or (days < 0 and run_id is not null))
);
create unique index leave_entries_one_opening on public.leave_entries (employee_id) where kind = 'opening';
create index leave_entries_employee on public.leave_entries (employee_id, on_date desc);
create index leave_entries_tenant on public.leave_entries (tenant_id);
create unique index leave_entries_one_use_per_run on public.leave_entries (run_id) where kind = 'used';

alter table public.leave_entries enable row level security;
grant all on public.leave_entries to service_role;
grant select, insert on public.leave_entries to authenticated;
create policy "leave view reads" on public.leave_entries for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.leave.view') or private.is_my_employee(employee_id));
-- HR writes opening and adjustments; 'used' rows come only from the engine (service role / definer code).
create policy "leave edit adds" on public.leave_entries for insert to authenticated
  with check (kind in ('opening', 'adjust') and private.can_on_employee(employee_id, 'employees.leave.edit'));
create trigger audit_leave_entries after insert or update or delete on public.leave_entries
  for each row execute function private.write_audit_log_redacted();

-- Numbers -----------------------------------------------------------------------------------------------
-- The firm's leave values: the published "annual_leave" policy (with the person's organization override) or the legal defaults.
create function private.leave_params(p_employee uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select '{"L-01": 14, "L-02": 20, "L-03": 26, "L-04": 20, "L-05": true}'::jsonb || coalesce((
    select jsonb_object_agg(p.code, coalesce(o.value, p.value))
    from public.employees e
    join public.policies po on po.tenant_id = e.tenant_id and po.template_key = 'annual_leave'
    join public.policy_versions pv on pv.policy_id = po.id and pv.status = 'published'
    join public.policy_parameters p on p.policy_version_id = pv.id
    left join public.policy_parameter_overrides o on o.parameter_id = p.id and o.organization_id = e.organization_id
    where e.id = p_employee), '{}'::jsonb)
$$;

-- Days earned on the n-th work anniversary.
create function private.leave_days_for(p_n int, p_age int, p_params jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_age is not null and (p_age < 18 or p_age >= 50)
    then greatest(d.days, (p_params ->> 'L-04')::numeric) else d.days end
  from (select (p_params ->> case when p_n <= 5 then 'L-01' when p_n < 15 then 'L-02' else 'L-03' end)::numeric as days) d
$$;

create function private.employee_leave(p_employee uuid)
returns table (accrued numeric, adjusted numeric, used numeric, balance numeric, annual_days numeric,
  next_accrual_on date, hire_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_e public.employees;
  v_birth date;
  v_params jsonb := private.leave_params(p_employee);
  v_open date := (select l.on_date from public.leave_entries l where l.employee_id = p_employee and l.kind = 'opening');
  v_acc numeric := 0;
  v_next date;
  v_nowdays numeric;
  v_n int := 0;
  v_at date;
begin
  select * into v_e from public.employees where id = p_employee;
  select p.birth_date into v_birth from public.employee_personal p where p.employee_id = p_employee;
  if v_e.hire_date is not null then
    loop
      v_n := v_n + 1;
      v_at := (v_e.hire_date + make_interval(years => v_n))::date;
      exit when v_n > 60;
      v_nowdays := private.leave_days_for(v_n, case when v_birth is null then null else extract(year from age(v_at, v_birth))::int end, v_params);
      if v_at > current_date then
        v_next := v_at;
        exit;
      end if;
      if v_open is null or v_at > v_open then
        v_acc := v_acc + v_nowdays;
      end if;
    end loop;
  end if;
  return query
  select v_acc,
    coalesce((select sum(l.days) from public.leave_entries l where l.employee_id = p_employee
      and l.kind in ('opening', 'adjust') and (v_open is null or l.kind = 'opening' or l.on_date >= v_open)), 0),
    coalesce((select -sum(l.days) from public.leave_entries l where l.employee_id = p_employee
      and l.kind = 'used' and (v_open is null or l.on_date >= v_open)), 0),
    v_acc
      + coalesce((select sum(l.days) from public.leave_entries l where l.employee_id = p_employee
        and (v_open is null or l.kind = 'opening' or l.on_date >= v_open)), 0),
    case when v_next is null then null else v_nowdays end, v_next, v_e.hire_date;
end
$$;

create function public.employee_leave(p_employee_id uuid)
returns table (accrued numeric, adjusted numeric, used numeric, balance numeric, annual_days numeric,
  next_accrual_on date, hire_date date)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not (private.can_on_employee(p_employee_id, 'employees.leave.view') or private.is_my_employee(p_employee_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select * from private.employee_leave(p_employee_id);
end
$$;

revoke all on function private.leave_params(uuid), private.leave_days_for(int, int, jsonb), private.employee_leave(uuid),
  public.employee_leave(uuid) from public, anon, authenticated;
grant execute on function private.employee_leave(uuid), public.employee_leave(uuid) to authenticated;
