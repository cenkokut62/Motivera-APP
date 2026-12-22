-- Company documents, reminders (Faz 4; doc §10).
-- * private.run_document_reminders (pg_cron, daily 06:00 UTC = 09:00 Istanbul, active/trial firms only):
--   a) Expiry: when an active document's valid_until enters the last 30 days, and again when it has passed, the people
--      whose role holds documents.manage get one notification (kind document_expiring). Moving the date resets it.
--   b) Unconfirmed: for a document that asks for confirmation, people who have not confirmed the current version get a
--      reminder (kind document_reminder) 3 days after the version is published, then weekly, at most 3 times per version.
-- * Push texts carry the document title only (firm content, no person data).
-- * Shortcut: managers = people with a card and a role assignment holding the permission; a firm owner without a card
--   gets no in-app notice. No per-person opt-out.

alter table public.company_documents
  add column expiry_stage smallint not null default 0 check (expiry_stage between 0 and 2),
  add column reminder_count smallint not null default 0,
  add column last_reminded_at timestamptz;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('approval_requested',
  'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed', 'exception_offered', 'rules_rejected',
  'test', 'announcement', 'celebration', 'announcement_reminder', 'asset_assigned', 'document_ack',
  'document_expiring', 'document_reminder'));

-- A new version restarts the reminder count.
create or replace function private.add_document_version(p_document_id uuid, p_file_path text, p_file_name text,
  p_size integer, p_note text)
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
  insert into public.document_versions (document_id, tenant_id, version, file_path, file_name, size_bytes, note)
  values (d.id, d.tenant_id, d.current_version, p_file_path, p_file_name, p_size, nullif(btrim(p_note), ''));
  if d.requires_ack then perform private.notify_document(d); end if;
  return d.current_version;
end
$$;

-- Confirming (or archiving) also clears the reminders.
create or replace function private.ack_document(p_document_id uuid)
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
  where employee_id = v_emp and kind in ('document_ack', 'document_reminder') and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create or replace function private.archive_document(p_document_id uuid)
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
  where kind in ('document_ack', 'document_reminder', 'document_expiring') and read_at is null and data ->> 'document_id' = d.id::text;
end
$$;

create function private.run_document_reminders()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  v_stage smallint;
  v_count int := 0;
begin
  -- a) expiry
  for d in select c.* from public.company_documents c join public.tenants t on t.id = c.tenant_id
    where c.status = 'active' and t.status in ('trial', 'active') for update of c skip locked loop
    v_stage := case when d.valid_until is null or d.valid_until > current_date + 30 then 0
      when d.valid_until < current_date then 2 else 1 end;
    if v_stage > d.expiry_stage then
      insert into public.notifications (tenant_id, employee_id, kind, data)
      select distinct e.tenant_id, e.id, 'document_expiring',
        jsonb_build_object('title', d.title, 'document_id', d.id, 'expired', v_stage = 2)
      from public.employees e
      join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id
      join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'documents.manage'
      where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null;
      v_count := v_count + 1;
    end if;
    if v_stage <> d.expiry_stage then
      update public.company_documents set expiry_stage = v_stage where id = d.id;
    end if;
  end loop;

  -- b) unconfirmed people
  for d in select c.*, v.created_at as published_at
    from public.company_documents c
    join public.tenants t on t.id = c.tenant_id
    join public.document_versions v on v.document_id = c.id and v.version = c.current_version
    where c.status = 'active' and c.requires_ack and t.status in ('trial', 'active') and c.reminder_count < 3
      and v.created_at <= now() - interval '3 days'
      and (c.last_reminded_at is null or c.last_reminded_at <= now() - interval '7 days')
    for update of c skip locked loop
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select e.tenant_id, e.id, 'document_reminder',
      jsonb_build_object('title', d.title, 'document_id', d.id, 'version', d.current_version)
    from public.employees e
    where e.tenant_id = d.tenant_id and e.status <> 'left' and e.user_id is not null
      and not exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id);
    update public.company_documents set reminder_count = reminder_count + 1, last_reminded_at = now() where id = d.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

revoke all on function private.run_document_reminders() from public, anon, authenticated;

select cron.schedule('document-reminders', '0 6 * * *', 'select private.run_document_reminders()');
