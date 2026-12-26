-- The start page's trend lines: how each of the three counts above stood at the end of the last twelve months.
-- The last point is today and uses the same predicate and permission as private.overview, so it matches the number.
create function private.overview_trends(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_month date := date_trunc('month', (now() at time zone 'Europe/Istanbul'))::date;
  v_months date[];
  v_cuts timestamptz[];
  v jsonb := '{}';
begin
  select array_agg(g::date order by g),
    array_agg((g + interval '1 month') at time zone 'Europe/Istanbul' order by g)
  into v_months, v_cuts
  from generate_series(v_month - interval '11 months', v_month, interval '1 month') g;

  -- For past months a request counts while it was open; now only "waiting" counts, as the number does.
  if private.has_permission(p_tenant_id, 'flows.view') then
    v := v || jsonb_build_object('requests_waiting', (
      select jsonb_agg(jsonb_build_object('month', m.month, 'count', (
        select count(*) from public.flow_runs r
        where r.tenant_id = p_tenant_id and case when m.month = v_month then r.status = 'waiting'
          else r.started_at < m.cut
            and (r.ended_at >= m.cut or (r.ended_at is null and r.status in ('running', 'waiting'))) end
        )) order by m.month)
      from unnest(v_months, v_cuts) m(month, cut)));
  end if;

  if private.has_permission(p_tenant_id, 'checklists.manage') then
    v := v || jsonb_build_object('checklists_open', (
      select jsonb_agg(jsonb_build_object('month', m.month, 'count', (
        select count(*) from public.checklist_runs r
        where r.tenant_id = p_tenant_id and r.started_at < m.cut
          and (r.status = 'open' or (m.month < v_month and r.closed_at >= m.cut)))) order by m.month)
      from unnest(v_months, v_cuts) m(month, cut)));
  end if;

  if private.has_permission(p_tenant_id, 'assets.manage') then
    v := v || jsonb_build_object('assets_out', (
      select jsonb_agg(jsonb_build_object('month', m.month, 'count', (
        select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.assigned_at < m.cut
          and (s.returned_at is null or (m.month < v_month and s.returned_at >= m.cut)))) order by m.month)
      from unnest(v_months, v_cuts) m(month, cut)));
  end if;
  return v;
end
$$;
create function public.overview_trends(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.overview_trends(p_tenant_id) $$;
revoke all on function private.overview_trends(uuid), public.overview_trends(uuid) from public, anon;
grant execute on function private.overview_trends(uuid), public.overview_trends(uuid) to authenticated;
