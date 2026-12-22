-- Company documents ("Evrak", Faz 4; doc §10): the firm's library of policies, handbooks and forms.
-- * public.company_documents: title, category, description, validity end (expiry badge), whether people must read and
--   confirm ("okudum, onayladım"), status active / archived, current version number.
-- * public.document_versions: one row per uploaded file (PDF, 10 MB). A new version raises the number, so everybody
--   who must confirm confirms again; older versions stay readable by managers.
-- * public.document_acks: who confirmed which version and when (the report).
-- * Permission documents.manage (İK template) uploads, versions, edits and archives and sees the report. Every active
--   person of the firm reads the active documents (my_documents) and confirms (ack_document).
-- * Files live in the private `library` bucket as {tenant}/{uuid}.pdf; the panel uploads first, then calls the RPC with
--   the path (it removes the file again if the RPC fails). Opening is a 2-minute signed link.
-- * Publishing a document or a version that needs confirmation notifies every active person (kind document_ack;
--   push text "Okumanız gereken evrak" + the title: firm content, no person data).
-- * Shortcut: whole firm only (no department targeting), no expiry reminders to managers, files of archived documents
--   are kept (no purge, retention is a KVKK decision), no malware scan.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('documents.manage', 'documents');
-- sync:permissions:end
update public.role_templates set permission_keys = permission_keys || array['documents.manage'] where name = 'İK';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack'));

create table public.company_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  category text check (length(category) <= 60),
  description text check (length(description) <= 1000),
  requires_ack boolean not null default false,
  valid_until date,
  status text not null default 'active' check (status in ('active', 'archived')),
  current_version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (id, tenant_id)
);
create index company_documents_tenant on public.company_documents (tenant_id, status);

create table public.document_versions (
  document_id uuid not null,
  tenant_id uuid not null,
  version integer not null,
  file_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 200),
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  note text check (length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  primary key (document_id, version),
  foreign key (document_id, tenant_id) references public.company_documents (id, tenant_id) on delete cascade,
  check (file_path like tenant_id::text || '/%.pdf')
);

create table public.document_acks (
  document_id uuid not null,
  tenant_id uuid not null,
  version integer not null,
  employee_id uuid not null,
  acked_at timestamptz not null default now(),
  primary key (document_id, version, employee_id),
  foreign key (document_id, version) references public.document_versions (document_id, version) on delete cascade,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index document_acks_employee on public.document_acks (employee_id);

alter table public.company_documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_acks enable row level security;
revoke all on public.company_documents, public.document_versions, public.document_acks from anon, authenticated;
grant all on public.company_documents, public.document_versions, public.document_acks to service_role;
grant select on public.company_documents, public.document_versions, public.document_acks to authenticated;
create policy company_documents_manager_read on public.company_documents for select to authenticated
  using (private.has_permission(tenant_id, 'documents.manage'));
create policy document_versions_manager_read on public.document_versions for select to authenticated
  using (private.has_permission(tenant_id, 'documents.manage'));
create policy document_acks_manager_read on public.document_acks for select to authenticated
  using (private.has_permission(tenant_id, 'documents.manage'));
create trigger audit_company_documents after insert or update or delete on public.company_documents
  for each row execute function private.write_audit_log_redacted();
create trigger audit_document_versions after insert or update or delete on public.document_versions
  for each row execute function private.write_audit_log_redacted();
create trigger audit_document_acks after insert or update or delete on public.document_acks
  for each row execute function private.write_audit_log_redacted();

-- An active person of the firm (not left), for reading the library.
create function private.is_active_member_of(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left')
$$;

-- Storage ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('library', 'library', false, 10485760, array['application/pdf']);

-- Tenant of a library object ({tenant}/{uuid}.pdf); null for any other path shape.
create function private.library_tenant(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.pdf$'
    then split_part(p_name, '/', 1)::uuid end
$$;
grant execute on function private.library_tenant(text), private.is_active_member_of(uuid) to authenticated;

create policy "library reads files" on storage.objects for select to authenticated
  using (bucket_id = 'library' and (private.has_permission(private.library_tenant(name), 'documents.manage')
    or private.is_active_member_of(private.library_tenant(name))));
create policy "library uploads files" on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and private.has_permission(private.library_tenant(name), 'documents.manage'));
create policy "library removes files" on storage.objects for delete to authenticated
  using (bucket_id = 'library' and private.has_permission(private.library_tenant(name), 'documents.manage'));

-- RPCs --------------------------------------------------------------------------------------------------
create function private.notify_document(p_doc public.company_documents)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select e.tenant_id, e.id, 'document_ack',
    jsonb_build_object('title', p_doc.title, 'document_id', p_doc.id, 'version', p_doc.current_version)
  from public.employees e
  where e.tenant_id = p_doc.tenant_id and e.status <> 'left' and e.user_id is not null
$$;

create function private.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer)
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
  insert into public.company_documents (tenant_id, title, category, description, requires_ack, valid_until)
  values (p_tenant_id, btrim(p_title), nullif(btrim(p_category), ''), nullif(btrim(p_description), ''),
    coalesce(p_requires_ack, false), p_valid_until)
  returning * into d;
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes)
  values (d.id, d.tenant_id, 1, p_file_path, p_file_name, p_size);
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.id;
end
$$;

