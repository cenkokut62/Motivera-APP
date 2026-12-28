-- Written defence (decision 2026-12-28, doc §10): the person is told (only they), reads the incident record
-- on the firm's page design, and answers with a signed paper uploaded from their phone; HR can upload it for
-- them and marks when the paper itself arrives. The person sees only cases shared by the request step, never
-- the decision before it is served. Files sit in their own private bucket; they are not sealed like the texts.

alter table private.discipline_cases
  add column case_no int,
  -- Set when the person is told; older cases stay invisible to them.
  add column shared_at timestamptz,
  add column original_received_on date,
  add column original_received_by uuid;
update private.discipline_cases c set case_no = n.no
from (select id, row_number() over (partition by tenant_id order by created_at, id) as no
  from private.discipline_cases) n
where n.id = c.id;
alter table private.discipline_cases alter column case_no set not null,
  add constraint discipline_cases_no unique (tenant_id, case_no);

create function private.discipline_case_no()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('discipline_case_no:' || new.tenant_id, 0));
  select coalesce(max(case_no), 0) + 1 into new.case_no from private.discipline_cases where tenant_id = new.tenant_id;
  return new;
end
$$;
create trigger discipline_case_no before insert on private.discipline_cases
  for each row execute function private.discipline_case_no();

create table private.discipline_files (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.discipline_cases (id) on delete cascade,
  kind text not null check (kind in ('notice', 'defence')),
  path text not null unique,
  mime_type text,
  size_bytes bigint,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index discipline_files_case on private.discipline_files (case_id);
alter table private.discipline_files enable row level security;
revoke all on private.discipline_files from public, anon, authenticated;

-- Storage: {tenant}/{employee}/{case}/{uuid}.{ext} ---------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('discipline', 'discipline', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

-- What the caller is to the case a path names: 'read', 'upload' or 'remove'.
create function private.discipline_file_may(p_name text, p_action text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  c private.discipline_cases;
  mine boolean;
begin
  if p_name !~ '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/){3}[0-9a-f-]{36}\.(pdf|jpg|png|webp)$' then
    return false;
  end if;
  select * into c from private.discipline_cases
  where id = split_part(p_name, '/', 3)::uuid and tenant_id = split_part(p_name, '/', 1)::uuid
    and employee_id = split_part(p_name, '/', 2)::uuid;
  if c.id is null then
    return false;
  end if;
  mine := private.is_my_employee(c.employee_id);
  -- A file that is part of the case is never removed here.
  if p_action = 'remove' and exists (select 1 from private.discipline_files f where f.path = p_name) then
    return false;
  end if;
  if mine then
    return c.shared_at is not null and (p_action <> 'upload' or c.status = 'defence_requested');
  end if;
  if p_action = 'read' then
    return private.can_on_employee(c.employee_id, 'employees.discipline.view')
      or private.can_on_employee(c.employee_id, 'employees.discipline.edit');
  end if;
  return private.can_on_employee(c.employee_id, 'employees.discipline.edit')
    and c.status in ('open', 'defence_requested', 'defence_done');
end
$$;

create policy "discipline files read" on storage.objects for select to authenticated
  using (bucket_id = 'discipline' and private.discipline_file_may(name, 'read'));
create policy "discipline files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'discipline' and private.discipline_file_may(name, 'upload'));
create policy "discipline files remove unused" on storage.objects for delete to authenticated
  using (bucket_id = 'discipline' and owner_id = (select auth.uid())::text
    and private.discipline_file_may(name, 'remove'));

-- Ties uploaded objects to the case: they must sit under its path and be the caller's own upload.
create function private.discipline_add_files(c private.discipline_cases, p_kind text, p_paths jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text;
  v_meta jsonb;
begin
  if jsonb_array_length(p_paths) > 10 then
    raise exception 'En çok 10 dosya yüklenebilir.' using errcode = 'P0001';
  end if;
  for v_path in select jsonb_array_elements_text(p_paths) loop
    select o.metadata into v_meta from storage.objects o
    where o.bucket_id = 'discipline' and o.name = v_path and o.owner_id = (select auth.uid())::text
      and o.name like c.tenant_id || '/' || c.employee_id || '/' || c.id || '/%';
    if not found then
      raise exception 'Dosya yüklenemedi. Yeniden seçin.' using errcode = 'P0001';
    end if;
    insert into private.discipline_files (case_id, kind, path, mime_type, size_bytes, created_by)
    values (c.id, p_kind, v_path, v_meta ->> 'mimetype', (v_meta ->> 'size')::bigint, (select auth.uid()));
  end loop;
end
$$;

create function private.discipline_file_list(p_case uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('path', path, 'kind', kind, 'mime_type', mime_type,
    'size_bytes', size_bytes, 'created_at', created_at) order by created_at, path), '[]')
  from private.discipline_files where case_id = p_case
$$;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage',
  'policy_reminder', 'policy_review', 'request_message', 'survey_reminder', 'chat_reminder', 'chat_task',
  'defence_requested'));

-- HR side --------------------------------------------------------------------------------------------
create or replace function private.discipline_case_step(p_id uuid, p_step text, p_values jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.discipline_case(p_id, 'employees.discipline.edit');
  v_text text := nullif(btrim(coalesce(p_values ->> 'text', '')), '');
  v_date date := (p_values ->> 'date')::date;
  v_kind text := nullif(p_values ->> 'kind', '');
  v_record uuid;
  v_files jsonb := coalesce(p_values -> 'files', '[]');
begin
  if length(v_text) > 4000 then
    raise exception 'Metin en çok 4000 karakter olabilir.' using errcode = 'P0001';
  end if;
  if p_step = 'request' and c.status = 'open' then
    if v_date is null or v_date < private.today_tr() then
      raise exception 'Savunma için bugün ya da sonrası bir son gün seçin.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_requested', requested_on = private.today_tr(),
      defence_due = v_date, shared_at = now() where id = c.id;
    perform private.discipline_add_files(c, 'notice', v_files);
    -- Only the person concerned is told. The case id is all the notification carries.
    insert into public.notifications (tenant_id, employee_id, kind, data)
    values (c.tenant_id, c.employee_id, 'defence_requested', jsonb_build_object('case_id', c.id, 'due', v_date));
  elsif p_step = 'defence' and c.status = 'defence_requested' then
    if (v_text is null and jsonb_array_length(v_files) = 0) or v_date is null or v_date < c.requested_on
      or v_date > private.today_tr() then
      raise exception 'İmzalı savunmayı yükleyin ve alındığı günü yazın.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_done', defence_given = true, defence_on = v_date,
      defence = private.seal(c.tenant_id, v_text) where id = c.id;
    perform private.discipline_add_files(c, 'defence', v_files);
  elsif p_step = 'attach' and c.status = 'defence_done' and c.defence_given then
    if jsonb_array_length(v_files) = 0 then
      raise exception 'Dosya seçin.' using errcode = 'P0001';
    end if;
    perform private.discipline_add_files(c, 'defence', v_files);
  elsif p_step = 'original' and c.defence_given and c.status <> 'cancelled' and c.original_received_on is null then
    update private.discipline_cases set original_received_on = private.today_tr(),
      original_received_by = (select auth.uid()) where id = c.id;
  elsif p_step = 'no_defence' and c.status = 'defence_requested' then
    -- Before the deadline only on a recorded refusal.
    if private.today_tr() <= c.defence_due and v_text is null then
      raise exception 'Süre dolmadı. Kişi savunma vermeyeceğini bildirdiyse nasıl bildirdiğini yazın.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'defence_done', defence_given = false, defence_on = private.today_tr(),
      defence = private.seal(c.tenant_id, v_text) where id = c.id;
  elsif p_step = 'decide' and c.status = 'defence_done' then
    if v_text is null then
      raise exception 'Kararı gerekçesiyle yazın.' using errcode = 'P0001';
    end if;
    if v_kind is not null and (p_values ->> 'ends_on')::date < private.today_tr() then
      raise exception 'Bitiş tarihi karar gününden önce olamaz.' using errcode = 'P0001';
    end if;
    update private.discipline_cases set status = 'decided', decision = private.seal(c.tenant_id, v_text),
      kind = v_kind, ends_on = case when v_kind is not null then (p_values ->> 'ends_on')::date end,
      decided_on = private.today_tr() where id = c.id;
  elsif p_step = 'serve' and c.status = 'decided' then
    if v_date is null or v_date < c.decided_on or v_date > private.today_tr() or p_values ->> 'method' is null then
      raise exception 'Tebliğ gününü ve yolunu seçin.' using errcode = 'P0001';
    end if;
    if c.kind is not null then
      insert into public.employee_discipline (tenant_id, employee_id, kind, issued_on, ends_on, note, created_by)
      values (c.tenant_id, c.employee_id, c.kind, c.decided_on, c.ends_on, c.decision, (select auth.uid()))
      returning id into v_record;
    end if;
    update private.discipline_cases set status = 'served', served_on = v_date, served_method = p_values ->> 'method',
      record_id = v_record where id = c.id;
  elsif p_step = 'cancel' and c.status <> 'served' and c.status <> 'cancelled' then
    update private.discipline_cases set status = 'cancelled' where id = c.id;
  else
    raise exception 'Bu adım dosyanın durumuna uymuyor. Sayfayı yenileyin.' using errcode = '55000';
  end if;
  perform private.audit_payroll(c.tenant_id, 'update', 'discipline_cases', c.employee_id, array[p_step]);
end
$$;


drop function public.discipline_cases(uuid);
drop function private.discipline_cases(uuid);
create function private.discipline_cases(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, status text, incident_on date, defence_due date,
  defence_given boolean, kind text, decided_on date, served_on date, case_no int, position_name text,
  requested_on date, defence_on date, original_received_on date, has_account boolean)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.employee_id, e.first_name || ' ' || e.last_name, c.status, c.incident_on, c.defence_due,
    c.defence_given, c.kind, c.decided_on, c.served_on, c.case_no, p.name, c.requested_on, c.defence_on,
    c.original_received_on, e.user_id is not null
  from private.discipline_cases c
  join public.employees e on e.id = c.employee_id
  left join public.positions p on p.id = e.position_id
  where c.tenant_id = p_tenant_id
    and private.can_on_employee(c.employee_id, 'employees.discipline.view')
    and not private.is_my_employee(c.employee_id)
  order by c.created_at desc
$$;
create function public.discipline_cases(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, name text, status text, incident_on date, defence_due date,
  defence_given boolean, kind text, decided_on date, served_on date, case_no int, position_name text,
  requested_on date, defence_on date, original_received_on date, has_account boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.discipline_cases(p_tenant_id) $$;

create or replace function private.discipline_case_text(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.discipline_case(p_id, 'employees.discipline.view');
begin
  perform private.audit_payroll(c.tenant_id, 'reveal', 'discipline_cases', c.employee_id, array['discipline']);
  return jsonb_build_object('incident', private.unseal(c.tenant_id, c.incident),
    'defence', private.unseal(c.tenant_id, c.defence), 'decision', private.unseal(c.tenant_id, c.decision),
    'files', private.discipline_file_list(c.id));
end
$$;

-- The person concerned (mobile) ----------------------------------------------------------------------
create function private.my_discipline_cases()
returns table (id uuid, tenant_id uuid, case_no int, status text, incident_on date, requested_on date,
  defence_due date, served_on date)
language sql stable security definer set search_path = ''
as $$
  -- The decision stays unknown until it is served.
  select c.id, c.tenant_id, c.case_no,
    case when c.status in ('served', 'cancelled') then c.status
      when c.status = 'defence_requested' then 'waiting'
      when c.defence_given then 'received' else 'not_given' end,
    c.incident_on, c.requested_on, c.defence_due, c.served_on
  from private.discipline_cases c
  where c.shared_at is not null and private.is_my_employee(c.employee_id)
  order by c.shared_at desc
$$;

create function private.my_discipline_case_row(p_id uuid)
returns private.discipline_cases
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases;
begin
  select * into c from private.discipline_cases where id = p_id for update;
  if c.id is null or c.shared_at is null or not private.is_my_employee(c.employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return c;
end
$$;

create function private.my_discipline_case(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.my_discipline_case_row(p_id);
begin
  perform private.audit_payroll(c.tenant_id, 'reveal', 'discipline_cases', c.employee_id, array['discipline']);
  return jsonb_build_object('incident', private.unseal(c.tenant_id, c.incident),
    'files', private.discipline_file_list(c.id));
end
$$;

create function private.submit_defence(p_id uuid, p_paths text[], p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c private.discipline_cases := private.my_discipline_case_row(p_id);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if c.status <> 'defence_requested' then
    raise exception 'Bu dosya için savunma beklenmiyor.' using errcode = '55000';
  end if;
  if coalesce(array_length(p_paths, 1), 0) = 0 or length(v_note) > 4000 then
    raise exception 'İmzalı savunmanızın fotoğrafını ya da PDF''ini ekleyin.' using errcode = 'P0001';
  end if;
  update private.discipline_cases set status = 'defence_done', defence_given = true,
    defence_on = private.today_tr(), defence = private.seal(c.tenant_id, v_note) where id = c.id;
  perform private.discipline_add_files(c, 'defence', to_jsonb(p_paths));
  perform private.audit_payroll(c.tenant_id, 'update', 'discipline_cases', c.employee_id, array['defence']);
end
$$;

create function public.my_discipline_cases()
returns table (id uuid, tenant_id uuid, case_no int, status text, incident_on date, requested_on date,
  defence_due date, served_on date)
language sql stable security invoker set search_path = '' as $$ select * from private.my_discipline_cases() $$;
create function public.my_discipline_case(p_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select private.my_discipline_case(p_id) $$;
create function public.submit_defence(p_id uuid, p_paths text[], p_note text default null) returns void
language sql security invoker set search_path = '' as $$ select private.submit_defence(p_id, p_paths, p_note) $$;

revoke all on function private.discipline_case_no(), private.discipline_file_may(text, text),
  private.discipline_add_files(private.discipline_cases, text, jsonb), private.discipline_file_list(uuid),
  private.discipline_cases(uuid), public.discipline_cases(uuid), private.my_discipline_cases(),
  private.my_discipline_case_row(uuid), private.my_discipline_case(uuid), private.submit_defence(uuid, text[], text),
  public.my_discipline_cases(), public.my_discipline_case(uuid), public.submit_defence(uuid, text[], text)
  from public, anon, authenticated;
grant execute on function private.discipline_file_may(text, text), private.discipline_cases(uuid),
  public.discipline_cases(uuid), private.my_discipline_cases(), private.my_discipline_case(uuid),
  private.submit_defence(uuid, text[], text), public.my_discipline_cases(), public.my_discipline_case(uuid),
  public.submit_defence(uuid, text[], text) to authenticated;

-- An anonymised card's defence files go with its other files.
create or replace function private.anonymized_employee_files(p_tenant_id uuid)
returns table (bucket_id text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.owns_firm(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('avatars', 'documents', 'request-files', 'discipline') and o.name like p_tenant_id || '/%'
    and private.is_anonymized_file(o.name);
end
$$;

drop policy anonymized_files_read on storage.objects;
drop policy anonymized_files_remove on storage.objects;
create policy anonymized_files_read on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'documents', 'request-files', 'discipline') and private.is_anonymized_file(name));
create policy anonymized_files_remove on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'documents', 'request-files', 'discipline') and private.is_anonymized_file(name));
