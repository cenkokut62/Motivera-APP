-- Firm API: the firm's own programs read its data with a key. Read only, work fields only (never national id, bank,
-- salary, birth date, personal phone or special data), and the key decides the firm: no request names a tenant.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create or replace function private.all_features()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    -- sync:features:start
    'hr_documents', 'hr_checklists', 'hr_payroll', 'hr_fields', 'hr_discipline', 'hr_special',
    'flows', 'leave', 'advance', 'expense', 'announcements', 'chat', 'documents', 'assets', 'reports', 'training', 'survey', 'performance', 'api'
    -- sync:features:end
  ]
$$;
update public.plans set features = features || array['api']
where features @> array['performance'] and not features @> array['api'];

create or replace function private.permission_feature(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key like 'employees.documents.%' then 'hr_documents'
    when p_key like 'employees.payroll.%' then 'hr_payroll'
    when p_key like 'employees.special.%' then 'hr_special'
    when p_key like 'employees.discipline.%' then 'hr_discipline'
    when p_key like 'employees.leave.%' or p_key = 'calendars.manage' then 'leave'
    when p_key = 'employees.fields.manage' then 'hr_fields'
    when p_key = 'checklists.manage' then 'hr_checklists'
    when p_key like 'flows.%' or p_key like 'policies.%' then 'flows'
    when p_key = 'announcements.manage' then 'announcements'
    when p_key = 'documents.manage' then 'documents'
    when p_key = 'assets.manage' then 'assets'
    when p_key like 'advances.%' then 'advance'
    when p_key like 'employees.training.%' then 'training'
    when p_key like 'surveys.%' then 'survey'
    when p_key like 'performance.%' then 'performance'
    when p_key like 'api.%' then 'api'
  end
$$;

-- sync:permissions:start
insert into public.permissions (key, module) values ('api.manage', 'api');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['api.manage']
where permission_keys @> array['settings.edit', 'employees.view'];
insert into public.role_permissions (tenant_id, role_id, permission_key)
select p.tenant_id, p.role_id, 'api.manage' from public.role_permissions p where p.permission_key = 'settings.edit'
  and exists (select 1 from public.role_permissions v where v.role_id = p.role_id and v.permission_key = 'employees.view')
on conflict do nothing;

create table private.api_keys (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  -- First characters, so a key can be told apart in the list.
  prefix text not null,
  -- sha-256 of the key; the key itself is shown once and kept nowhere.
  key_hash text not null unique,
  scopes text[] not null check (cardinality(scopes) > 0 and scopes <@ array['employees', 'departments', 'leave']),
  created_on date not null default current_date,
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_keys_tenant on private.api_keys (tenant_id);
alter table private.api_keys enable row level security;
revoke all on private.api_keys from anon, authenticated;
-- Revoking is audited too; last_used_at is not.
create trigger audit_api_keys after insert or delete or update of revoked_at on private.api_keys
  for each row execute function private.write_audit_log_redacted();

create function private.create_api_key(p_tenant_id uuid, p_name text, p_scopes text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := 'mk_' || encode(extensions.gen_random_bytes(32), 'hex');
begin
  -- A key never reads more than the person making it may see in the panel.
  if not private.has_permission(p_tenant_id, 'api.manage')
    or (p_scopes && array['employees', 'departments'] and not private.has_permission(p_tenant_id, 'employees.view'))
    or ('leave' = any (p_scopes) and not private.has_permission(p_tenant_id, 'employees.leave.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (select count(*) from private.api_keys where tenant_id = p_tenant_id and revoked_at is null) >= 10 then
    raise exception 'En çok 10 anahtar olabilir' using errcode = '22023';
  end if;
  insert into private.api_keys (tenant_id, name, prefix, key_hash, scopes)
  values (p_tenant_id, btrim(p_name), left(v_key, 11), encode(extensions.digest(v_key, 'sha256'), 'hex'), p_scopes);
  return v_key;
end
$$;

create function private.api_keys(p_tenant_id uuid)
returns table (id uuid, name text, prefix text, scopes text[], created_on date, last_used_at timestamptz,
  revoked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'api.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select k.id, k.name, k.prefix, k.scopes, k.created_on, k.last_used_at, k.revoked_at
  from private.api_keys k where k.tenant_id = p_tenant_id order by k.revoked_at nulls first, k.created_on desc;
end
$$;

create function private.revoke_api_key(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.api_keys k set revoked_at = now()
  where k.id = p_id and k.revoked_at is null and private.has_permission(k.tenant_id, 'api.manage');
  if not found then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end
$$;

-- For the BFF only. p_hash: sha-256 of the presented key. Errors: 28000 unknown or closed key, 42501 scope.
create function public.api_read(p_hash text, p_resource text, p_after uuid, p_limit int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  k private.api_keys;
  v_limit int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_rows jsonb;
begin
  select a.* into k from private.api_keys a join public.tenants t on t.id = a.tenant_id
  where a.key_hash = p_hash and a.revoked_at is null and t.status in ('trial', 'active')
    and private.tenant_has_feature(a.tenant_id, 'api');
  if k.id is null then
    raise exception 'invalid key' using errcode = '28000';
  end if;
  if not coalesce(p_resource = any (k.scopes), false) then
    raise exception 'scope' using errcode = '42501';
  end if;
  update private.api_keys set last_used_at = now()
  where id = k.id and (last_used_at is null or last_used_at < now() - interval '1 minute');

  if p_resource = 'employees' then
    select jsonb_agg(to_jsonb(x) order by x.id) into v_rows from (
      select e.id, e.employee_no, e.first_name, e.last_name, e.title, e.work_email, e.status, e.hire_date,
        e.leave_date, d.id as department_id, d.name as department, p.name as position
      from public.employees e
      left join public.positions p on p.id = e.position_id
      left join public.departments d on d.id = p.department_id
      where e.tenant_id = k.tenant_id and e.anonymized_at is null and (p_after is null or e.id > p_after)
      order by e.id limit v_limit) x;
  elsif p_resource = 'departments' then
    select jsonb_agg(to_jsonb(x) order by x.id) into v_rows from (
      select d.id, d.name, o.name as organization from public.departments d
      join public.organizations o on o.id = d.organization_id
      where o.tenant_id = k.tenant_id and (p_after is null or d.id > p_after)
      order by d.id limit v_limit) x;
  else
    select jsonb_agg(to_jsonb(x) order by x.id) into v_rows from (
      select l.id, e.id as employee_id, e.employee_no, l.on_date, -l.days as days
      from public.leave_entries l join public.employees e on e.id = l.employee_id and e.anonymized_at is null
      where l.tenant_id = k.tenant_id and l.kind = 'used' and (p_after is null or l.id > p_after)
      order by l.id limit v_limit) x;
  end if;
  return jsonb_build_object('data', coalesce(v_rows, '[]'),
    'next', case when jsonb_array_length(coalesce(v_rows, '[]')) = v_limit then v_rows -> -1 ->> 'id' end);
end
$$;

create function public.create_api_key(p_tenant_id uuid, p_name text, p_scopes text[])
returns text language sql security invoker set search_path = ''
as $$ select private.create_api_key(p_tenant_id, p_name, p_scopes) $$;
create function public.api_keys(p_tenant_id uuid)
returns table (id uuid, name text, prefix text, scopes text[], created_on date, last_used_at timestamptz,
  revoked_at timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.api_keys(p_tenant_id) $$;
create function public.revoke_api_key(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.revoke_api_key(p_id) $$;

revoke all on function private.create_api_key(uuid, text, text[]), public.create_api_key(uuid, text, text[]),
  private.api_keys(uuid), public.api_keys(uuid), private.revoke_api_key(uuid), public.revoke_api_key(uuid) from public, anon, authenticated;
grant execute on function private.create_api_key(uuid, text, text[]), public.create_api_key(uuid, text, text[]),
  private.api_keys(uuid), public.api_keys(uuid), private.revoke_api_key(uuid), public.revoke_api_key(uuid)
  to authenticated;
revoke all on function public.api_read(text, text, uuid, int) from public, anon, authenticated;
grant execute on function public.api_read(text, text, uuid, int) to service_role;

-- An anonymised firm keeps no reviews, surveys or keys; their child rows cascade.
select pg_temp.patch('private.shred_anonymized_tenant()', $a$delete from public.training_records where tenant_id = new.id;$a$,
  $b$delete from public.training_records where tenant_id = new.id;
  delete from private.perf_periods where tenant_id = new.id;
  delete from private.surveys where tenant_id = new.id;
  delete from private.api_keys where tenant_id = new.id;$b$);
