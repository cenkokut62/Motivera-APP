-- Audit log: old and new values stay on record (doc §3) but no client reads them any more. Until now audit.view and HQ
-- could fetch whole rows of roles, organization, firm settings and so on through the API.
-- * detail holds what the screens show: names of the changed columns, the opened field, the scope of a data copy.
--   It is generated, so it covers existing rows and empties itself when anonymization clears the values.
-- * Clients keep SELECT on every column except old_data and new_data. RLS is unchanged.

create function private.audit_detail(p_old jsonb, p_new jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    -- Whole rows: only the names of the columns that differ.
    when p_old is not null and p_new is not null then jsonb_build_object('changed', coalesce(
      (select jsonb_agg(n.key order by n.key) from jsonb_each(p_new) n where n.value is distinct from p_old -> n.key),
      '[]'::jsonb))
    -- Entries written without values.
    when p_old is null and p_new is not null then (
      select jsonb_object_agg(n.key, n.value) from jsonb_each(p_new) n
      where n.key in ('field', 'changed', 'sensitive', 'files'))
  end
$$;
revoke all on function private.audit_detail(jsonb, jsonb) from public, anon, authenticated;

alter table public.audit_log
  add column detail jsonb generated always as (private.audit_detail(old_data, new_data)) stored;

revoke select on public.audit_log from authenticated;
grant select (id, tenant_id, actor_user_id, action, table_name, record_id, created_at, detail)
  on public.audit_log to authenticated;
