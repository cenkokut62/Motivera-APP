-- HQ firm list from one call: status, package, income, staff count, last activity, open support tickets.
-- * hq_tenants(id?) replaces six queries of the screen; a single jsonb value is not cut at the API's 1000 rows.
-- * hq_log_tenant_list_export(count) records that somebody downloaded the list, before the file is made.

create function private.hq_tenants(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_support boolean := private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage');
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status,
      'trial_ends_at', t.trial_ends_at, 'created_at', t.created_at,
      'owner_name', coalesce(nullif(o.full_name, ''), o.email), 'owner_email', o.email,
      'email_domain', g.email_domain, 'personal_email', coalesce(g.is_personal_email, false),
      'employee_range', g.employee_range,
      -- The firm keeps its sector current in the profile; the signup answer is the fallback.
      'sector', coalesce(f.sector, g.sector), 'logo_path', f.logo_path,
      'members', (select count(*) from public.tenant_members m where m.tenant_id = t.id),
      'employees', (select count(*) from public.employees e where e.tenant_id = t.id and e.status <> 'left'),
      'setup_done', st.done, 'setup_total', st.total, 'setup_hidden', t.setup_hidden_at is not null,
      'plan_id', p.id, 'plan', p.name, 'subscription', s.status,
      -- As hq_overview counts it: today's package price, a year as twelve months.
      'monthly', case when s.status in ('active', 'past_due') then
        round(s.seats * case s.billing_interval when 'year' then p.yearly_price / 12.0 else p.monthly_price end) end,
      -- The last change or request made by the firm's own people; HQ, support visits and the system do not count.
      'last_activity_at', greatest(
        (select l.created_at from public.audit_log l
          where l.tenant_id = t.id and l.support_session_id is null and exists (
            select 1 from public.tenant_members m where m.tenant_id = t.id and m.user_id = l.actor_user_id)
          order by l.created_at desc limit 1),
        (select r.started_at from public.flow_runs r
          where r.tenant_id = t.id and r.started_by is not null order by r.started_at desc limit 1)),
      'open_tickets', case when v_support then (select count(*) from private.support_tickets k
        where k.tenant_id = t.id and k.status in ('open', 'waiting')) end
    ) order by t.created_at desc), '[]')
    from public.tenants t
    left join public.user_profiles o on o.user_id = t.owner_user_id
    left join public.tenant_signups g on g.tenant_id = t.id
    left join public.tenant_profiles f on f.tenant_id = t.id
    left join public.tenant_subscriptions s on s.tenant_id = t.id
    left join public.plans p on p.id = s.plan_id
    cross join lateral (select count(*) filter (where x.done) as done, count(*) as total
      from private.setup_state(t.id) x) st
    where p_tenant_id is null or t.id = p_tenant_id);
end
$$;

create function public.hq_tenants(p_tenant_id uuid default null)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenants(p_tenant_id) $$;

create function private.hq_log_tenant_list_export(p_count int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  if p_count is null or p_count < 1 then
    raise exception 'count required' using errcode = '22023';
  end if;
  -- "files" is the number audit_detail shows for an export; here it counts firms.
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (null, (select auth.uid()), 'export', 'tenant_list', null, jsonb_build_object('files', p_count));
end
$$;

create function public.hq_log_tenant_list_export(p_count int)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_log_tenant_list_export(p_count) $$;

revoke all on function private.hq_tenants(uuid), public.hq_tenants(uuid),
  private.hq_log_tenant_list_export(int), public.hq_log_tenant_list_export(int) from public, anon, authenticated;
grant execute on function private.hq_tenants(uuid), public.hq_tenants(uuid),
  private.hq_log_tenant_list_export(int), public.hq_log_tenant_list_export(int) to authenticated;
