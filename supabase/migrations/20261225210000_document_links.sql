-- A card file can belong to a certificate or to a custom field of type "file" (doc §4, §6). Same private bucket and
-- the same documents permissions; nothing new to open or upload through. Deleting the certificate or the field
-- keeps the file, only the link goes.

alter table public.custom_fields drop constraint custom_fields_kind_check;
alter table public.custom_fields add constraint custom_fields_kind_check
  check (kind in ('text', 'number', 'date', 'select', 'multi', 'boolean', 'person', 'file'));
-- The documents permission governs files, so there is no work/personal choice for them.
alter table public.custom_fields add constraint custom_fields_file_check
  check (kind <> 'file' or (not personal and not listable));

alter table public.employee_certificates add constraint employee_certificates_id_employee_key unique (id, employee_id);
alter table public.employee_documents
  add column certificate_id uuid,
  add column custom_field_id uuid,
  add constraint employee_documents_one_link check (certificate_id is null or custom_field_id is null),
  add constraint employee_documents_certificate_fkey foreign key (certificate_id, employee_id)
    references public.employee_certificates (id, employee_id) on delete set null (certificate_id),
  add constraint employee_documents_custom_field_fkey foreign key (custom_field_id, tenant_id)
    references public.custom_fields (id, tenant_id) on delete set null (custom_field_id);
create index employee_documents_certificate_idx on public.employee_documents (certificate_id);
create index employee_documents_custom_field_idx on public.employee_documents (custom_field_id);

create function private.check_document_field()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.custom_fields f where f.id = new.custom_field_id and f.kind = 'file') then
    raise exception 'Bu alan dosya türünde değil' using errcode = '23514';
  end if;
  return new;
end
$$;
revoke all on function private.check_document_field() from public, anon, authenticated;
create trigger check_document_field before insert or update of custom_field_id on public.employee_documents
  for each row when (new.custom_field_id is not null) execute function private.check_document_field();
