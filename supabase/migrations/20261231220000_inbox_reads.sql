-- What the new inbox and "my requests" screens read. Nothing here writes, and the functions the
-- mobile app already calls (my_approvals, my_requests) stay as they are.

-- One request, for the person it is about or someone asked to decide it. The part under "decider"
-- is null for the requester. Approver comments are never returned.
create function private.request_detail(p_run_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_def jsonb;
  v_flow uuid;
  v_me uuid;
  v_decides boolean;
  v_node text;
  v_upcoming jsonb := '[]';
  v_decider jsonb;
  v_from date;
  v_to date;
begin
  select r.* into v_run from public.flow_runs r
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  where r.id = p_run_id;
  select e.id into v_me from public.employees e
  where e.tenant_id = v_run.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  v_decides := v_me is not null and exists (select 1 from public.flow_approvals a
    where a.run_id = v_run.id and a.approver_employee_id = v_me);
  if v_run.id is null or v_me is null
    or not (v_decides or (v_run.trigger = 'form' and v_run.subject_employee_id = v_me)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select v.definition, v.flow_id into v_def, v_flow from public.flow_versions v where v.id = v_run.flow_version_id;

  -- The approval steps still ahead, as long as they follow each other directly: after a condition
  -- the path is not known yet.
  if v_run.status = 'waiting' and v_def -> 'nodes' -> v_run.current_node ->> 'type' = 'approval' then
    v_node := v_def -> 'nodes' -> v_run.current_node ->> 'approved';
    while v_def -> 'nodes' -> v_node ->> 'type' = 'approval' and jsonb_array_length(v_upcoming) < 10 loop
      v_upcoming := v_upcoming || jsonb_build_array(v_def -> 'nodes' -> v_node -> 'approvers');
      v_node := v_def -> 'nodes' -> v_node ->> 'approved';
    end loop;
  end if;

  if v_decides then
    -- The first date range in the form is what the team's leave is compared with.
    select (i.value ->> 'from')::date, (i.value ->> 'to')::date into v_from, v_to
    from jsonb_each(v_run.context -> 'input') i
    where jsonb_typeof(i.value) = 'object' and i.value ? 'from' and i.value ? 'to'
    limit 1;

    select jsonb_build_object(
      'position', p.name,
      'department', d.name,
      -- Earlier requests of the same kind only: an approver of leave learns nothing about advances.
      'previous', coalesce((select jsonb_agg(to_jsonb(x)) from (
        -- Dates and amounts only: earlier reasons, files and names are not this approver's to read.
        select o.started_at, o.status, o.outcome, coalesce((
          select jsonb_object_agg(f.value ->> 'key', o.context -> 'input' -> (f.value ->> 'key'))
          from jsonb_array_elements(coalesce(ov.definition -> 'form' -> 'fields', '[]')) f
          where f.value ->> 'type' in ('date_range', 'money') and o.context -> 'input' ? (f.value ->> 'key')), '{}') as input
        from public.flow_runs o
        join public.flow_versions ov on ov.id = o.flow_version_id and ov.flow_id = v_flow
        where o.tenant_id = v_run.tenant_id and o.subject_employee_id = s.id and o.id <> v_run.id
          and o.trigger = 'form'
        order by o.started_at desc limit 5) x), '[]'),
      -- Name and dates of approved leave in the same department, never the reason.
      'team_off', coalesce((select jsonb_agg(to_jsonb(y)) from (
        select btrim(e.first_name || ' ' || e.last_name) as name, i.value ->> 'from' as "from", i.value ->> 'to' as "to"
        from public.flow_runs o
        join public.flow_versions ov on ov.id = o.flow_version_id
          and private.flow_feature(ov.flow_id) = 'leave'
        join public.employees e on e.id = o.subject_employee_id and e.id <> s.id and e.status <> 'left'
        join public.positions ep on ep.id = e.position_id and ep.department_id = p.department_id
        cross join lateral jsonb_each(o.context -> 'input') i
        where private.flow_feature(v_flow) = 'leave' and o.tenant_id = v_run.tenant_id
          and o.status = 'completed' and o.outcome = 'approved'
          and jsonb_typeof(i.value) = 'object' and i.value ? 'from' and i.value ? 'to'
          and (i.value ->> 'from')::date <= v_to and (i.value ->> 'to')::date >= v_from
        order by 2 limit 20) y), '[]'))
    into v_decider
    from public.employees s
    left join public.positions p on p.id = s.position_id
    left join public.departments d on d.id = p.department_id
    where s.id = v_run.subject_employee_id;
  end if;

  return jsonb_build_object(
    'input', v_run.context -> 'input',
    'fields', coalesce(v_def -> 'form' -> 'fields', '[]'),
    'flow_id', v_flow,
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('label', c.value ->> 'label', 'ok', not exists (
        select 1 from jsonb_array_elements(coalesce(st.output -> 'violations', '[]')) x
        where x ->> 'id' = c.value ->> 'id')))
      from public.flow_run_steps st
      cross join lateral jsonb_array_elements(coalesce(v_def -> 'nodes' -> st.node_id -> 'checks', '[]')) c
      where st.run_id = v_run.id and st.node_type = 'rules'), '[]'),
    'upcoming', v_upcoming,
    -- Cancelled ones are left out: with "one of them is enough" the others no longer decide.
    'approvals', coalesce((
      select jsonb_agg(jsonb_build_object('name', btrim(e.first_name || ' ' || e.last_name),
        'status', a.status, 'auto', a.auto) order by a.created_at, a.level, e.first_name)
      from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
      where a.run_id = v_run.id and a.status <> 'cancelled'), '[]'),
    -- Names behind the form's "person" fields.
    'people', coalesce((
      select jsonb_object_agg(e.id, btrim(e.first_name || ' ' || e.last_name))
      from jsonb_array_elements(coalesce(v_def -> 'form' -> 'fields', '[]')) f
      join public.employees e on e.tenant_id = v_run.tenant_id
        and e.id::text = v_run.context -> 'input' ->> (f.value ->> 'key')
      where f.value ->> 'type' = 'person'), '{}'),
    'decider', v_decider);