create function private.add_document_version(p_document_id uuid, p_file_path text, p_file_name text, p_size integer,
  p_note text)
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
  update public.company_documents set current_version = current_version + 1 where id = d.id
  returning * into d;
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes, note)
  values (d.id, d.tenant_id, d.current_version, p_file_path, p_file_name, p_size, nullif(btrim(p_note), ''));
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.current_version;
end
$$;

create function private.update_document(p_document_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.company_documents;
  turned_on boolean;
begin
  select * into d from public.company_documents where id = p_document_id for update;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  turned_on := coalesce(p_requires_ack, false) and not d.requires_ack;
  update public.company_documents set title = btrim(p_title), category = nullif(btrim(p_category), ''),
    description = nullif(btrim(p_description), ''), requires_ack = coalesce(p_requires_ack, false),
    valid_until = p_valid_until
  where id = d.id and status = 'active' returning * into d;
  if d.id is null then
    raise exception 'Arşivdeki evrak düzenlenmez' using errcode = '22023';
  end if;
  if turned_on then perform private.notify_document(d); end if;
end
$$;

create function private.archive_document(p_document_id uuid)
returns void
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
  update public.company_documents set status = 'archived' where id = d.id;
  update public.notifications set read_at = now()
  where kind = 'document_ack' and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

-- The person confirms the current version.
create function private.ack_document(p_document_id uuid)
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
  where d.id is not null and e.tenant_id = d.tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not d.requires_ack then
    raise exception 'Bu evrak için onay istenmiyor' using errcode = '22023';
  end if;
  insert into public.document_acks (document_id, tenant_id, version, employee_id)
  values (d.id, d.tenant_id, d.current_version, v_emp)
  on conflict do nothing;
  update public.notifications set read_at = now()
  where employee_id = v_emp and kind = 'document_ack' and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create function private.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_active_member_of(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select d.id, d.title, d.category, d.description, d.requires_ack, d.valid_until, d.current_version, v.file_path,
    v.file_name, v.size_bytes, v.created_at, k.acked_at
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  left join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid())
  left join public.document_acks k on k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id
  where d.tenant_id = p_tenant_id and d.status = 'active'
  order by (d.requires_ack and k.acked_at is null) desc, d.title
  limit 500;
end
$$;

-- Manager list: counts for the current version; people = active people with an account (they can confirm).
create function private.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer)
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
      where k.document_id = d.id and k.version = d.current_version and e.status <> 'left'),
    (select count(*)::int from public.employees e
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null)
  from public.company_documents d
  join public.document_versions v on v.document_id = d.id and v.version = d.current_version
  where d.tenant_id = p_tenant_id
  order by d.status, d.title
  limit 500;
end
$$;

