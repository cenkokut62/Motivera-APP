-- ack_document takes the version the person read. Before this, a version published while the
-- person was reading was recorded as read. Without p_version (older mobile builds) nothing changes.
-- The old one-argument functions are dropped: two candidates would make the call ambiguous.
drop function public.ack_document(uuid);
drop function private.ack_document(uuid);

create function private.ack_document(p_document_id uuid, p_version integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  v_emp uuid;
begin
  select * into d from public.company_documents where id = p_document_id and status = 'active';
  select e.id into v_emp from public.employees e
  where d.id is not null and private.tenant_has_feature(d.tenant_id, 'documents') and e.tenant_id = d.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    and (d.audience = 'all' or private.document_targets_employee(d.id, e.id));
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not d.requires_ack then
    raise exception 'Bu evrak için onay istenmiyor' using errcode = '22023';
  end if;
  if p_version <> d.current_version then
    raise exception 'Bu evrakın yeni sürümü yayınlandı. Yeni sürümü okuyup onaylayın.' using errcode = '55000';
  end if;
  insert into public.document_acks (document_id, tenant_id, version, employee_id)
  values (d.id, d.tenant_id, d.current_version, v_emp)
  on conflict do nothing;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind in ('document_ack', 'document_reminder') and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create function public.ack_document(p_document_id uuid, p_version integer default null)
returns void language sql security invoker set search_path = ''
as $$ select private.ack_document(p_document_id, p_version) $$;

revoke all on function private.ack_document(uuid, integer), public.ack_document(uuid, integer)
  from public, anon, authenticated;
grant execute on function private.ack_document(uuid, integer), public.ack_document(uuid, integer)
  to authenticated;
