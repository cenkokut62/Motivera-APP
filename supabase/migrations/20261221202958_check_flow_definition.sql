-- Flow editor support (Faz 2, PR F2.8a): check a draft without publishing it.
-- Returns the Turkish validation message, or null when the definition can be published.
-- Pure function of its input (no table is read), so any signed-in user may call it.

create function private.check_flow_definition(p_def jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.flow_validate(p_def);
  return null;
exception when sqlstate '22023' then
  return sqlerrm;
end
$$;

create function public.check_flow_definition(p_def jsonb)
returns text
language sql
security invoker
set search_path = ''
as $$ select private.check_flow_definition(p_def) $$;

revoke all on function private.check_flow_definition(jsonb), public.check_flow_definition(jsonb) from public, anon, authenticated;
grant execute on function private.check_flow_definition(jsonb), public.check_flow_definition(jsonb) to authenticated;
