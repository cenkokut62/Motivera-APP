-- Two things the personnel card could not read: whether a person's delegation is on, and the published
-- documents they have not acknowledged. Read only; nobody can switch delegation on for someone else.

create function private.card_delegation(p_employee_id uuid)
returns table (deputy_name text, since timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  -- Same condition as private.flow_delegate: a deputy who cannot approve is not acting for anyone.
  select btrim(x.first_name || ' ' || x.last_name), d.since
  from private.approval_delegations d
  join public.employees e on e.id = d.employee_id
  join public.employees x on x.id = e.deputy_employee_id and private.flow_eligible(x.id)
  where d.employee_id = p_employee_id and private.can_on_employee(p_employee_id, 'employees.view')
$$;

create function private.card_pending_documents(p_employee_id uuid)
returns table (document_id uuid, title text, version integer)
language sql
stable
security definer
set search_path = ''
as $$
  -- The same people and documents as private.document_ack_report, for one person.
  select d.id, d.title, d.current_version
  from public.employees e
  join public.company_documents d on d.tenant_id = e.tenant_id and d.status = 'active' and d.requires_ack
  where e.id = p_employee_id and e.status <> 'left' and e.user_id is not null
    and private.has_permission(e.tenant_id, 'documents.manage')
    and private.tenant_has_feature(e.tenant_id, 'documents')
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
    and not exists (select 1 from public.document_acks k
      where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id)
  order by d.title
$$;

create function public.card_delegation(p_employee_id uuid)
returns table (deputy_name text, since timestamptz)
language sql security invoker set search_path = ''
as $$ select * from private.card_delegation(p_employee_id) $$;

create function public.card_pending_documents(p_employee_id uuid)
returns table (document_id uuid, title text, version integer)
language sql security invoker set search_path = ''
as $$ select * from private.card_pending_documents(p_employee_id) $$;

revoke all on function private.card_delegation(uuid), public.card_delegation(uuid),
  private.card_pending_documents(uuid), public.card_pending_documents(uuid) from public, anon;
grant execute on function private.card_delegation(uuid), public.card_delegation(uuid),
  private.card_pending_documents(uuid), public.card_pending_documents(uuid) to authenticated;
