-- Documents written in the panel's editor (doc §10). What people read stays a PDF: the browser makes it and it is
-- published like an uploaded one, so the library, confirmations and the mobile app do not change.
-- * document_versions.source_path: the editor's content ({tenant}/{uuid}.json, same `library` bucket, pictures inside),
--   so the next version starts from the text. Null for an uploaded PDF.
-- * Only people with documents.manage open the source: private.can_read_library lets the audience read file_path only.
-- * The new parameters have defaults, an open panel tab keeps working.

update storage.buckets set allowed_mime_types = array['application/pdf', 'application/json'] where id = 'library';

create or replace function private.library_tenant(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(pdf|json)$'
    then split_part(p_name, '/', 1)::uuid end
$$;

alter table public.document_versions add column source_path text unique
  check (source_path like tenant_id::text || '/%.json');
comment on column public.document_versions.source_path is 'Editor content of a document written in the panel; null for an uploaded PDF.';

drop function public.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]);
drop function public.add_document_version(uuid, text, text, integer, text);
drop function public.list_documents(uuid);
drop function public.document_versions_of(uuid);
drop function private.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[]);
drop function private.add_document_version(uuid, text, text, integer, text);
drop function private.list_documents(uuid);
drop function private.document_versions_of(uuid);

create function private.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer,
  p_audience text, p_targets uuid[], p_source_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if private.library_tenant(p_file_path) is distinct from p_tenant_id then
    raise exception 'Dosya yolu geçersiz' using errcode = '22023';
  end if;
  insert into public.company_documents (tenant_id, title, category, description, requires_ack, valid_until, audience)
  values (p_tenant_id, btrim(p_title), nullif(btrim(p_category), ''), nullif(btrim(p_description), ''),
    coalesce(p_requires_ack, false), p_valid_until, coalesce(p_audience, 'all'))
  returning * into d;
  perform private.set_document_targets(d, p_targets);
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes, source_path)
  values (d.id, d.tenant_id, 1, p_file_path, p_file_name, p_size, p_source_path);
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.id;
end
$$;

create function private.add_document_version(p_document_id uuid, p_file_path text, p_file_name text,
  p_size integer, p_note text, p_source_path text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
begin
  select * into d from public.company_documents where id = p_document_id for update;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if d.status <> 'active' then
    raise exception 'Arşivdeki evrağa sürüm eklenmez' using errcode = '22023';
  end if;
  if private.library_tenant(p_file_path) is distinct from d.tenant_id then
    raise exception 'Dosya yolu geçersiz' using errcode = '22023';
  end if;
  update public.company_documents set current_version = current_version + 1, reminder_count = 0,
    last_reminded_at = null where id = d.id
  returning * into d;
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes, note, source_path)
  values (d.id, d.tenant_id, d.current_version, p_file_path, p_file_name, p_size, nullif(btrim(p_note), ''),
    p_source_path);
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.current_version;
end
$$;

create function private.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer, audience text, target_ids uuid[], source_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.id, d.title, d.category, d.description, d.requires_ack, d.valid_until, d.status, d.current_version,
    v.file_path, v.file_name, v.size_bytes, v.created_at,
    (select count(*)::int from public.document_acks k join public.employees e on e.id = k.employee_id
      where k.document_id = d.id and k.version = d.current_version and e.status <> 'left'
        and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))),
    (select count(*)::int from public.employees e
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
        and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))),
    d.audience, array(select coalesce(t.department_id, t.location_id, t.employee_id)
      from public.document_targets t where t.document_id = d.id), v.source_path
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  where d.tenant_id = p_tenant_id
  order by d.status, d.title
  limit 500;
end
$$;

create function private.document_versions_of(p_document_id uuid)
returns table (version integer, file_path text, file_name text, size_bytes integer, note text, created_at timestamptz,
  source_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.company_documents d
      where d.id = p_document_id and private.has_permission(d.tenant_id, 'documents.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select v.version, v.file_path, v.file_name, v.size_bytes, v.note, v.created_at, v.source_path
  from public.document_versions v where v.document_id = p_document_id order by v.version desc;
end
$$;

create function public.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer,
  p_audience text default 'all', p_targets uuid[] default null, p_source_path text default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_document(p_tenant_id, p_title, p_category, p_description, p_requires_ack, p_valid_until,
  p_file_path, p_file_name, p_size, p_audience, p_targets, p_source_path) $$;

create function public.add_document_version(p_document_id uuid, p_file_path text, p_file_name text, p_size integer,
  p_note text, p_source_path text default null)
returns integer language sql security invoker set search_path = ''
as $$ select private.add_document_version(p_document_id, p_file_path, p_file_name, p_size, p_note, p_source_path) $$;

create function public.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer, audience text, target_ids uuid[], source_path text)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_documents(p_tenant_id) $$;

create function public.document_versions_of(p_document_id uuid)
returns table (version integer, file_path text, file_name text, size_bytes integer, note text, created_at timestamptz,
  source_path text)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_versions_of(p_document_id) $$;

revoke all on function
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[], text),
  private.add_document_version(uuid, text, text, integer, text, text),
  private.list_documents(uuid),
  private.document_versions_of(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[], text),
  public.add_document_version(uuid, text, text, integer, text, text),
  public.list_documents(uuid),
  public.document_versions_of(uuid)
  from public, anon, authenticated;
grant execute on function
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[], text),
  private.add_document_version(uuid, text, text, integer, text, text),
  private.list_documents(uuid),
  private.document_versions_of(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer, text, uuid[], text),
  public.add_document_version(uuid, text, text, integer, text, text),
  public.list_documents(uuid),
  public.document_versions_of(uuid)
  to authenticated;
