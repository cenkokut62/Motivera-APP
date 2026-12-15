-- Payroll and bank data, encrypted (PR 2.2a-1, doc §6 "Şifreleme", §17, decisions 2026-12-15):
-- * TCKN, IBAN and the dated salary history are encrypted with pgcrypto (pgp_sym_encrypt, AES-256) under a
--   per-tenant data key kept in Supabase Vault. Only private functions read the key; no plaintext column exists.
-- * The tenant switch "Ücret ve banka bilgileri" (tenants.payroll_data_enabled) is off by default; no employee
--   consent is asked (contract and legal duty). Off keeps the data but blocks every read and write.
-- * employees.payroll.view sees masked values, .reveal opens a value (each opening is audited, field name only),
--   .edit writes. The client never reads the tables: they live in the private schema with RLS and no policy.
-- * Deleting the tenant, or anonymizing it, deletes its key: its encrypted data cannot be opened again,
--   backups included. A database backup carries no key at all (vault is not dumped; its root key stays in
--   Supabase); keys are exported separately with scripts/db-keys-export.sh.
-- * Plaintext and keys never appear in statement text, error messages or the audit log (tests).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.payroll.view', 'employees'),
  ('employees.payroll.reveal', 'employees'),
  ('employees.payroll.edit', 'employees');
-- sync:permissions:end

update public.role_templates
set permission_keys = permission_keys
  || array['employees.payroll.view', 'employees.payroll.reveal', 'employees.payroll.edit']
where name = 'İK';
update public.role_templates
set permission_keys = permission_keys || array['employees.payroll.view', 'employees.payroll.reveal']
where name = 'Finans';

alter table public.tenants add column payroll_data_enabled boolean not null default false;
comment on column public.tenants.payroll_data_enabled is
  'Ücret ve banka bilgileri (TCKN, IBAN, salary). Off by default; off blocks reading and writing.';
grant update (payroll_data_enabled) on public.tenants to authenticated;

-- Opening an encrypted value is audited as its own action.
alter table public.audit_log drop constraint audit_log_action_check;
alter table public.audit_log add constraint audit_log_action_check
  check (action in ('insert', 'update', 'delete', 'reveal'));

------------------------------------------------------------------------------
-- Tenant data keys
------------------------------------------------------------------------------
create table private.tenant_keys (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  secret_id uuid not null unique,
  created_at timestamptz not null default now()
);
alter table private.tenant_keys enable row level security;
revoke all on private.tenant_keys from public, anon, authenticated;

