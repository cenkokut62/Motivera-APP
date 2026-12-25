-- Three more setup steps (doc §14.2): the owner confirms their own hire date (signup wrote the signup day),
-- a working calendar, and a first published flow. Like the others, read from the firm's data.
create or replace function private.setup_state(p_tenant_id uuid)
returns table (step text, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (values
    ('profile', exists (select 1 from public.tenant_profiles p
      where p.tenant_id = p_tenant_id and p.legal_name is not null)),
    ('organization', exists (select 1 from public.organizations o where o.tenant_id = p_tenant_id)),
    ('hire_date', not exists (
      select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id = t.owner_user_id and not e.hire_date_verified)),
    ('calendar', exists (select 1 from public.work_calendars c where c.tenant_id = p_tenant_id)),
    -- Signup creates "Firma Sahibi"; a second role means the firm made its own.
    ('roles', (select count(*) from public.roles r where r.tenant_id = p_tenant_id) > 1),
    ('employees', exists (
      select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id is distinct from t.owner_user_id)),
    ('legal_texts', exists (
      select 1 from public.tenant_legal_texts l
      where l.tenant_id = p_tenant_id and l.kind = 'privacy_notice')),
    ('policies', exists (
      select 1 from public.policy_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published')),
    ('flows', exists (
      select 1 from public.flow_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published'))
  ) s (step, done)
  where (s.step not in ('policies', 'flows') or private.tenant_has_feature(p_tenant_id, 'flows'))
    and (s.step <> 'calendar' or private.tenant_has_feature(p_tenant_id, 'leave'))
$$;
