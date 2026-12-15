-- Special-category data and consent (PR 2.2a-2, doc §6, §17, decision 2026-12-15):
-- * Disability (and rate), blood group and the periodic health check date are special-category (KVKK m.6).
--   They need both the tenant switch (tenants.special_data_enabled, off by default) and the employee's
--   explicit consent. Values are encrypted under the tenant's Vault key (private.seal, PR 2.2a-1).
-- * The employee gives or withdraws consent on mobile; until then HR may record a signed paper consent
--   (date + text version). Withdrawing consent deletes the stored values.
-- * employees.special.view sees the values (each opening is audited, field names only), .edit writes.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.special.view', 'employees'),
  ('employees.special.edit', 'employees');
-- sync:permissions:end

update public.role_templates
set permission_keys = permission_keys || array['employees.special.view', 'employees.special.edit']
where name = 'İK';

alter table public.tenants add column special_data_enabled boolean not null default false;
comment on column public.tenants.special_data_enabled is
  'Özel nitelikli veriler (disability, blood group, health check). Needs employee consent as well.';
grant update (special_data_enabled) on public.tenants to authenticated;

------------------------------------------------------------------------------
-- Consent records (not sensitive themselves; written only through the functions below)
------------------------------------------------------------------------------
create table public.employee_consents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('special_data')),
  version text not null check (length(version) between 1 and 40),
  source text not null check (source in ('mobile', 'paper')),
  given_at timestamptz not null,
  recorded_by uuid,
  withdrawn_at timestamptz,
  withdrawn_by uuid,
  created_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
-- One live consent per employee and kind; withdrawn ones stay as history.
create unique index employee_consents_live_idx on public.employee_consents (employee_id, kind)
  where withdrawn_at is null;
create index employee_consents_employee_tenant_idx on public.employee_consents (employee_id, tenant_id);
create index employee_consents_tenant_idx on public.employee_consents (tenant_id);
alter table public.employee_consents enable row level security;
revoke all on public.employee_consents from anon, authenticated;
grant select on public.employee_consents to authenticated;

-- The employee sees their own; HR with employees.special.view sees the tenant's.
-- The caller's own card; definer because the employee usually cannot read employees (no employees.view).
create function private.is_own_card(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    where e.id = p_employee_id and e.user_id = (select auth.uid()))
$$;
revoke all on function private.is_own_card(uuid) from public, anon;
grant execute on function private.is_own_card(uuid) to authenticated;

create policy employee_consents_select on public.employee_consents for select to authenticated
using (private.has_permission(tenant_id, 'employees.special.view') or private.is_own_card(employee_id));