-- Who confirmed the current version and who has not.
create function private.document_report(p_document_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  d public.company_documents;
begin
  select * into d from public.company_documents where id = p_document_id;
  if d.id is null or not private.has_permission(d.tenant_id, 'documents.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, k.acked_at
  from public.employees e
  left join public.document_acks k on k.employee_id = e.id and k.document_id = d.id and k.version = d.current_version
  where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
  order by k.acked_at is not null, e.first_name, e.last_name
  limit 2000;
end
$$;

create function private.document_versions_of(p_document_id uuid)
returns table (version integer, file_path text, file_name text, size_bytes integer, note text, created_at timestamptz)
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
  return query select v.version, v.file_path, v.file_name, v.size_bytes, v.note, v.created_at
  from public.document_versions v where v.document_id = p_document_id order by v.version desc;
end
$$;

-- public wrappers (security invoker) ------------------------------------------------------------------------
create function public.add_document(p_tenant_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date, p_file_path text, p_file_name text, p_size integer)
returns uuid language sql security invoker set search_path = ''
as $$ select private.add_document(p_tenant_id, p_title, p_category, p_description, p_requires_ack, p_valid_until,
  p_file_path, p_file_name, p_size) $$;
create function public.add_document_version(p_document_id uuid, p_file_path text, p_file_name text, p_size integer,
  p_note text)
returns integer language sql security invoker set search_path = ''
as $$ select private.add_document_version(p_document_id, p_file_path, p_file_name, p_size, p_note) $$;
create function public.update_document(p_document_id uuid, p_title text, p_category text, p_description text,
  p_requires_ack boolean, p_valid_until date)
returns void language sql security invoker set search_path = ''
as $$ select private.update_document(p_document_id, p_title, p_category, p_description, p_requires_ack, p_valid_until) $$;
create function public.archive_document(p_document_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.archive_document(p_document_id) $$;
create function public.ack_document(p_document_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.ack_document(p_document_id) $$;
create function public.my_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_documents(p_tenant_id) $$;
create function public.list_documents(p_tenant_id uuid)
returns table (id uuid, title text, category text, description text, requires_ack boolean, valid_until date,
  status text, version integer, file_path text, file_name text, size_bytes integer, updated_at timestamptz,
  acked integer, people integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.list_documents(p_tenant_id) $$;
create function public.document_report(p_document_id uuid)
returns table (employee_id uuid, full_name text, acked_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_report(p_document_id) $$;
create function public.document_versions_of(p_document_id uuid)
returns table (version integer, file_path text, file_name text, size_bytes integer, note text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.document_versions_of(p_document_id) $$;

revoke all on function
  private.notify_document(public.company_documents),
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer),
  private.add_document_version(uuid, text, text, integer, text),
  private.update_document(uuid, text, text, text, boolean, date), private.archive_document(uuid),
  private.ack_document(uuid), private.my_documents(uuid), private.list_documents(uuid),
  private.document_report(uuid), private.document_versions_of(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer),
  public.add_document_version(uuid, text, text, integer, text),
  public.update_document(uuid, text, text, text, boolean, date), public.archive_document(uuid),
  public.ack_document(uuid), public.my_documents(uuid), public.list_documents(uuid),
  public.document_report(uuid), public.document_versions_of(uuid)
  from public, anon, authenticated;
grant execute on function
  private.add_document(uuid, text, text, text, boolean, date, text, text, integer),
  private.add_document_version(uuid, text, text, integer, text),
  private.update_document(uuid, text, text, text, boolean, date), private.archive_document(uuid),
  private.ack_document(uuid), private.my_documents(uuid), private.list_documents(uuid),
  private.document_report(uuid), private.document_versions_of(uuid),
  public.add_document(uuid, text, text, text, boolean, date, text, text, integer),
  public.add_document_version(uuid, text, text, integer, text),
  public.update_document(uuid, text, text, text, boolean, date), public.archive_document(uuid),
  public.ack_document(uuid), public.my_documents(uuid), public.list_documents(uuid),
  public.document_report(uuid), public.document_versions_of(uuid)
  to authenticated;
