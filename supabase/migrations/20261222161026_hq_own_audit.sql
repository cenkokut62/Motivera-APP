-- Audit log for HQ: read by permission, and a screen for HQ's own records.
-- * Until now every HQ account could read every row. Now a firm's rows need hq.tenants.view, and rows without a firm
--   (HQ team, HQ roles, plans, role templates) need hq.staff.view. Firms are unchanged: audit.view.
-- * audit_people(null) lists the people in HQ's own records.

drop policy "read audit log with audit.view or hq" on public.audit_log;
create policy "read audit log with audit.view or hq permission" on public.audit_log
  for select to authenticated
  using (
    case when tenant_id is null then (select private.hq_has_permission('hq.staff.view'))
    else (select private.hq_has_permission('hq.tenants.view')) or private.has_permission(tenant_id, 'audit.view') end
  );

create or replace function private.audit_people(p_tenant_id uuid)
returns table (user_id uuid, name text, hq boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hq boolean := private.hq_has_permission(
    case when p_tenant_id is null then 'hq.staff.view' else 'hq.tenants.view' end);
begin
  if not v_hq and not private.has_permission(p_tenant_id, 'audit.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  -- One index step per person instead of reading the whole log.
  with recursive a(u) as (
    (select l.actor_user_id from public.audit_log l
     where l.tenant_id = p_tenant_id and l.actor_user_id is not null order by l.actor_user_id limit 1)
    union all
    select (select l.actor_user_id from public.audit_log l
            where l.tenant_id = p_tenant_id and l.actor_user_id > a.u order by l.actor_user_id limit 1)
    from a where a.u is not null
  ), people as (
    select a.u from a where a.u is not null
    union
    -- HQ's own records are few.
    select l.actor_user_id from public.audit_log l
    where p_tenant_id is null and l.tenant_id is null and l.actor_user_id is not null
  )
  select a.u,
    coalesce(e.full_name, case when v_hq then coalesce(nullif(p.full_name, ''), p.email) end),
    e.full_name is null and exists (select 1 from public.hq_staff s where s.user_id = a.u)
  from people a
  left join lateral (select c.first_name || ' ' || c.last_name as full_name from public.employees c
    where c.tenant_id = p_tenant_id and c.user_id = a.u limit 1) e on true
  left join public.user_profiles p on p.user_id = a.u
  order by 2;
end
$$;
