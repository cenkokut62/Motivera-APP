-- The digital ID card on the phone. The firm's colour and details are readable only by panel users,
-- so an employee gets their own card, and nothing else, through one function.
create function private.my_id_card(p_tenant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'first_name', e.first_name,
    'last_name', e.last_name,
    'employee_no', e.employee_no,
    'hire_date', e.hire_date,
    'title', coalesce(nullif(e.title, ''), p.name, ''),
    'department', coalesce(d.name, ''),
    'work_email', coalesce(e.work_email, ''),
    'extension', coalesce(e.extension, ''),
    'mobile_phone', coalesce(x.mobile_phone, ''),
    'avatar_path', e.avatar_path,
    'firm_name', coalesce(nullif(f.legal_name, ''), t.name),
    'firm_phone', coalesce(f.phone, ''),
    'logo_path', f.logo_path,
    'accent', coalesce(s.accent, '#06123C'))
  from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  left join public.employee_personal x on x.employee_id = e.id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  left join public.tenant_profiles f on f.tenant_id = e.tenant_id
  left join public.tenant_document_styles s on s.tenant_id = e.tenant_id
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
$$;

create function public.my_id_card(p_tenant_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$ select private.my_id_card(p_tenant_id) $$;

revoke all on function private.my_id_card(uuid), public.my_id_card(uuid) from public, anon, authenticated;
grant execute on function private.my_id_card(uuid), public.my_id_card(uuid) to authenticated;
