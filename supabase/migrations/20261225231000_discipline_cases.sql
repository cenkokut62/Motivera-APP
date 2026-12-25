-- The disciplinary process (doc §10): incident, defence request, defence, decision, service. A case is not a
-- penalty: only a served decision that carries one adds an employee_discipline row, which flows count (P-05).
-- HR runs it and records the defence; the person concerned neither sees nor acts on their case here.
-- No statutory period is built in: the defence deadline is entered per case.

create function private.today_tr() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Europe/Istanbul')::date $$;
revoke all on function private.today_tr() from public, anon, authenticated;

create table private.discipline_cases (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  status text not null default 'open'
    check (status in ('open', 'defence_requested', 'defence_done', 'decided', 'served', 'cancelled')),
  incident_on date not null,
  incident bytea not null,
  requested_on date,
  defence_due date,
  defence bytea,
  defence_given boolean,
  defence_on date,
  decision bytea,
  -- null with status decided or served: no penalty.
  kind text check (kind in ('verbal_warning', 'written_warning', 'reprimand', 'pay_cut', 'other')),
  ends_on date,
  decided_on date,
  served_on date,
  served_method text check (served_method in ('hand', 'registered_mail', 'notary', 'electronic')),
  record_id uuid references public.employee_discipline (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index discipline_cases_tenant on private.discipline_cases (tenant_id, status);
create index discipline_cases_employee on private.discipline_cases (employee_id, tenant_id);
create index discipline_cases_record on private.discipline_cases (record_id);
alter table private.discipline_cases enable row level security;
revoke all on private.discipline_cases from public, anon, authenticated;

-- The case when the caller holds the permission on that person and is not that person.
create function private.discipline_case(p_id uuid, p_key text)
returns private.discipline_cases
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases;
begin
  select * into c from private.discipline_cases where id = p_id for update;
  if c.id is null or not private.can_on_employee(c.employee_id, p_key) or private.is_my_employee(c.employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return c;
end
$$;

create function private.discipline_cases(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, status text, incident_on date, defence_due date,
  defence_given boolean, kind text, decided_on date, served_on date)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.employee_id, e.first_name || ' ' || e.last_name, c.status, c.incident_on, c.defence_due,
    c.defence_given, c.kind, c.decided_on, c.served_on
  from private.discipline_cases c
  join public.employees e on e.id = c.employee_id
  where c.tenant_id = p_tenant_id
    and private.can_on_employee(c.employee_id, 'employees.discipline.view')
    and not private.is_my_employee(c.employee_id)
  order by c.created_at desc
$$;

create function private.discipline_case_text(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.discipline_case(p_id, 'employees.discipline.view');
begin
  perform private.audit_payroll(c.tenant_id, 'reveal', 'discipline_cases', c.employee_id, array['discipline']);
  return jsonb_build_object('incident', private.unseal(c.tenant_id, c.incident),
    'defence', private.unseal(c.tenant_id, c.defence), 'decision', private.unseal(c.tenant_id, c.decision));
end
$$;

create function private.open_discipline_case(p_employee_id uuid, p_incident_on date, p_incident text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  tid uuid;
  rid uuid;
  v_text text := nullif(btrim(coalesce(p_incident, '')), '');
begin
  select e.tenant_id into tid from public.employees e
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.discipline.edit')
    and not private.is_my_employee(e.id);
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_text is null or length(v_text) > 4000 or p_incident_on is null or p_incident_on > private.today_tr() then
    raise exception 'Olay tarihini ve tutanağı yazın.' using errcode = 'P0001';
  end if;
  insert into private.discipline_cases (tenant_id, employee_id, incident_on, incident, created_by)
  values (tid, p_employee_id, p_incident_on, private.seal(tid, v_text), (select auth.uid()))
  returning id into rid;
  perform private.audit_payroll(tid, 'insert', 'discipline_cases', p_employee_id, array['discipline']);
  return rid;
end
$$;

-- One entry for every step, so the order is enforced in one place.
create function private.discipline_case_step(p_id uuid, p_step text, p_values jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.discipline_case(p_id, 'employees.discipline.edit');
  v_text text := nullif(btrim(coalesce(p_values ->> 'text', '')), '');
  v_date date := (p_values ->> 'date')::date;
  v_kind text := nullif(p_values ->> 'kind', '');
  v_record uuid;
begin
  if length(v_text) > 4000 then
    raise exception 'Metin en çok 4000 karakter olabilir.' using errcode = 'P0001';
  end if;
  if p_step = 'request' and c.status = 'open' then
    if v_date is null or v_date < private.today_tr() then
      raise exception 'Savunma için bugün ya da sonrası bir son gün seçin.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_requested', requested_on = private.today_tr(),
      defence_due = v_date where id = c.id;
  elsif p_step = 'defence' and c.status = 'defence_requested' then
    if v_text is null or v_date is null or v_date < c.requested_on or v_date > private.today_tr() then
      raise exception 'Savunmayı ve alındığı günü yazın.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_done', defence_given = true, defence_on = v_date,
      defence = private.seal(c.tenant_id, v_text) where id = c.id;
  elsif p_step = 'no_defence' and c.status = 'defence_requested' then
    -- Before the deadline only on a recorded refusal.
    if private.today_tr() <= c.defence_due and v_text is null then
      raise exception 'Süre dolmadı. Kişi savunma vermeyeceğini bildirdiyse nasıl bildirdiğini yazın.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_done', defence_given = false, defence_on = private.today_tr(),
      defence = private.seal(c.tenant_id, v_text) where id = c.id;
  elsif p_step = 'decide' and c.status = 'defence_done' then
    if v_text is null then
      raise exception 'Kararı gerekçesiyle yazın.' using errcode = 'P0001';
    end if;
    if v_kind is not null and (p_values ->> 'ends_on')::date < private.today_tr() then
      raise exception 'Bitiş tarihi karar gününden önce olamaz.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'decided', decision = private.seal(c.tenant_id, v_text),
      kind = v_kind, ends_on = case when v_kind is not null then (p_values ->> 'ends_on')::date end,
      decided_on = private.today_tr() where id = c.id;
  elsif p_step = 'serve' and c.status = 'decided' then
    if v_date is null or v_date < c.decided_on or v_date > private.today_tr() or p_values ->> 'method' is null then
      raise exception 'Tebliğ gününü ve yolunu seçin.' using errcode = 'P0001';
    end if;
    if c.kind is not null then
      insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on, ends_on, note, created_by)
      values (c.tenant_id, c.employee_id, c.kind, c.decided_on, c.ends_on, c.decision, (select auth.uid()))
      returning id into v_record;
    end if;
    update private.discipline_cases set status = 'served', served_on = v_date, served_method = p_values ->> 'method',
      record_id = v_record where id = c.id;
  elsif p_step = 'cancel' and c.status <> 'served' and c.status <> 'cancelled' then
    update private.discipline_cases set status = 'cancelled' where id = c.id;
  else
    raise exception 'Bu adım dosyanın durumuna uymuyor. Sayfayı yenileyin.' using errcode = '55000';
  end if;
  perform private.audit_payroll(c.tenant_id, 'update', 'discipline_cases', c.employee_id, array[p_step]);
end
$$;

create function public.discipline_cases(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, status text, incident_on date, defence_due date,
  defence_given boolean, kind text, decided_on date, served_on date)
language sql stable security invoker set search_path = '' as $$ select * from private.discipline_cases(p_tenant_id) $$;
create function public.discipline_case_text(p_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select private.discipline_case_text(p_id) $$;
create function public.open_discipline_case(p_employee_id uuid, p_incident_on date, p_incident text) returns uuid
language sql security invoker set search_path = ''
as $$ select private.open_discipline_case(p_employee_id, p_incident_on, p_incident) $$;
create function public.discipline_case_step(p_id uuid, p_step text, p_values jsonb default '{}') returns void
language sql security invoker set search_path = '' as $$ select private.discipline_case_step(p_id, p_step, p_values) $$;

revoke all on function private.discipline_case(uuid, text), private.discipline_cases(uuid),
  private.discipline_case_text(uuid), private.open_discipline_case(uuid, date, text),
  private.discipline_case_step(uuid, text, jsonb), public.discipline_cases(uuid), public.discipline_case_text(uuid),
  public.open_discipline_case(uuid, date, text), public.discipline_case_step(uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function private.discipline_cases(uuid), private.discipline_case_text(uuid),
  private.open_discipline_case(uuid, date, text), private.discipline_case_step(uuid, text, jsonb),
  public.discipline_cases(uuid), public.discipline_case_text(uuid),
  public.open_discipline_case(uuid, date, text), public.discipline_case_step(uuid, text, jsonb) to authenticated;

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
  -- Unsent values of these two would otherwise stay: a locked firm's queue is never claimed.
  delete from private.outbox where tenant_id = new.id and channel in ('webhook', 'document');
  delete from private.webhook_endpoints where tenant_id = new.id;
  update public.advances set note = null where tenant_id = new.id;
  delete from private.advance_documents where tenant_id = new.id;
  update public.advance_settlements set note = null where tenant_id = new.id;
  delete from private.iban_requests where tenant_id = new.id;
  delete from private.discipline_cases where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;
