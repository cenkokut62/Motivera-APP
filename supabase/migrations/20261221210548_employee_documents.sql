-- Personnel documents (Faz 2, PR D1; doc §6): files on the card (ID, diploma, contract, ...).
-- * Private `documents` bucket, `{tenant}/{employee}/{uuid}.{ext}`, PDF / JPEG / PNG / WebP, 10 MB.
-- * employees.documents.view lists and opens (signed links, minutes long); employees.documents.edit uploads
--   and deletes. Both are person-bound, so role scopes apply. The employee reads their own documents.
-- * The kind is free text (suggestions in the panel); valid_until feeds expiry warnings later.
-- * Deleting a row does not remove the file: the panel removes the object first (the Storage API is the
--   only way to remove the stored bytes).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('employees.documents.view', 'employees'),
  ('employees.documents.edit', 'employees');
-- sync:permissions:end
update public.permissions set scopable = true
where key in ('employees.documents.view', 'employees.documents.edit');

update public.role_templates
set permission_keys = permission_keys || array['employees.documents.view', 'employees.documents.edit']
where name = 'İK';

create table public.employee_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  kind text not null check (length(btrim(kind)) between 1 and 60),
  title text check (length(title) <= 200),
  file_path text not null unique,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size_bytes int not null check (size_bytes between 1 and 10485760),
  valid_until date,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  check (file_path like tenant_id::text || '/' || employee_id::text || '/%')
);
create index employee_documents_employee_idx on public.employee_documents (employee_id, tenant_id, created_at desc);
create index employee_documents_tenant_idx on public.employee_documents (tenant_id);

alter table public.employee_documents enable row level security;
grant all on public.employee_documents to service_role;
grant select, insert, delete on public.employee_documents to authenticated;

create policy "documents view reads" on public.employee_documents for select to authenticated
  using (private.can_on_employee(employee_id, 'employees.documents.view') or private.is_my_employee(employee_id));
create policy "documents edit adds" on public.employee_documents for insert to authenticated
  with check (private.can_on_employee(employee_id, 'employees.documents.edit'));
create policy "documents edit deletes" on public.employee_documents for delete to authenticated
  using (private.can_on_employee(employee_id, 'employees.documents.edit'));

create trigger audit_employee_documents after insert or update or delete on public.employee_documents
  for each row execute function private.write_audit_log_redacted();

-- Storage ---------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

-- Employee of a document object; null for any other path shape.
create function private.document_employee(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
    then split_part(p_name, '/', 2)::uuid end
$$;
grant execute on function private.document_employee(text) to authenticated;

create policy "documents view reads files" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (private.can_on_employee(private.document_employee(name), 'employees.documents.view')
    or private.is_my_employee(private.document_employee(name))));
create policy "documents edit uploads files" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and private.can_on_employee(private.document_employee(name), 'employees.documents.edit'));
create policy "documents edit removes files" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and private.can_on_employee(private.document_employee(name), 'employees.documents.edit'));
