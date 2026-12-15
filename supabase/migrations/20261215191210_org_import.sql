-- Excel import of the organization structure (doc §4 "Excel ile toplu aktarım", decision 2026-12-15).
-- The panel reads the file, matches names to existing records and sends a plan of what is new; this
-- function creates it in one transaction, so a failed import leaves nothing behind. It runs as the
-- caller (security invoker): RLS and org.edit apply to every insert. Insert only: nothing existing changes
-- except the parent position of the positions it creates.
--
-- Plan: { organizations: [{key, name}], locations: [{key, organization, name}],
--   departments: [{key, organization, name}], teams: [{key, department, name}],
--   positions: [{key, department, team, location, parent, name, headcount}] }
-- A reference is {"id": "<existing uuid>"} or {"new": "<key in this plan>"}; team, location and parent
-- may be null.

-- The uuid a plan reference points to.
create function private.plan_ref(p_ref jsonb, p_ids jsonb)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_ref is null or jsonb_typeof(p_ref) = 'null' then null
    when p_ref ? 'id' then (p_ref ->> 'id')::uuid
    else (p_ids ->> (p_ref ->> 'new'))::uuid
  end
$$;

create function public.import_org_structure(p_tenant_id uuid, p_plan jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  ids jsonb := '{}';
  x jsonb;
  new_id uuid;
  n integer := 0;
begin
  if not private.has_permission(p_tenant_id, 'org.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if jsonb_typeof(p_plan) <> 'object' then
    raise exception 'invalid plan' using errcode = '22023';
  end if;

  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'organizations', '[]')) loop
    insert into public.organizations (tenant_id, name) values (p_tenant_id, btrim(x ->> 'name'))
    returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'key', new_id);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'locations', '[]')) loop
    insert into public.locations (organization_id, name)
    values (private.plan_ref(x -> 'organization', ids), btrim(x ->> 'name'))
    returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'key', new_id);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'departments', '[]')) loop
    insert into public.departments (organization_id, name)
    values (private.plan_ref(x -> 'organization', ids), btrim(x ->> 'name'))
    returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'key', new_id);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'teams', '[]')) loop
    insert into public.teams (department_id, name)
    values (private.plan_ref(x -> 'department', ids), btrim(x ->> 'name'))
    returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'key', new_id);
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'positions', '[]')) loop
    insert into public.positions (department_id, team_id, location_id, name, headcount)
    values (private.plan_ref(x -> 'department', ids), private.plan_ref(x -> 'team', ids),
      private.plan_ref(x -> 'location', ids), btrim(x ->> 'name'), (x ->> 'headcount')::integer)
    returning id into new_id;
    ids := ids || jsonb_build_object(x ->> 'key', new_id);
    n := n + 1;
  end loop;
  -- Parents last: a position may report to one created later in the same plan.
  for x in select * from jsonb_array_elements(coalesce(p_plan -> 'positions', '[]')) loop
    if x -> 'parent' is not null and jsonb_typeof(x -> 'parent') <> 'null' then
      update public.positions set parent_position_id = private.plan_ref(x -> 'parent', ids)
      where id = (ids ->> (x ->> 'key'))::uuid;
    end if;
  end loop;

  return jsonb_build_object(
    'organizations', jsonb_array_length(coalesce(p_plan -> 'organizations', '[]')),
    'locations', jsonb_array_length(coalesce(p_plan -> 'locations', '[]')),
    'departments', jsonb_array_length(coalesce(p_plan -> 'departments', '[]')),
    'teams', jsonb_array_length(coalesce(p_plan -> 'teams', '[]')),
    'positions', n);
end
$$;

revoke all on function private.plan_ref(jsonb, jsonb) from public, anon;
grant execute on function private.plan_ref(jsonb, jsonb) to authenticated;
revoke all on function public.import_org_structure(uuid, jsonb) from public, anon;
grant execute on function public.import_org_structure(uuid, jsonb) to authenticated;
