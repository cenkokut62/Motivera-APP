-- The personnel list shows who still waits for the sign-in notice and sends it to the chosen ones.
-- Same rule as unnotified_accounts(); one array, so the API's 1000 row cap does not cut it.
create function public.unnotified_account_ids(p_tenant_id uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(c.employee_id), '{}') from private.temp_codes c
  join public.employees e on e.id = c.employee_id
  where c.tenant_id = p_tenant_id and c.notified_at is null and e.status <> 'left' and c.kind = 'first'
    and c.notify_error is distinct from 'no_email'
    and private.has_permission(p_tenant_id, 'members.invite')
$$;

revoke all on function public.unnotified_account_ids(uuid) from public, anon;
grant execute on function public.unnotified_account_ids(uuid) to authenticated;