end
$$;

create function public.request_detail(p_run_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.request_detail(p_run_id) $$;

-- How long each of my waiting approvals has left.
create function private.my_approval_dues(p_tenant_id uuid)
returns table (id uuid, due_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.due_at
  from public.flow_approvals a
  join public.employees me on me.id = a.approver_employee_id and me.user_id = (select auth.uid()) and me.status <> 'left'
  join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
  where a.tenant_id = p_tenant_id and a.status = 'pending'
$$;

create function public.my_approval_dues(p_tenant_id uuid)
returns table (id uuid, due_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.my_approval_dues(p_tenant_id) $$;

-- What I decided myself, with my own note.
create function private.my_decisions(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, decision text, note text, decided_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.run_id, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), ''), a.status, a.comment, a.decided_at
  from public.flow_approvals a
  join public.employees me on me.id = a.approver_employee_id and me.user_id = (select auth.uid()) and me.status <> 'left'
  join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
  join public.flow_runs r on r.id = a.run_id
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where a.tenant_id = p_tenant_id and a.status in ('approved', 'rejected') and not a.auto
  order by a.decided_at desc
  limit 100
$$;

create function public.my_decisions(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, decision text, note text, decided_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from private.my_decisions(p_tenant_id) $$;

revoke all on function private.request_detail(uuid), public.request_detail(uuid),
  private.my_approval_dues(uuid), public.my_approval_dues(uuid),
  private.my_decisions(uuid), public.my_decisions(uuid) from public, anon, authenticated;
grant execute on function private.request_detail(uuid), public.request_detail(uuid),
  private.my_approval_dues(uuid), public.my_approval_dues(uuid),
  private.my_decisions(uuid), public.my_decisions(uuid) to authenticated;
