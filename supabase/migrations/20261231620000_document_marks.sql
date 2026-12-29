-- Logo watermark and the "important document" label of the firm's printed documents.
alter table public.tenant_document_styles
  add column watermark boolean not null default false,
  add column watermark_strength text not null default 'medium' check (watermark_strength in ('light', 'medium', 'strong')),
  add column important boolean not null default false,
  add column important_label text not null default 'ÖNEMLİ' check (important_label in ('ÖNEMLİ', 'GİZLİ', 'KİŞİYE ÖZEL')),
  add column important_modules text[] not null default '{documents,policies}'
    check (important_modules <@ array['documents', 'policies', 'discipline', 'assets', 'advances']);

-- Which records are marked. One row per record; the label is the firm's setting.
create table public.document_marks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  module text not null check (module in ('documents', 'policies', 'discipline', 'assets', 'advances')),
  record_id uuid not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (module, record_id)
);
create index document_marks_tenant_idx on public.document_marks (tenant_id);

-- The firm of a record, only for someone who may change that record.
create function private.markable_tenant(p_module text, p_record_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case p_module
    when 'documents' then (select d.tenant_id from public.company_documents d
      where d.id = p_record_id and private.has_permission(d.tenant_id, 'documents.manage'))
    when 'policies' then (select p.tenant_id from public.policies p
      where p.id = p_record_id and private.has_permission(p.tenant_id, 'policies.manage'))
    when 'discipline' then (select c.tenant_id from private.discipline_cases c
      where c.id = p_record_id and private.can_on_employee(c.employee_id, 'employees.discipline.edit'))
    when 'assets' then (select a.tenant_id from public.asset_assignments a
      where a.id = p_record_id and private.has_permission(a.tenant_id, 'assets.manage'))
    when 'advances' then (select v.tenant_id from public.advances v
      where v.id = p_record_id and private.can_on_employee(v.employee_id, 'advances.manage'))
  end
$$;

-- A disciplinary mark says a case exists: only those who may see the case read it.
create function private.sees_case_mark(p_record_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.discipline_cases c
    where c.id = p_record_id and private.can_on_employee(c.employee_id, 'employees.discipline.view'))
$$;
revoke all on function private.sees_case_mark(uuid) from public, anon, authenticated;
grant execute on function private.sees_case_mark(uuid) to authenticated;

alter table public.document_marks enable row level security;
revoke all on public.document_marks from anon, authenticated;
grant all on public.document_marks to service_role;
grant select on public.document_marks to authenticated;
create policy document_marks_read on public.document_marks for select to authenticated
  -- Anyone who works in the panel: a viewer who prints the paper must print the label too.
  using (private.has_permission(tenant_id, 'panel.access')
    and (module <> 'discipline' or private.sees_case_mark(record_id)));
create trigger audit_document_marks after insert or delete on public.document_marks
  for each row execute function private.write_audit_log_redacted();

create function private.set_document_mark(p_module text, p_record_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tid uuid := private.markable_tenant(p_module, p_record_id);
begin
  if tid is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not p_on then
    delete from public.document_marks where module = p_module and record_id = p_record_id;
    return;
  end if;
  if not exists (select 1 from public.tenant_document_styles s
    where s.tenant_id = tid and s.important and p_module = any (s.important_modules)) then
    raise exception 'Bu modülde önemli evrak işareti kapalı.' using errcode = 'P0001';
  end if;
  insert into public.document_marks (tenant_id, module, record_id) values (tid, p_module, p_record_id)
  on conflict (module, record_id) do nothing;
end
$$;

-- What an employee's phone badges: marked company documents and policies of their own firm.
create function private.my_document_marks(p_tenant_id uuid)
returns table (module text, record_id uuid, label text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.module, m.record_id, s.important_label
  from public.document_marks m
  join public.tenant_document_styles s on s.tenant_id = m.tenant_id and s.important and m.module = any (s.important_modules)
  where m.tenant_id = p_tenant_id and m.module in ('documents', 'policies')
    and exists (select 1 from public.employees e
      where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left')
$$;

create function public.set_document_mark(p_module text, p_record_id uuid, p_on boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.set_document_mark(p_module, p_record_id, p_on) $$;

create function public.my_document_marks(p_tenant_id uuid)
returns table (module text, record_id uuid, label text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_document_marks(p_tenant_id) $$;

revoke all on function private.markable_tenant(text, uuid), private.set_document_mark(text, uuid, boolean),
  public.set_document_mark(text, uuid, boolean), private.my_document_marks(uuid), public.my_document_marks(uuid)
  from public, anon, authenticated;
grant execute on function private.markable_tenant(text, uuid), private.set_document_mark(text, uuid, boolean),
  public.set_document_mark(text, uuid, boolean), private.my_document_marks(uuid), public.my_document_marks(uuid)
  to authenticated;