-- The tenant's data key. p_create makes it on first write; reading never creates one, so a database
-- restored without its key backup fails instead of encrypting with a new key.
create function private.tenant_key(p_tenant_id uuid, p_create boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  sid uuid;
begin
  select ds.decrypted_secret into k
  from private.tenant_keys tk
  join vault.decrypted_secrets ds on ds.id = tk.secret_id
  where tk.tenant_id = p_tenant_id;
  if k is not null then
    return k;
  end if;
  if not p_create or exists (select 1 from private.tenant_keys where tenant_id = p_tenant_id) then
    raise exception 'tenant data key unavailable' using errcode = 'P0001';
  end if;
  perform 1 from public.tenants where id = p_tenant_id for update;
  select ds.decrypted_secret into k
  from private.tenant_keys tk
  join vault.decrypted_secrets ds on ds.id = tk.secret_id
  where tk.tenant_id = p_tenant_id;
  if k is not null then
    return k;
  end if;
  k := encode(extensions.gen_random_bytes(32), 'hex');
  sid := vault.create_secret(k, 'tenant_data_key:' || p_tenant_id::text, 'Motivera tenant data key');
  insert into private.tenant_keys (tenant_id, secret_id) values (p_tenant_id, sid);
  return k;
end
$$;

create function private.seal(p_tenant_id uuid, p_value text)
returns bytea
language sql
security definer
set search_path = ''
as $$
  select case when p_value is null then null
    else extensions.pgp_sym_encrypt(p_value, private.tenant_key(p_tenant_id, true), 'cipher-algo=aes256') end
$$;

create function private.unseal(p_tenant_id uuid, p_value bytea)
returns text
language sql
security definer
set search_path = ''
as $$
  select case when p_value is null then null
    else extensions.pgp_sym_decrypt(p_value, private.tenant_key(p_tenant_id, false)) end
$$;

-- The key's Vault secret goes with its row (tenant deleted or anonymized): crypto-shredding.
create function private.drop_tenant_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return null;
end
$$;
create trigger drop_tenant_secret after delete on private.tenant_keys
  for each row execute function private.drop_tenant_secret();

create function private.shred_anonymized_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.employee_salaries where tenant_id = new.id;
  delete from private.employee_secure where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;

-- Key backup and restore (scripts/db-keys-export.sh, db-keys-import.sh). Run only as the database owner
-- through the session pooler URL; never exposed to the API.
create function private.export_tenant_keys()
returns table (tenant_id uuid, data_key text)
language sql
security definer
set search_path = ''
as $$
  select tk.tenant_id, ds.decrypted_secret
  from private.tenant_keys tk
  join vault.decrypted_secrets ds on ds.id = tk.secret_id
  order by tk.tenant_id
$$;

create function private.import_tenant_key(p_tenant_id uuid, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid uuid;
begin
  if p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid data key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then
    raise exception 'unknown tenant' using errcode = '22023';
  end if;
  select tk.secret_id into sid from private.tenant_keys tk where tk.tenant_id = p_tenant_id;
  if sid is not null and exists (select 1 from vault.secrets where id = sid) then
    perform vault.update_secret(sid, p_key);
    return;
  end if;
  delete from vault.secrets where name = 'tenant_data_key:' || p_tenant_id::text;
  sid := vault.create_secret(p_key, 'tenant_data_key:' || p_tenant_id::text, 'Motivera tenant data key');
  insert into private.tenant_keys (tenant_id, secret_id) values (p_tenant_id, sid)
  on conflict (tenant_id) do update set secret_id = excluded.secret_id;
end
$$;

------------------------------------------------------------------------------
-- Encrypted tables (private: the client never reads them)
------------------------------------------------------------------------------
create table private.employee_secure (
  employee_id uuid primary key,
  tenant_id uuid not null,
  national_id bytea,
  iban bytea,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_secure_employee_tenant_idx on private.employee_secure (employee_id, tenant_id);
create index employee_secure_tenant_idx on private.employee_secure (tenant_id);

create table private.employee_salaries (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null,
  tenant_id uuid not null,
  valid_from date not null,
  pay_type text not null check (pay_type in ('monthly', 'hourly', 'monthly_bonus')),
  currency text not null default 'TRY' check (currency ~ '^[A-Z]{3}$'),
  net bytea,
  gross bytea,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (employee_id, valid_from),
  check (net is not null or gross is not null),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_salaries_employee_tenant_idx on private.employee_salaries (employee_id, tenant_id);
create index employee_salaries_tenant_idx on private.employee_salaries (tenant_id);

alter table private.employee_secure enable row level security;
alter table private.employee_salaries enable row level security;
revoke all on private.employee_secure, private.employee_salaries from public, anon, authenticated;

create trigger shred_anonymized_tenant after update of status on public.tenants
  for each row when (new.status = 'anonymized' and old.status is distinct from 'anonymized')
  execute function private.shred_anonymized_tenant();

------------------------------------------------------------------------------
-- Checks and helpers (messages never carry the value)
------------------------------------------------------------------------------
create function private.valid_national_id(v text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v ~ '^[1-9][0-9]{10}$'
    and ((
      (substr(v, 1, 1)::int + substr(v, 3, 1)::int + substr(v, 5, 1)::int + substr(v, 7, 1)::int
        + substr(v, 9, 1)::int) * 7
      - (substr(v, 2, 1)::int + substr(v, 4, 1)::int + substr(v, 6, 1)::int + substr(v, 8, 1)::int)
    ) % 10 + 10) % 10 = substr(v, 10, 1)::int
    and (select sum(substr(v, i, 1)::int) from generate_series(1, 10) i) % 10 = substr(v, 11, 1)::int
$$;

-- Turkish IBAN: TR, 2 check digits, 5-digit bank code, reserve digit, 16-digit account; ISO 13616 mod 97.
create function private.valid_iban(v text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select v ~ '^TR[0-9]{24}$' and (substr(v, 5) || '2927' || substr(v, 3, 2))::numeric % 97 = 1
$$;

-- The employee's tenant when the caller holds the permission and the payroll switch is on; else null.
create function private.payroll_tenant(p_employee_id uuid, p_key text)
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
    and t.payroll_data_enabled
    and private.has_permission(e.tenant_id, p_key)
$$;

create function private.audit_payroll(p_tenant_id uuid, p_action text, p_table text, p_employee_id uuid,
  p_fields text[])
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), p_action, p_table, p_employee_id::text,
    jsonb_build_object(case when p_action = 'reveal' then 'field' else 'changed' end,
      case when cardinality(p_fields) = 1 and p_action = 'reveal' then to_jsonb(p_fields[1])
        else to_jsonb(p_fields) end))
$$;

-- Salary in force on a date (flow engine: P-rules use the salary on the request date). Not exposed.
create function private.salary_at(p_employee_id uuid, p_date date)
returns table (net numeric, gross numeric, pay_type text, currency text)
language sql
stable
security definer
set search_path = ''
as $$
  select private.unseal(s.tenant_id, s.net)::numeric, private.unseal(s.tenant_id, s.gross)::numeric,
    s.pay_type, s.currency
  from private.employee_salaries s
  where s.employee_id = p_employee_id and s.valid_from <= p_date
  order by s.valid_from desc
  limit 1
$$;

------------------------------------------------------------------------------
-- API (panel). Everything else in this file is private.
------------------------------------------------------------------------------

-- Masked values for the card. Empty when the caller lacks employees.payroll.view; enabled = false
-- (with no values) when the tenant switch is off.
create function public.employee_payroll(p_employee_id uuid)
returns table (enabled boolean, national_id_masked text, iban_masked text, bank_code text,
  salary_valid_from date, salary_pay_type text, salary_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  tid uuid;
  nid text;
  ib text;
begin
  select tn.* into t from public.employees e join public.tenants tn on tn.id = e.tenant_id
  where e.id = p_employee_id;
  if t.id is null or not private.has_permission(t.id, 'employees.payroll.view') then
    return;
  end if;
  if not t.payroll_data_enabled then
    return query select false, null::text, null::text, null::text, null::date, null::text, 0;
    return;
  end if;
  tid := t.id;
  select private.unseal(tid, s.national_id), private.unseal(tid, s.iban) into nid, ib
  from private.employee_secure s where s.employee_id = p_employee_id;
  return query
  select true,
    case when nid is not null then '***-***-**' || right(nid, 2) end,
    case when ib is not null then 'TR** **** **** **** **** ' || right(ib, 4) end,
    case when ib is not null then substr(ib, 5, 5) end,
    (select s.valid_from from private.employee_salaries s where s.employee_id = p_employee_id
      and s.valid_from <= current_date order by s.valid_from desc limit 1),
    (select s.pay_type from private.employee_salaries s where s.employee_id = p_employee_id
      and s.valid_from <= current_date order by s.valid_from desc limit 1),
    (select count(*)::int from private.employee_salaries s where s.employee_id = p_employee_id);
end
$$;

-- Opens one value (national_id, iban) or the salary history (salary); each call is audited.
create function public.reveal_employee_payroll(p_employee_id uuid, p_field text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := private.payroll_tenant(p_employee_id, 'employees.payroll.reveal');
  result jsonb;
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_field in ('national_id', 'iban') then
    select to_jsonb(private.unseal(tid, case p_field when 'national_id' then s.national_id else s.iban end))
    into result from private.employee_secure s where s.employee_id = p_employee_id;
    perform private.audit_payroll(tid, 'reveal', 'employee_secure', p_employee_id, array[p_field]);
  elsif p_field = 'salary' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'valid_from', s.valid_from, 'pay_type', s.pay_type, 'currency', s.currency,
      'net', private.unseal(tid, s.net)::numeric, 'gross', private.unseal(tid, s.gross)::numeric)
      order by s.valid_from desc), '[]'::jsonb)
    into result from private.employee_salaries s where s.employee_id = p_employee_id;
    perform private.audit_payroll(tid, 'reveal', 'employee_salaries', p_employee_id, array['salary']);
  else
    raise exception 'unknown field' using errcode = '22023';
  end if;
  return coalesce(result, 'null'::jsonb);
end
$$;

-- Writes TCKN and/or IBAN: keys present in p_values change, a null value clears.
create function public.set_employee_payroll(p_employee_id uuid, p_values jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := private.payroll_tenant(p_employee_id, 'employees.payroll.edit');
  nid text := upper(regexp_replace(p_values ->> 'national_id', '\s', '', 'g'));
  ib text := upper(regexp_replace(p_values ->> 'iban', '\s', '', 'g'));
  changed text[] := array(select k from jsonb_object_keys(p_values) k
    where k in ('national_id', 'iban') order by k);
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from jsonb_object_keys(p_values) k where k not in ('national_id', 'iban')) then
    raise exception 'unknown field' using errcode = '22023';
  end if;
  if nid is not null and not private.valid_national_id(nid) then
    raise exception 'invalid national id' using errcode = '22023';
  end if;
  if ib is not null and not private.valid_iban(ib) then
    raise exception 'invalid iban' using errcode = '22023';
  end if;
  if cardinality(changed) = 0 then
    return;
  end if;
  insert into private.employee_secure as s (employee_id, tenant_id, national_id, iban, updated_by)
  values (p_employee_id, tid, private.seal(tid, nid), private.seal(tid, ib), (select auth.uid()))
  on conflict (employee_id) do update set
    national_id = case when p_values ? 'national_id' then excluded.national_id else s.national_id end,
    iban = case when p_values ? 'iban' then excluded.iban else s.iban end,
    updated_at = now(),
    updated_by = excluded.updated_by;
  perform private.audit_payroll(tid, 'update', 'employee_secure', p_employee_id, changed);
end
$$;

-- Adds a salary from a date, or corrects the one on that date.
create function public.set_employee_salary(p_employee_id uuid, p_valid_from date, p_pay_type text,
  p_currency text, p_net numeric, p_gross numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := private.payroll_tenant(p_employee_id, 'employees.payroll.edit');
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_valid_from is null or (p_net is null and p_gross is null)
    or coalesce(p_net, 0) < 0 or coalesce(p_gross, 0) < 0
    or (p_net is not null and p_gross is not null and p_net > p_gross)
    or p_pay_type is null or p_pay_type not in ('monthly', 'hourly', 'monthly_bonus')
    or coalesce(p_currency, 'TRY') !~ '^[A-Z]{3}$' then
    raise exception 'invalid salary' using errcode = '22023';
  end if;
  insert into private.employee_salaries as s
    (employee_id, tenant_id, valid_from, pay_type, currency, net, gross, created_by)
  values (p_employee_id, tid, p_valid_from, p_pay_type, coalesce(p_currency, 'TRY'),
    private.seal(tid, p_net::text), private.seal(tid, p_gross::text), (select auth.uid()))
  on conflict (employee_id, valid_from) do update set
    pay_type = excluded.pay_type, currency = excluded.currency, net = excluded.net, gross = excluded.gross,
    created_by = excluded.created_by, created_at = now();
  perform private.audit_payroll(tid, 'update', 'employee_salaries', p_employee_id, array['salary']);
end
$$;

create function public.delete_employee_salary(p_salary_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  emp uuid := (select s.employee_id from private.employee_salaries s where s.id = p_salary_id);
  tid uuid := private.payroll_tenant(emp, 'employees.payroll.edit');
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.employee_salaries where id = p_salary_id;
  perform private.audit_payroll(tid, 'delete', 'employee_salaries', emp, array['salary']);
end
$$;

revoke all on function private.tenant_key(uuid, boolean), private.seal(uuid, text), private.unseal(uuid, bytea),
  private.drop_tenant_secret(), private.shred_anonymized_tenant(), private.export_tenant_keys(),
  private.import_tenant_key(uuid, text), private.valid_national_id(text), private.valid_iban(text),
  private.payroll_tenant(uuid, text), private.audit_payroll(uuid, text, text, uuid, text[]),
  private.salary_at(uuid, date)
  from public, anon, authenticated;

revoke all on function public.employee_payroll(uuid), public.reveal_employee_payroll(uuid, text),
  public.set_employee_payroll(uuid, jsonb),
  public.set_employee_salary(uuid, date, text, text, numeric, numeric),
  public.delete_employee_salary(uuid)
  from public, anon;
grant execute on function public.employee_payroll(uuid), public.reveal_employee_payroll(uuid, text),
  public.set_employee_payroll(uuid, jsonb),
  public.set_employee_salary(uuid, date, text, text, numeric, numeric),
  public.delete_employee_salary(uuid)
  to authenticated;
