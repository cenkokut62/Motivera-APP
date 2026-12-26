-- The frame every PDF of a firm is printed in. The logo and the firm's details come from tenant_profiles.
create table public.tenant_document_styles (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  show_logo boolean not null default true,
  logo_position text not null default 'left' check (logo_position in ('left', 'center', 'right')),
  logo_size text not null default 'm' check (logo_size in ('s', 'm', 'l')),
  accent text not null default '#06123C' check (accent in ('#06123C', '#3C2B87', '#1F6F5C', '#8A3B12', '#1F2430')),
  header_text text not null default '' check (length(header_text) <= 80),
  footer_text text not null default 'Bu belge {firma} tarafından {tarih} tarihinde oluşturulmuştur.' check (length(footer_text) <= 240),
  show_details boolean not null default true,
  signatures boolean not null default false,
  page_numbers boolean not null default true,
  confidential boolean not null default false,
  draft_mark boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.tenant_document_styles enable row level security;
revoke all on public.tenant_document_styles from anon, authenticated;
grant all on public.tenant_document_styles to service_role;
grant select, insert, update on public.tenant_document_styles to authenticated;

-- Anyone who can print reads it; only those who edit the firm's profile change it.
create policy tenant_document_styles_read on public.tenant_document_styles for select to authenticated
  using ((select private.hq_has_permission('hq.tenants.view')) or private.has_permission(tenant_id, 'panel.access'));
create policy tenant_document_styles_add on public.tenant_document_styles for insert to authenticated
  with check (private.has_permission(tenant_id, 'settings.edit'));
create policy tenant_document_styles_edit on public.tenant_document_styles for update to authenticated
  using (private.has_permission(tenant_id, 'settings.edit'))
  with check (private.has_permission(tenant_id, 'settings.edit'));

create trigger audit_tenant_document_styles after insert or update or delete on public.tenant_document_styles
  for each row execute function private.write_audit_log_redacted();
create trigger touch_tenant_document_styles before update on public.tenant_document_styles
  for each row execute function private.touch_tenant_profile();
