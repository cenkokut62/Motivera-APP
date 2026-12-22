-- Audit log screens (firm panel and HQ): who appears in a firm's log, for names and the person filter.
-- * People of the firm by the name on their card, also after they left. For the firm, Motivera staff stay unnamed
--   (hq = true); HQ sees their names.
-- * Needs audit.view in the firm, or hq.tenants.view. The rows themselves are read through the existing RLS policy.

create index audit_log_tenant_id_idx on public.audit_log (tenant_id, id desc);
create index audit_log_tenant_actor_idx on public.audit_log (tenant_id, actor_user_id, id desc);

create function private.audit_people(p_tenant_id uuid)
returns table (user_id uuid, name text, hq boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hq boolean := private.hq_has_permission('hq.tenants.view');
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
  )
  select a.u,
    coalesce(e.full_name, case when v_hq then coalesce(nullif(p.full_name, ''), p.email) end),
    e.full_name is null and exists (select 1 from public.hq_staff s where s.user_id = a.u)
  from a
  left join lateral (select c.first_name || ' ' || c.last_name as full_name from public.employees c
    where c.tenant_id = p_tenant_id and c.user_id = a.u limit 1) e on true
  left join public.user_profiles p on p.user_id = a.u
  where a.u is not null
  order by 2;
end
$$;
create function public.audit_people(p_tenant_id uuid)
returns table (user_id uuid, name text, hq boolean) language sql stable security invoker set search_path = ''
as $$ select * from private.audit_people(p_tenant_id) $$;

revoke all on function private.audit_people(uuid), public.audit_people(uuid) from public, anon, authenticated;
grant execute on function private.audit_people(uuid), public.audit_people(uuid) to authenticated;
