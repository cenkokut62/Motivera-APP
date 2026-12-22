-- Tenant anonymization (doc §14.3, §17): HQ confirms, and every row the firm owns is deleted in one
-- transaction. What stays: the tenants row under a neutral name, the lifecycle history, the subscription
-- (link to the payment records at Polar) and audit rows without their contents.
-- Storage files go through the Storage API: the hourly BFF cron asks anonymized_tenant_files().

-- The owner's account is deleted too, so an anonymized tenant has no owner.
alter table public.tenants alter column owner_user_id drop not null;
alter table public.tenants add constraint tenants_owner_required
  check (owner_user_id is not null or status = 'anonymized');

-- Same function as before, plus: an anonymized tenant keeps no organization.
create or replace function private.keep_one_organization()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.tenants t where t.id = old.tenant_id and t.status <> 'anonymized')
    and not exists (select 1 from public.organizations o where o.tenant_id = old.tenant_id and o.id <> old.id)
  then
    raise exception 'Firmanın son organizasyonu silinemez' using errcode = 'P0001';
  end if;
  return old;
end
$$;

create function private.hq_anonymize_tenant(p_tenant_id uuid, p_confirm_name text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  tbl text;
  left_over boolean;
  users uuid[];
  -- These reference each other without a cascade, so they go first and in this order.
  first_tables constant text[] := array['public.flow_runs', 'public.employees', 'public.flows', 'public.policies',
    'public.positions', 'public.teams', 'public.departments', 'public.locations', 'public.organizations'];
  kept_tables constant text[] := array['public.tenant_lifecycle_events', 'public.tenant_subscriptions',
    'public.audit_log'];
  all_tables text[];
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  select * into t from public.tenants where id = p_tenant_id for update;
  if not found then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
  if t.status <> 'anonymization_ready' then
    raise exception 'tenant is not ready for anonymization' using errcode = '22023';
  end if;
  if btrim(p_confirm_name) is distinct from btrim(t.name) then
    raise exception 'confirmation does not match' using errcode = '22023';
  end if;
  if exists (select 1 from public.tenant_subscriptions s
    where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')) then
    raise exception 'subscription is still running' using errcode = '55000';
  end if;

  select array_agg(distinct u.id) into users from (
    select t.owner_user_id as id
    union all select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id
    union all select e.user_id from public.employees e where e.tenant_id = p_tenant_id
    union all select c.user_id from private.temp_codes c where c.tenant_id = p_tenant_id
  ) u where u.id is not null;

  -- Also fires shred_anonymized_tenant: encrypted rows and the tenant key go here.
  update public.tenants
  set status = 'anonymized', name = 'Anonimleştirilmiş firma', owner_user_id = null,
      slug = 'anonim-' || replace(p_tenant_id::text, '-', '')
  where id = p_tenant_id;

  -- Every table with a tenant_id that is not on the keep list: a new table is covered without a change here.
  select array_agg(q.name order by q.name) into all_tables from (
    select n.nspname || '.' || c.relname as name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
  ) q where q.name <> all (kept_tables);

  foreach tbl in array first_tables || all_tables loop
    execute format('delete from %s where tenant_id = $1', tbl::regclass) using p_tenant_id;
  end loop;
  -- A delete trigger may have written to a table that was already emptied.
  foreach tbl in array all_tables loop
    execute format('select exists (select 1 from %s where tenant_id = $1)', tbl::regclass)
      into left_over using p_tenant_id;
    if left_over then
      raise exception 'rows left in %', tbl;
    end if;
  end loop;

  -- Accounts with no other firm and no HQ access.
  delete from auth.users u
  where u.id = any (users)
    and not exists (select 1 from public.tenants o where o.owner_user_id = u.id)
    and not exists (select 1 from public.tenant_members m where m.user_id = u.id)
    and not exists (select 1 from public.employees e where e.user_id = u.id)
    and not exists (select 1 from private.temp_codes c where c.user_id = u.id)
    and not exists (select 1 from public.hq_staff h where h.user_id = u.id);

  -- Last: the changes above were audited with their old contents.
  update public.audit_log set old_data = null, new_data = null
  where tenant_id = p_tenant_id and (old_data is not null or new_data is not null);

  insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
  values (p_tenant_id, (select auth.uid()), t.status, 'anonymized', btrim(p_reason));
end
$$;

-- RPC entry point. A large firm needs more than the 8 seconds the API role gets.
create function public.hq_anonymize_tenant(p_tenant_id uuid, p_confirm_name text, p_reason text)
returns void
language sql
security invoker
set search_path = ''
set statement_timeout = '120s'
as $$
  select private.hq_anonymize_tenant(p_tenant_id, p_confirm_name, p_reason)
$$;

revoke all on function private.hq_anonymize_tenant(uuid, text, text),
  public.hq_anonymize_tenant(uuid, text, text) from public, anon;
grant execute on function private.hq_anonymize_tenant(uuid, text, text),
  public.hq_anonymize_tenant(uuid, text, text) to authenticated;

-- Files of anonymized tenants still in Storage (every bucket path starts with the tenant id).
-- Empty once they are deleted, so a failed run is simply repeated.
create function public.anonymized_tenant_files()
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from public.tenants t
  join storage.objects o on split_part(o.name, '/', 1) = t.id::text
  where t.status = 'anonymized' and o.bucket_id in ('avatars', 'documents', 'library', 'request-files')
  order by o.bucket_id, o.name
  limit 1000
$$;

revoke all on function public.anonymized_tenant_files() from public, anon, authenticated;
grant execute on function public.anonymized_tenant_files() to service_role;