------------------------------------------------------------------------------
-- Encrypted values
------------------------------------------------------------------------------
create table private.employee_special (
  employee_id uuid primary key,
  tenant_id uuid not null,
  disability bytea,
  disability_rate bytea,
  blood_group bytea,
  health_check_date bytea,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_special_employee_tenant_idx on private.employee_special (employee_id, tenant_id);
create index employee_special_tenant_idx on private.employee_special (tenant_id);
alter table private.employee_special enable row level security;
revoke all on private.employee_special from public, anon, authenticated;

-- Anonymizing the tenant shreds special data too (PR 2.2a-1 trigger, extended).
create or replace function private.shred_anonymized_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.employee_special where tenant_id = new.id;
  delete from private.employee_salaries where tenant_id = new.id;
  delete from private.employee_secure where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;

-- The employee's tenant when the caller holds the permission, the switch is on and consent is live.
create function private.special_tenant(p_employee_id uuid, p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.tenant_id
  from public.employees e
  join public.tenants t on t.id = e.tenant_id
  where e.id = p_employee_id
    and t.special_data_enabled
    and private.has_permission(e.tenant_id, p_key)
    and exists (select 1 from public.employee_consents c
      where c.employee_id = e.id and c.kind = 'special_data' and c.withdrawn_at is null)
$$;

-- Records a consent; an existing live one stays (idempotent).
create function private.record_consent(p_employee_id uuid, p_tenant_id uuid, p_version text, p_source text,
  p_given_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_version is null or length(trim(p_version)) not between 1 and 40 or p_given_at is null
    or p_given_at > now() + interval '1 day' then
    raise exception 'invalid consent' using errcode = '22023';
  end if;
  insert into public.employee_consents (tenant_id, employee_id, kind, version, source, given_at, recorded_by)
  values (p_tenant_id, p_employee_id, 'special_data', trim(p_version), p_source, p_given_at, (select auth.uid()))
  on conflict (employee_id, kind) where withdrawn_at is null do nothing;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'insert', 'employee_consents', p_employee_id::text,
    jsonb_build_object('source', p_source, 'version', trim(p_version)));
end
$$;

-- Withdraws consent and deletes the values it covered.
create function private.withdraw_consent(p_employee_id uuid, p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.employee_consents set withdrawn_at = now(), withdrawn_by = (select auth.uid())
  where employee_id = p_employee_id and kind = 'special_data' and withdrawn_at is null;
  delete from private.employee_special where employee_id = p_employee_id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'delete', 'employee_special', p_employee_id::text,
    '{"reason":"consent_withdrawn"}');
end
$$;

------------------------------------------------------------------------------
-- API (panel)
------------------------------------------------------------------------------

-- Card view. Empty without employees.special.view. Values only while the switch is on and consent is live;
-- returning them is audited as a reveal.
create function public.employee_special(p_employee_id uuid)
returns table (enabled boolean, consent jsonb, disability text, disability_rate int, blood_group text,
  health_check_date date)
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  c jsonb;
  s private.employee_special;
begin
  select tn.* into t from public.employees e join public.tenants tn on tn.id = e.tenant_id
  where e.id = p_employee_id;
  if t.id is null or not private.has_permission(t.id, 'employees.special.view') then
    return;
  end if;
  if not t.special_data_enabled then
    return query select false, null::jsonb, null::text, null::int, null::text, null::date;
    return;
  end if;
  select jsonb_build_object('source', ec.source, 'version', ec.version, 'given_at', ec.given_at) into c
  from public.employee_consents ec
  where ec.employee_id = p_employee_id and ec.kind = 'special_data' and ec.withdrawn_at is null;
  if c is null then
    return query select true, null::jsonb, null::text, null::int, null::text, null::date;
    return;
  end if;
  select * into s from private.employee_special es where es.employee_id = p_employee_id;
  if s.employee_id is not null then
    perform private.audit_payroll(t.id, 'reveal', 'employee_special', p_employee_id, array['special']);
  end if;
  return query select true, c, private.unseal(t.id, s.disability),
    private.unseal(t.id, s.disability_rate)::int, private.unseal(t.id, s.blood_group),
    private.unseal(t.id, s.health_check_date)::date;
end
$$;

-- Writes values: keys present change, null clears. Needs edit permission, the switch and consent.
create function public.set_employee_special(p_employee_id uuid, p_values jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := private.special_tenant(p_employee_id, 'employees.special.edit');
  dis text := p_values ->> 'disability';
  rate text := p_values ->> 'disability_rate';
  blood text := p_values ->> 'blood_group';
  hc text := p_values ->> 'health_check_date';
  changed text[] := array(select k from jsonb_object_keys(p_values) k order by k);
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from unnest(changed) k
    where k not in ('disability', 'disability_rate', 'blood_group', 'health_check_date')) then
    raise exception 'unknown field' using errcode = '22023';
  end if;
  if (dis is not null and dis not in ('none', 'present'))
    or (rate is not null and (rate !~ '^[0-9]{1,3}$' or rate::int not between 1 and 100))
    or (blood is not null and blood not in ('0 Rh+', '0 Rh-', 'A Rh+', 'A Rh-', 'B Rh+', 'B Rh-', 'AB Rh+', 'AB Rh-'))
    or (hc is not null and (hc !~ '^\d{4}-\d{2}-\d{2}$' or hc::date > current_date + 3650)) then
    raise exception 'invalid special data' using errcode = '22023';
  end if;
  if cardinality(changed) = 0 then
    return;
  end if;
  insert into private.employee_special as s
    (employee_id, tenant_id, disability, disability_rate, blood_group, health_check_date, updated_by)
  values (p_employee_id, tid, private.seal(tid, dis), private.seal(tid, rate), private.seal(tid, blood),
    private.seal(tid, hc), (select auth.uid()))
  on conflict (employee_id) do update set
    disability = case when p_values ? 'disability' then excluded.disability else s.disability end,
    disability_rate = case when p_values ? 'disability_rate' then excluded.disability_rate else s.disability_rate end,
    blood_group = case when p_values ? 'blood_group' then excluded.blood_group else s.blood_group end,
    health_check_date = case when p_values ? 'health_check_date' then excluded.health_check_date
      else s.health_check_date end,
    updated_at = now(),
    updated_by = excluded.updated_by;
  perform private.audit_payroll(tid, 'update', 'employee_special', p_employee_id, changed);
end
$$;

-- HR records a signed paper consent, or its withdrawal.
create function public.record_paper_consent(p_employee_id uuid, p_version text, p_signed_on date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := (select e.tenant_id from public.employees e where e.id = p_employee_id);
begin
  if tid is null or not private.has_permission(tid, 'employees.special.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.record_consent(p_employee_id, tid, p_version, 'paper', p_signed_on::timestamptz);
end
$$;

create function public.withdraw_employee_consent(p_employee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := (select e.tenant_id from public.employees e where e.id = p_employee_id);
begin
  if tid is null or not private.has_permission(tid, 'employees.special.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.withdraw_consent(p_employee_id, tid);
end
$$;

------------------------------------------------------------------------------
-- API (mobile): the signed-in employee, on their own card in the given tenant
------------------------------------------------------------------------------
create function public.give_special_consent(p_tenant_id uuid, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp uuid := (select e.id from public.employees e
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left');
begin
  if emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.record_consent(emp, p_tenant_id, p_version, 'mobile', now());
end
$$;

create function public.withdraw_special_consent(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp uuid := (select e.id from public.employees e
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()));
begin
  if emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.withdraw_consent(emp, p_tenant_id);
end
$$;

revoke all on function private.special_tenant(uuid, text),
  private.record_consent(uuid, uuid, text, text, timestamptz), private.withdraw_consent(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.employee_special(uuid), public.set_employee_special(uuid, jsonb),
  public.record_paper_consent(uuid, text, date), public.withdraw_employee_consent(uuid),
  public.give_special_consent(uuid, text), public.withdraw_special_consent(uuid)
  from public, anon;
grant execute on function public.employee_special(uuid), public.set_employee_special(uuid, jsonb),
  public.record_paper_consent(uuid, text, date), public.withdraw_employee_consent(uuid),
  public.give_special_consent(uuid, text), public.withdraw_special_consent(uuid)
  to authenticated;
