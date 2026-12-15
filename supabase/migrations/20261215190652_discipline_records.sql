-- Discipline records on the personnel card (CSV "Disiplin Kayıtları", decision 2026-12-15).
-- * Date, type and end date stay readable: the flow engine checks them (avans P-05: an active penalty
--   in the last N months). The description is encrypted under the tenant key (private.seal).
-- * employees.discipline.view lists the records and opens a description (each opening is audited,
--   field name only); employees.discipline.edit adds, changes and deletes. Both are person-bound,
--   so role scopes apply. Default HR role.
-- * Writes go through functions only (sealing needs the key); no direct insert/update/delete.
-- The tutanak → savunma → karar → tebliğ process comes with the discipline module (phase 6).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.discipline.view', 'employees'),
  ('employees.discipline.edit', 'employees');
-- sync:permissions:end
update public.permissions set scopable = true
where key in ('employees.discipline.view', 'employees.discipline.edit');

update public.role_templates
set permission_keys = permission_keys || array['employees.discipline.view', 'employees.discipline.edit']
where name = 'İK';

create table public.employee_discipline (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null
    check (kind in ('verbal_warning', 'written_warning', 'reprimand', 'pay_cut', 'other')),
  issued_on date not null,
  -- Empty: in force with no set end. Active (P-05) = not ended and issued within the period.
  ends_on date check (ends_on is null or ends_on >= issued_on),
  note bytea,
  has_note boolean generated always as (note is not null) stored,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_discipline_employee_idx on public.employee_discipline (employee_id, tenant_id, issued_on desc);
create index employee_discipline_tenant_idx on public.employee_discipline (tenant_id);

alter table public.employee_discipline enable row level security;
grant all on public.employee_discipline to service_role;
-- The sealed note is never selected directly; discipline_note() opens it.
grant select (id, tenant_id, employee_id, kind, issued_on, ends_on, has_note, created_at, updated_at)
  on public.employee_discipline to authenticated;

create policy "discipline view reads records" on public.employee_discipline for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.discipline.view'));

create trigger notify_access_change after insert or update or delete on public.employee_discipline
  for each row execute function private.notify_access_change();

-- Anonymizing the tenant removes the records too (extends the 2.2a trigger).
create or replace function private.shred_anonymized_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.employee_discipline where tenant_id = new.id;
  delete from private.employee_special where tenant_id = new.id;
  delete from private.employee_salaries where tenant_id = new.id;
  delete from private.employee_secure where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;

------------------------------------------------------------------------------
-- API (panel)
------------------------------------------------------------------------------

-- Adds (p_id null) or changes a record. Returns its id.
create function public.save_discipline_record(p_employee_id uuid, p_id uuid, p_kind text,
  p_issued_on date, p_ends_on date, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid;
  rid uuid := p_id;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select e.tenant_id into tid from public.employees e
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.discipline.edit');
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(v_note) > 2000 then
    raise exception 'Açıklama en çok 2000 karakter olabilir.' using errcode = 'P0001';
  end if;
  if p_issued_on is null or p_issued_on > current_date then
    raise exception 'Karar tarihi bugünden sonra olamaz.' using errcode = 'P0001';
  end if;
  if rid is null then
    insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on, ends_on, note, created_by)
    values (tid, p_employee_id, p_kind, p_issued_on, p_ends_on, private.seal(tid, v_note), (select auth.uid()))
    returning id into rid;
    perform private.audit_payroll(tid, 'insert', 'employee_discipline', p_employee_id, array['discipline']);
  else
    update public.employee_discipline set kind = p_kind, issued_on = p_issued_on, ends_on = p_ends_on,
      note = private.seal(tid, v_note), updated_at = now()
    where id = rid and employee_id = p_employee_id;
    if not found then
      raise exception 'not found' using errcode = 'P0002';
    end if;
    perform private.audit_payroll(tid, 'update', 'employee_discipline', p_employee_id, array['discipline']);
  end if;
  return rid;
end
$$;

create function public.delete_discipline_record(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.employee_discipline;
begin
  select * into r from public.employee_discipline d
  where d.id = p_id and private.can_on_employee(d.employee_id, 'employees.discipline.edit');
  if r.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.employee_discipline where id = p_id;
  perform private.audit_payroll(r.tenant_id, 'delete', 'employee_discipline', r.employee_id, array['discipline']);
end
$$;

-- Opens one description; audited as a reveal.
create function public.discipline_note(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.employee_discipline;
begin
  select * into r from public.employee_discipline d
  where d.id = p_id and private.can_on_employee(d.employee_id, 'employees.discipline.view');
  if r.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if r.note is null then
    return null;
  end if;
  perform private.audit_payroll(r.tenant_id, 'reveal', 'employee_discipline', r.employee_id,
    array['discipline_note']);
  return private.unseal(r.tenant_id, r.note);
end
$$;

revoke all on function public.save_discipline_record(uuid, uuid, text, date, date, text),
  public.delete_discipline_record(uuid), public.discipline_note(uuid) from public, anon;
grant execute on function public.save_discipline_record(uuid, uuid, text, date, date, text),
  public.delete_discipline_record(uuid), public.discipline_note(uuid) to authenticated;
