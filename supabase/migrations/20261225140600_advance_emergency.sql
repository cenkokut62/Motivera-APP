-- Emergency advances (doc §10, policy §10). The request goes to the top manager; a supporting document may come
-- with it or later. Documents can reveal health data, so they are kept apart from form files: encrypted under the
-- firm's key inside the database, only with the firm switch and the person's own explicit consent, never in exports,
-- every opening audited. Without consent the request still goes on and an authorised person marks it as seen.

alter table public.tenant_legal_texts drop constraint tenant_legal_texts_kind_check;
alter table public.tenant_legal_texts add constraint tenant_legal_texts_kind_check
  check (kind in ('privacy_notice', 'special_consent', 'advance_consent'));
alter table public.employee_consents drop constraint employee_consents_kind_check;
alter table public.employee_consents add constraint employee_consents_kind_check
  check (kind in ('special_data', 'privacy_notice', 'advance_documents'));
-- Given on a screen of the person's own (panel or app): the database cannot tell which.
alter table public.employee_consents drop constraint employee_consents_source_check;
alter table public.employee_consents add constraint employee_consents_source_check
  check (source in ('mobile', 'paper', 'online'));

alter table public.advances drop constraint advances_kind_check;
alter table public.advances
  add constraint advances_kind_check check (kind in ('salary', 'travel', 'emergency')),
  add column doc_due_on date,
  add column doc_seen_at timestamptz,
  add column doc_seen_by uuid,
  add column doc_reminded_on date;

create table private.advance_documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  employee_id uuid not null,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  size int not null check (size > 0 and size <= 5242880),
  -- private.seal of the base64 text. No file name: it could name an illness.
  content bytea not null,
  uploaded_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index advance_documents_run on private.advance_documents (run_id);
create index advance_documents_employee on private.advance_documents (employee_id, tenant_id);
alter table private.advance_documents enable row level security;
revoke all on private.advance_documents from public, anon, authenticated;

create function private.is_emergency_run(p_run_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
    where r.id = p_run_id and jsonb_path_exists(v.definition, '$.nodes.*.effect.advance ? (@.kind == "emergency")'))
$$;
revoke all on function private.is_emergency_run(uuid) from public, anon, authenticated;

-- A request that ends without approval takes its documents with it: there is nothing left to support.
create function private.drop_advance_documents()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.advance_documents where run_id = new.id;
  return null;
end
$$;
create trigger drop_advance_documents after update of status, outcome on public.flow_runs
  for each row when (new.status in ('cancelled', 'failed') or new.outcome = 'rejected')
  execute function private.drop_advance_documents();

create function private.advance_document_state(p_run_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.flow_runs;
  t public.tenants;
  a public.advances;
  v_own boolean;
  v_open boolean;
  v_text jsonb;
  v_docs jsonb;
  v_days int;
begin
  -- The approvals screen knows the approval, not the run.
  select * into r from public.flow_runs
  where id = coalesce((select p.run_id from public.flow_approvals p where p.id = p_run_id), p_run_id);
  if r.id is null or not private.is_emergency_run(r.id) then
    return null;
  end if;
  v_own := private.is_my_employee(r.subject_employee_id);
  select * into t from public.tenants where id = r.tenant_id;
  v_open := t.special_data_enabled and private.can_on_employee(r.subject_employee_id, 'employees.special.view');
  if not (v_own or v_open
      or private.can_on_employee(r.subject_employee_id, 'advances.view')
      or private.can_on_employee(r.subject_employee_id, 'advances.manage')
      or exists (select 1 from public.flow_approvals p
        where p.run_id = r.id and private.is_my_employee(p.approver_employee_id))) then
    return null;
  end if;
  select * into a from public.advances where run_id = r.id;
  -- Ids only for those who may open the file.
  if v_own or v_open then
    select jsonb_agg(jsonb_build_object('id', d.id, 'mime', d.mime, 'size', d.size, 'created_at', d.created_at)
      order by d.created_at) into v_docs
    from private.advance_documents d where d.run_id = r.id;
  end if;
  v_days := least(greatest(round(coalesce(private.flow_num(r.context #> '{params,P-24}'), 7)), 1), 90);
  if v_own then
    select jsonb_build_object('version', l.version, 'body', l.body,
        'given', exists (select 1 from public.employee_consents c where c.employee_id = r.subject_employee_id
          and c.kind = 'advance_documents' and c.withdrawn_at is null)) into v_text
    from public.tenant_legal_texts l where l.tenant_id = r.tenant_id and l.kind = 'advance_consent'
    order by l.version desc limit 1;
  end if;
  return jsonb_build_object(
    'run_id', r.id,
    'status', case when a.doc_seen_at is not null then 'seen'
      when exists (select 1 from private.advance_documents d where d.run_id = r.id) then 'uploaded' else 'waiting' end,
    'due_on', coalesce(a.doc_due_on, (r.started_at at time zone 'Europe/Istanbul')::date + v_days),
    'own', v_own,
    'tenant_id', r.tenant_id,
    'can_upload', v_own and t.special_data_enabled and v_text is not null and a.doc_seen_at is null
      and r.status not in ('cancelled', 'failed') and r.outcome is distinct from 'rejected'
      and a.status is distinct from 'cancelled',
    'consent', v_text,
    'can_delete', (v_own and a.doc_seen_at is null) or private.can_on_employee(r.subject_employee_id, 'employees.special.edit'),
    'documents', coalesce(v_docs, '[]'::jsonb));
end
$$;
create function public.advance_document_state(p_run_id uuid)
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select * from private.advance_document_state(p_run_id) $$;
revoke all on function private.advance_document_state(uuid), public.advance_document_state(uuid) from public, anon, authenticated;
grant execute on function private.advance_document_state(uuid), public.advance_document_state(uuid) to authenticated;

create function private.add_advance_document(p_run_id uuid, p_mime text, p_content text, p_consent_version int)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  r public.flow_runs;
  t public.tenants;
  v_latest int;
  v_size int;
  v_id uuid;
begin
  select * into r from public.flow_runs where id = p_run_id for update;
  if r.id is null or not private.is_my_employee(r.subject_employee_id) or not private.is_emergency_run(r.id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into t from public.tenants where id = r.tenant_id;
  select max(version) into v_latest from public.tenant_legal_texts
  where tenant_id = r.tenant_id and kind = 'advance_consent';
  if not t.special_data_enabled or v_latest is null or t.status not in ('trial', 'active') then
    raise exception 'Belge yükleme bu firmada kapalı; belgeyi yetkiliye gösterin' using errcode = '55000';
  end if;
  if r.status in ('cancelled', 'failed') or r.outcome = 'rejected' or exists (select 1 from public.advances a
      where a.run_id = r.id and (a.status = 'cancelled' or a.doc_seen_at is not null)) then
    raise exception 'Bu talebe artık belge eklenemez' using errcode = '55000';
  end if;
  v_size := case when p_content ~ '^[A-Za-z0-9+/]+={0,2}$' and length(p_content) % 4 = 0
    then length(p_content) / 4 * 3 - (length(p_content) - length(rtrim(p_content, '='))) end;
  if p_mime is null or p_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
    or v_size is null or v_size > 5242880 then
    raise exception 'PDF ya da fotoğraf yükleyin (en çok 5 MB)' using errcode = '22023';
  end if;
  if (select count(*) from private.advance_documents d where d.run_id = r.id) >= 3 then
    raise exception 'Bir talebe en çok 3 belge eklenir' using errcode = '55000';
  end if;
  if not exists (select 1 from public.employee_consents c where c.employee_id = r.subject_employee_id
      and c.kind = 'advance_documents' and c.withdrawn_at is null) then
    if p_consent_version is distinct from v_latest then
      raise exception 'Belge yüklemek için açık rıza metnini onaylayın' using errcode = '55000';
    end if;
    insert into public.employee_consents (tenant_id, employee_id, kind, version, source, given_at, recorded_by)
    values (r.tenant_id, r.subject_employee_id, 'advance_documents', v_latest::text, 'online', now(), (select auth.uid()));
    insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
    values (r.tenant_id, (select auth.uid()), 'insert', 'employee_consents', r.subject_employee_id::text,
      jsonb_build_object('kind', 'advance_documents', 'version', v_latest));
  end if;
  insert into private.advance_documents (tenant_id, employee_id, run_id, mime, size, content)
  values (r.tenant_id, r.subject_employee_id, r.id, p_mime, v_size, private.seal(r.tenant_id, p_content))
  returning id into v_id;
  return v_id;
end
$$;
create function public.add_advance_document(p_run_id uuid, p_mime text, p_content text, p_consent_version int)
returns uuid
language sql security invoker set search_path = ''
as $$ select * from private.add_advance_document(p_run_id, p_mime, p_content, p_consent_version) $$;
revoke all on function private.add_advance_document(uuid, text, text, int), public.add_advance_document(uuid, text, text, int) from public, anon, authenticated;
grant execute on function private.add_advance_document(uuid, text, text, int), public.add_advance_document(uuid, text, text, int) to authenticated;

create function private.open_advance_document(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d private.advance_documents;
  v_own boolean;
begin
  select * into d from private.advance_documents where id = p_id;
  if d.id is not null then
    v_own := private.is_my_employee(d.employee_id);
  end if;
  if d.id is null or not (v_own or private.can_on_employee(d.employee_id, 'employees.special.view'))
    or not exists (select 1 from public.tenants t where t.id = d.tenant_id and t.special_data_enabled)
    or not exists (select 1 from public.employee_consents c where c.employee_id = d.employee_id
      and c.kind = 'advance_documents' and c.withdrawn_at is null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not v_own then
    perform private.audit_payroll(d.tenant_id, 'reveal', 'advance_documents', d.employee_id, array['document']);
  end if;
  return jsonb_build_object('mime', d.mime, 'content', private.unseal(d.tenant_id, d.content));
end
$$;
create function public.open_advance_document(p_id uuid)
returns jsonb
language sql security invoker set search_path = ''
as $$ select * from private.open_advance_document(p_id) $$;
revoke all on function private.open_advance_document(uuid), public.open_advance_document(uuid) from public, anon, authenticated;
grant execute on function private.open_advance_document(uuid), public.open_advance_document(uuid) to authenticated;

create function private.remove_advance_document(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  d private.advance_documents;
  v_own boolean;
begin
  select * into d from private.advance_documents where id = p_id for update;
  if d.id is not null then
    v_own := private.is_my_employee(d.employee_id)
      and not exists (select 1 from public.advances a where a.run_id = d.run_id and a.doc_seen_at is not null);
  end if;
  -- The person until it was seen; afterwards whoever may edit special data (retention is the firm's duty).
  if d.id is null or not (v_own or private.can_on_employee(d.employee_id, 'employees.special.edit')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.advance_documents where id = d.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (d.tenant_id, (select auth.uid()), 'delete', 'advance_documents', d.employee_id::text, '{"reason":"removed"}');
end
$$;
create function public.remove_advance_document(p_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select * from private.remove_advance_document(p_id) $$;
revoke all on function private.remove_advance_document(uuid), public.remove_advance_document(uuid) from public, anon, authenticated;
grant execute on function private.remove_advance_document(uuid), public.remove_advance_document(uuid) to authenticated;

create function private.mark_advance_document_seen(p_advance_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
begin
  select * into v from public.advances where id = p_advance_id for update;
  if v.id is null or v.kind <> 'emergency' or not private.can_on_employee(v.employee_id, 'advances.manage')
    or private.is_my_employee(v.employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status = 'cancelled' or v.doc_seen_at is not null then
    raise exception 'Bu kayıt işaretlenemez' using errcode = '55000';
  end if;
  update public.advances set doc_seen_at = now(), doc_seen_by = (select auth.uid()) where id = v.id;
end
$$;
create function public.mark_advance_document_seen(p_advance_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select * from private.mark_advance_document_seen(p_advance_id) $$;
revoke all on function private.mark_advance_document_seen(uuid), public.mark_advance_document_seen(uuid) from public, anon, authenticated;
grant execute on function private.mark_advance_document_seen(uuid), public.mark_advance_document_seen(uuid) to authenticated;

create function private.withdraw_advance_consent(p_tenant_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_emp uuid;
begin
  select e.id into v_emp from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.employee_consents set withdrawn_at = now(), withdrawn_by = (select auth.uid())
  where employee_id = v_emp and kind = 'advance_documents' and withdrawn_at is null;
  delete from private.advance_documents where employee_id = v_emp;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'delete', 'advance_documents', v_emp::text, '{"reason":"consent_withdrawn"}');
end
$$;
create function public.withdraw_advance_consent(p_tenant_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select * from private.withdraw_advance_consent(p_tenant_id) $$;
revoke all on function private.withdraw_advance_consent(uuid), public.withdraw_advance_consent(uuid) from public, anon, authenticated;
grant execute on function private.withdraw_advance_consent(uuid), public.withdraw_advance_consent(uuid) to authenticated;

drop function public.advance_list(uuid);
drop function private.advance_list(uuid);

create function private.advance_list(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, name text, departed boolean, amount numeric, installments int,
  status text, payable_from date, paid_on date, note text, run_id uuid, created_at timestamptz, remaining numeric,
  can_manage boolean, kind text, return_on date, due_on date, converts_on date, converted_on date, flag text, doc_due_on date, doc_status text, doc_count int, doc_can_open boolean, doc_can_mark boolean)
language sql stable security definer set search_path = ''
as $$
  select a.id, a.employee_id, e.employee_no, e.first_name || ' ' || e.last_name, e.status = 'left', a.amount,
    a.installments, a.status, a.payable_from, a.paid_on, a.note, a.run_id, a.created_at,
    private.advance_remaining(a), private.can_on_employee(a.employee_id, 'advances.manage'), a.kind, a.return_on,
    -- Both count from the return, or from the payment when the money came after it.
    case when a.kind = 'travel' then greatest(a.return_on, a.paid_on) + (a.terms ->> 'P-20')::int end,
    case when a.kind = 'travel' then greatest(a.return_on, a.paid_on) + (a.terms ->> 'P-22')::int end,
    a.converted_on, a.flag, a.doc_due_on,
    case when a.kind <> 'emergency' then null when a.doc_seen_at is not null then 'seen'
      when exists (select 1 from private.advance_documents d where d.run_id = a.run_id) then 'uploaded'
      else 'waiting' end,
    (select count(*)::int from private.advance_documents d where d.run_id = a.run_id),
    private.can_on_employee(a.employee_id, 'employees.special.view')
      and exists (select 1 from public.tenants t where t.id = a.tenant_id and t.special_data_enabled),
    a.kind = 'emergency' and a.doc_seen_at is null and private.can_on_employee(a.employee_id, 'advances.manage')
      and not private.is_my_employee(a.employee_id)
  from public.advances a join public.employees e on e.id = a.employee_id
  where a.tenant_id = p_tenant_id
    and (private.can_on_employee(a.employee_id, 'advances.view')
      or private.can_on_employee(a.employee_id, 'advances.manage'))
  order by a.created_at desc
$$;
create function public.advance_list(p_tenant_id uuid)
returns table (id uuid, employee_id uuid, employee_no text, name text, departed boolean, amount numeric, installments int,
  status text, payable_from date, paid_on date, note text, run_id uuid, created_at timestamptz, remaining numeric,
  can_manage boolean, kind text, return_on date, due_on date, converts_on date, converted_on date, flag text, doc_due_on date, doc_status text, doc_count int, doc_can_open boolean, doc_can_mark boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.advance_list(p_tenant_id) $$;
revoke all on function private.advance_list(uuid), public.advance_list(uuid) from public, anon, authenticated;
grant execute on function private.advance_list(uuid), public.advance_list(uuid) to authenticated;

create or replace function private.pay_advance(p_id uuid, p_paid_on date, p_first_month date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
begin
  select * into v from public.advances where id = p_id for update;
  if v.id is null or not private.can_on_employee(v.employee_id, 'advances.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status <> 'approved' then
    raise exception 'Bu avans ödeme beklemiyor' using errcode = '55000';
  end if;
  if p_paid_on is null or p_paid_on > current_date or p_paid_on < current_date - 366 then
    raise exception 'Ödeme tarihi bugün ya da geçmiş bir tarih olmalı' using errcode = '22023';
  end if;
  update public.advances set status = 'paid', paid_on = p_paid_on, paid_by = (select auth.uid()) where id = p_id;
  -- A travel advance is accounted for, not deducted.
  -- Default for a salary advance: the month after the payment.
  if v.kind <> 'travel' then
  perform private.advance_plan(v, coalesce(p_first_month, (date_trunc('month', p_paid_on) + interval '1 month')::date));
  end if;
  -- No amount: the notification reaches a lock screen.
  insert into public.notifications (tenant_id, employee_id, kind) values (v.tenant_id, v.employee_id, 'advance_paid');
end
$$;

create or replace function private.cancel_advance(p_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
begin
  select * into v from public.advances where id = p_id for update;
  if v.id is null or not private.can_on_employee(v.employee_id, 'advances.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- A paid advance with nothing deducted yet was entered by mistake; after a deduction it is history.
  if v.status not in ('approved', 'paid') or v.converted_on is not null
    or exists (select 1 from public.advance_settlements s where s.advance_id = p_id)
    or exists (select 1 from public.advance_installments i where i.advance_id = p_id and i.deducted_on is not null) then
    raise exception 'Kesintisi ya da kapatması başlamış avans iptal edilemez' using errcode = '55000';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then
    raise exception 'İptal nedeni yazın' using errcode = '22023';
  end if;
  delete from public.advance_installments where advance_id = p_id;
  delete from private.advance_documents where run_id = v.run_id;
  update public.advances set status = 'cancelled', note = btrim(p_reason) where id = p_id;
end
$$;

create or replace function private.flow_open_advance(p_run public.flow_runs, p_effect jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_amount numeric := private.flow_num(private.flow_eval(p_effect -> 'amount', p_run.context));
  v_parts numeric := private.flow_num(private.flow_eval(p_effect -> 'installments', p_run.context));
  v_last int := private.flow_num(p_run.context #> '{params,P-10,max}')::int;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_kind text := coalesce(p_effect ->> 'kind', 'salary');
  v_return date;
  v_terms jsonb := '{}';
begin
  if v_kind = 'travel' then
    v_return := private.try_date(private.flow_eval(p_effect -> 'return_on', p_run.context) #>> '{}');
    if v_return is null then
      raise exception 'Dönüş tarihi okunamadı' using errcode = '22023';
    end if;
    -- Pinned at approval: a later change of the policy does not move an open advance's dates.
    select jsonb_object_agg(k, coalesce(p_run.context -> 'params' -> k, d)) into v_terms
    from (values ('P-06', null::jsonb), ('P-17', '1'), ('P-18', null), ('P-20', '15'), ('P-21', '3'),
      ('P-22', '30'), ('P-26', 'false')) x(k, d);
    -- Whole days and counts: a decimal typed into the policy must not stop the daily job.
    select v_terms || jsonb_object_agg(k, least(greatest(round(private.flow_num(v_terms -> k)), 1), m)) into v_terms
    from (values ('P-20', 365), ('P-21', 365), ('P-22', 730), ('P-17', 36)) y(k, m)
    where private.flow_num(v_terms -> k) is not null;
  end if;
  if v_kind = 'emergency' then
    -- P-24 days from the request for the document; P-25 caps the installments.
    select jsonb_object_agg(k, least(greatest(round(coalesce(private.flow_num(p_run.context -> 'params' -> k), d)), 1), m))
      into v_terms from (values ('P-24', 7, 90), ('P-25', 6, 36)) x(k, d, m);
    v_parts := least(coalesce(v_parts, 1), (v_terms ->> 'P-25')::int);
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception 'Avans tutarı okunamadı' using errcode = '22023';
  end if;
  insert into public.advances (tenant_id, employee_id, run_id, amount, installments, payable_from, created_by,
    kind, return_on, terms, doc_due_on)
  values (p_run.tenant_id, p_run.subject_employee_id, p_run.id, v_amount,
    least(greatest(coalesce(v_parts, 1)::int, 1), 36),
    case when extract(day from v_today) > v_last then (date_trunc('month', v_today) + interval '1 month')::date
      else v_today end, null, v_kind, v_return, v_terms,
    case when v_kind = 'emergency'
      then (p_run.started_at at time zone 'Europe/Istanbul')::date + (v_terms ->> 'P-24')::int end)
  on conflict (run_id) do nothing;
end
$$;

create or replace function private.flow_validate(p_def jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
declare
  v_id text;
  v_node jsonb;
  v_x jsonb;
  v_key text;
  v_plain jsonb := p_def;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if jsonb_typeof(p_def -> 'nodes') = 'object' then
    for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes')
      where value ->> 'type' in ('webhook', 'document') or (value ->> 'type' = 'notify' and value ->> 'channel' = 'webhook')
    loop
      -- The old notify step could put any expression in its data; a webhook goes through its own step only.
      if v_node ->> 'type' = 'notify' then
        raise exception '"%" düğümü için webhook adımını kullanın', v_id using errcode = '22023';
      end if;
      if not (p_def -> 'nodes' ? coalesce(v_node ->> 'next', '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
      if v_node ->> 'type' = 'webhook' then
        if coalesce(v_node ->> 'endpoint_id', '') !~* v_uuid then
          raise exception '"%" düğümünde gönderilecek adresi seçin', v_id using errcode = '22023';
        end if;
        if jsonb_typeof(v_node -> 'fields') is distinct from 'array'
          or jsonb_array_length(v_node -> 'fields') not between 1 and 20 then
          raise exception '"%" düğümünde gönderilecek 1–20 bilgi seçin', v_id using errcode = '22023';
        end if;
        for v_key in select jsonb_array_elements_text(v_node -> 'fields') loop
          if not private.flow_key_allowed(p_def, v_key) then
            raise exception '"%" düğümünde gönderilemeyecek bir bilgi var', v_id using errcode = '22023';
          end if;
        end loop;
      else
        if length(btrim(coalesce(v_node ->> 'title', ''))) not between 1 and 120
          or length(btrim(coalesce(v_node ->> 'text', ''))) not between 1 and 4000 then
          raise exception '"%" düğümünde başlık 1–120, metin 1–4000 karakter olmalı', v_id using errcode = '22023';
        end if;
        -- Any {…}, so a mistyped name is refused instead of being printed as it stands.
        for v_key in select m[1] from regexp_matches((v_node ->> 'title') || ' ' || (v_node ->> 'text'),
          '\{([^{}]*)\}', 'g') m loop
          if not private.flow_key_allowed(p_def, v_key) then
            raise exception '"%" düğümündeki {%} belgeye yazılamaz', v_id, v_key using errcode = '22023';
          end if;
        end loop;
      end if;
      v_plain := jsonb_set(v_plain, array['nodes', v_id],
        jsonb_build_object('type', 'wait', 'seconds', 1, 'next', v_node ->> 'next'));
    end loop;
    for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes')
      where value ->> 'type' in ('task', 'ask', 'update', 'subflow') loop
      if not (p_def -> 'nodes' ? coalesce(v_node ->> 'next', '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
      if v_node ->> 'type' in ('task', 'ask') then
        if jsonb_typeof(v_node -> 'assignee') is distinct from 'array'
          or jsonb_array_length(v_node -> 'assignee') not between 1 and 10 then
          raise exception '"%" düğümünde kimin yapacağını seçin', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'assignee') loop
          if coalesce(v_x ->> 'kind', '') not in ('subject', 'manager', 'top_manager', 'department_head', 'role', 'position', 'person')
            or (v_x ->> 'kind' in ('role', 'position', 'person') and coalesce(v_x ->> 'id', '') !~* v_uuid) then
            raise exception '"%" düğümünde kimin yapacağını seçin', v_id using errcode = '22023';
          end if;
        end loop;
        -- Plain text the firm writes: no values are filled in.
        if jsonb_typeof(v_node -> 'title') is distinct from 'string'
          or length(btrim(v_node ->> 'title')) not between 1 and 80
          or length(coalesce(v_node ->> 'note', '')) > 300 then
          raise exception '"%" düğümünde başlık 1–80, açıklama en çok 300 karakter olmalı', v_id using errcode = '22023';
        end if;
        if jsonb_typeof(v_node -> 'sla' -> 'hours') is distinct from 'number'
          or (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160
          or coalesce(v_node -> 'sla' ->> 'mode', 'business') not in ('business', 'calendar') then
          raise exception '"%" düğümüne süre girin (1–2160 saat)', v_id using errcode = '22023';
        end if;
        if v_node ->> 'type' = 'ask' then
          if jsonb_typeof(v_node -> 'fields') is distinct from 'array'
            or jsonb_array_length(v_node -> 'fields') not between 1 and 10 then
            raise exception '"%" düğümünde 1 ile 10 arası soru olmalı', v_id using errcode = '22023';
          end if;
          for v_x in select value from jsonb_array_elements(v_node -> 'fields') loop
            v_key := coalesce(v_x ->> 'key', '');
            if v_key !~ '^[a-z][a-z0-9_]{0,39}$' or v_key in ('violations', 'exception_reason', 'sub_outcome')
              or coalesce(v_x ->> 'type', '') not in ('text', 'number', 'date', 'bool')
              or length(btrim(coalesce(v_x ->> 'label', ''))) not between 1 and 80 then
              raise exception '"%" düğümünde eksik ya da geçersiz bir soru var', v_id using errcode = '22023';
            end if;
          end loop;
          if (select count(distinct f ->> 'key') from jsonb_array_elements(v_node -> 'fields') f)
            <> jsonb_array_length(v_node -> 'fields') then
            raise exception '"%" düğümünde aynı soru iki kez var', v_id using errcode = '22023';
          end if;
        end if;
      elsif v_node ->> 'type' = 'update' then
        if jsonb_typeof(v_node -> 'set') is distinct from 'object' or v_node -> 'set' = '{}'::jsonb then
          raise exception '"%" düğümünde değiştirilecek alanı seçin', v_id using errcode = '22023';
        end if;
        for v_key, v_x in select key, value from jsonb_each(v_node -> 'set') loop
          if v_key in ('position_id', 'manager_employee_id') then
            if jsonb_typeof(v_x) <> 'string' or v_x #>> '{}' !~* v_uuid then
              raise exception '"%" düğümünde pozisyon ya da yönetici seçilmemiş', v_id using errcode = '22023';
            end if;
          elsif v_key = 'status' then
            if coalesce(v_x #>> '{}', '') not in ('active', 'on_leave', 'leaving') then
              raise exception '"%" düğümünde durum geçersiz', v_id using errcode = '22023';
            end if;
          elsif v_key = 'work_mode' then
            if coalesce(v_x #>> '{}', '') not in ('office', 'hybrid', 'remote', 'field') then
              raise exception '"%" düğümünde çalışma şekli geçersiz', v_id using errcode = '22023';
            end if;
          elsif v_key = 'title' then
            if jsonb_typeof(v_x) <> 'string' or length(btrim(v_x #>> '{}')) not between 1 and 100 then
              raise exception '"%" düğümünde unvan 1–100 karakter olmalı', v_id using errcode = '22023';
            end if;
          elsif v_key in ('probation_end_date', 'contract_end_date') then
            perform private.flow_check_expr(v_x);
            if v_x ->> 'var' like 'secret.%' then
              raise exception '"%" düğümünde maaş değeri kullanılamaz', v_id using errcode = '22023';
            end if;
          else
            raise exception '"%" düğümünde akışın değiştiremeyeceği bir alan var', v_id using errcode = '22023';
          end if;
        end loop;
      elsif coalesce(v_node ->> 'flow_id', '') !~* v_uuid then
        raise exception '"%" düğümünde çağrılacak akışı seçin', v_id using errcode = '22023';
      end if;
      v_plain := jsonb_set(v_plain, array['nodes', v_id],
        jsonb_build_object('type', 'wait', 'seconds', 1, 'next', v_node ->> 'next'));
    end loop;
  end if;
  if jsonb_typeof(p_def -> 'nodes') = 'object' then
    for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes') where value -> 'effect' ? 'advance' loop
      v_x := v_node #> '{effect,advance}';
      if v_node ->> 'type' <> 'end' or v_node ->> 'outcome' is distinct from 'approved' or not v_x ? 'amount' then
        raise exception '"%" düğümünde avans kaydı yalnızca onaylı bitişte, tutarıyla açılır', v_id using errcode = '22023';
      end if;
      for v_key, v_x in select key, value from jsonb_each(v_node #> '{effect,advance}') loop
        perform private.flow_check_expr(v_x);
        if v_key not in ('amount', 'installments', 'kind', 'return_on') or v_x ->> 'var' like 'secret.%' then
          raise exception '"%" düğümünde avans ayarı geçersiz', v_id using errcode = '22023';
        end if;
      end loop;
      v_x := v_node #> '{effect,advance}';
      if coalesce(v_x ->> 'kind', 'salary') not in ('salary', 'travel', 'emergency')
        or (v_x ->> 'kind' = 'travel' and not v_x ? 'return_on') then
        raise exception '"%" düğümünde seyahat avansı dönüş tarihiyle açılır', v_id using errcode = '22023';
      end if;
    end loop;
  end if;
  perform private.flow_validate_nodes(v_plain);
  perform private.flow_trigger_check(p_def);
end
$$;

create or replace function private.flow_validate_nodes(p_def jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_id text;
  v_node jsonb;
  v_next text;
  v_x jsonb;
begin
  if jsonb_typeof(p_def -> 'nodes') <> 'object' or p_def -> 'nodes' = '{}'::jsonb then
    raise exception 'Akışta düğüm yok' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_def -> 'nodes')) > 200 then
    raise exception 'Akış en fazla 200 düğüm içerebilir' using errcode = '22023';
  end if;
  if not (p_def -> 'nodes' ? coalesce(p_def ->> 'start', '')) then
    raise exception 'Başlangıç düğümü tanımlı değil' using errcode = '22023';
  end if;

  if p_def ? 'form' then
    perform private.flow_form_check(p_def -> 'form');
  end if;

  for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes') loop
    case v_node ->> 'type'
      when 'compute' then
        if jsonb_typeof(v_node -> 'assign') <> 'object' then
          raise exception '"%" düğümünde hesaplanacak değer yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'assign') loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'condition' then
        if jsonb_typeof(v_node -> 'branches') <> 'array' or jsonb_array_length(v_node -> 'branches') = 0 then
          raise exception '"%" koşul düğümünde dal yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          perform private.flow_check_expr(v_x -> 'when');
          if not (p_def -> 'nodes' ? coalesce(v_x ->> 'next', '')) then
            raise exception '"%" düğümünün bir dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
          end if;
        end loop;
        if v_node ? 'else' and not (p_def -> 'nodes' ? (v_node ->> 'else')) then
          raise exception '"%" düğümünün "değilse" dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'wait' then
        if (v_node ? 'seconds') = (v_node ? 'until') then
          raise exception '"%" bekleme düğümü ya süre ya tarih içermeli', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'seconds', v_node -> 'until'));
      when 'notify' then
        if v_node ->> 'channel' = 'app' then
          if jsonb_typeof(v_node -> 'recipients') is distinct from 'array'
            or jsonb_array_length(v_node -> 'recipients') not between 1 and 10 then
            raise exception '"%" bildirim düğümünde 1 ile 10 arası alıcı seçimi olmalı', v_id using errcode = '22023';
          end if;
          for v_x in select value from jsonb_array_elements(v_node -> 'recipients') loop
            if coalesce(v_x ->> 'kind', '') not in ('subject', 'manager', 'department_head', 'role', 'position', 'person')
              or (v_x ->> 'kind' in ('role', 'position', 'person')
                and coalesce(v_x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
              raise exception '"%" bildirim düğümünde alıcı seçilmemiş', v_id using errcode = '22023';
            end if;
          end loop;
          -- Plain text the firm writes: no values are filled in, so nothing personal gets in by itself.
          if jsonb_typeof(v_node -> 'title') is distinct from 'string'
            or length(btrim(v_node ->> 'title')) not between 1 and 80
            or jsonb_typeof(coalesce(v_node -> 'text', '""')) <> 'string'
            or length(coalesce(v_node ->> 'text', '')) > 300 then
            raise exception '"%" bildirim düğümünde başlık 1–80, metin en çok 300 karakter olmalı', v_id
              using errcode = '22023';
          end if;
        elsif coalesce(v_node ->> 'channel', '') not in ('email', 'sms', 'push', 'webhook')
          or coalesce(v_node ->> 'template', '') = '' or not (v_node ? 'to') then
          raise exception '"%" bildirim düğümünde kanal, şablon veya alıcı eksik', v_id using errcode = '22023';
        end if;
        if v_node ? 'to' then
          perform private.flow_check_expr(v_node -> 'to');
        end if;
        for v_x in select value from jsonb_each(coalesce(v_node -> 'data', '{}')) loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'read' then
        if jsonb_typeof(v_node -> 'fields') <> 'object' or v_node -> 'fields' = '{}'::jsonb then
          raise exception '"%" veri okuma düğümünde alan yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'fields') loop
          if not coalesce(v_x #>> '{}' = any (private.flow_read_fields(v_node ->> 'source')), false) then
            raise exception '"%" düğümünde okunamayan alan: %', v_id, v_x #>> '{}' using errcode = '22023';
          end if;
        end loop;
        if v_node ->> 'source' = 'leave' then
          if not (v_node ? 'range') or coalesce(v_node ->> 'days_var', '') = '' then
            raise exception '"%" izin okumasında tarih aralığı veya gün değişkeni eksik', v_id using errcode = '22023';
          end if;
          perform private.flow_check_expr(v_node -> 'range');
          perform private.flow_check_expr(coalesce(v_node -> 'half', 'false'::jsonb));
          perform private.flow_check_expr(v_node -> 'start');
          perform private.flow_check_expr(v_node -> 'end');
          perform private.flow_check_expr(v_node -> 'group');
          if v_node -> 'fields' @? '$.* ? (@ == "month_hours")' and coalesce(v_node ->> 'hours_var', '') = '' then
            raise exception '"%" izin okumasında saat değişkeni eksik', v_id using errcode = '22023';
          end if;
        end if;
        if v_node ->> 'source' = 'discipline' and not (v_node ? 'since_months') then
          raise exception '"%" disiplin okumasında süre (ay) eksik', v_id using errcode = '22023';
        end if;
        if coalesce(v_node ->> 'outcome', 'approved') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" düğümünde sonuç filtresi geçersiz', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'since_months', v_node -> 'since_days'));
      when 'approval' then
        if jsonb_typeof(v_node -> 'approvers') <> 'array' or jsonb_array_length(v_node -> 'approvers') not between 1 and 10 then
          raise exception '"%" onay düğümünde 1 ile 10 arası onaylayıcı seçimi olmalı', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'approvers') loop
          if coalesce(v_x ->> 'kind', '') not in ('manager', 'top_manager', 'department_head', 'role', 'position', 'person') then
            raise exception '"%" onay düğümünde onaylayıcı türü geçersiz', v_id using errcode = '22023';
          end if;
          if v_x ->> 'kind' in ('role', 'position', 'person')
            and coalesce(v_x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            raise exception '"%" onay düğümünde rol, pozisyon veya kişi seçilmemiş', v_id using errcode = '22023';
          end if;
        end loop;
        if coalesce(v_node ->> 'quorum', 'any') not in ('any', 'all') then
          raise exception '"%" onay düğümünde "biri yeter / hepsi" seçimi geçersiz', v_id using errcode = '22023';
        end if;
        if v_node ? 'sla' then
          if jsonb_typeof(v_node -> 'sla') <> 'object'
            or jsonb_typeof(v_node -> 'sla' -> 'hours') <> 'number'
            or (v_node -> 'sla' ->> 'hours')::numeric not between 1 and 2160
            or coalesce(v_node -> 'sla' ->> 'mode', 'business') not in ('business', 'calendar') then
            raise exception '"%" onay düğümünün süresi geçersiz (1–2160 saat, iş saati ya da takvim saati)', v_id
              using errcode = '22023';
          end if;
        elsif v_node ? 'on_timeout' then
          raise exception '"%" onay düğümünde süre aşımı davranışı için önce süre girilmeli', v_id using errcode = '22023';
        end if;
        if coalesce(v_node ->> 'on_timeout', 'escalate') not in ('escalate', 'approve', 'reject', 'remind') then
          raise exception '"%" onay düğümünde süre aşımı davranışı geçersiz', v_id using errcode = '22023';
        end if;
        if not (p_def -> 'nodes' ? coalesce(v_node ->> 'approved', ''))
          or not (p_def -> 'nodes' ? coalesce(v_node ->> 'rejected', '')) then
          raise exception '"%" onay düğümünün onay ya da ret dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'rules' then
        if jsonb_typeof(v_node -> 'checks') <> 'array' or jsonb_array_length(v_node -> 'checks') not between 1 and 30 then
          raise exception '"%" kural düğümünde 1 ile 30 arası kural olmalı', v_id using errcode = '22023';
        end if;
        if (select count(distinct c ->> 'id') from jsonb_array_elements(v_node -> 'checks') c)
          <> jsonb_array_length(v_node -> 'checks') then
          raise exception '"%" kural düğümünde aynı kural kodu iki kez kullanılmış', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'checks') loop
          if coalesce(v_x ->> 'id', '') !~ '^[A-Za-z0-9_-]{1,32}$'
            or length(btrim(coalesce(v_x ->> 'label', ''))) not between 1 and 200 or not (v_x ? 'ok') then
            raise exception '"%" kural düğümünde kodu, adı ya da koşulu eksik bir kural var', v_id using errcode = '22023';
          end if;
          perform private.flow_check_expr(v_x -> 'ok');
          if v_x ? 'detail' then
            perform private.flow_check_expr(v_x -> 'detail');
          end if;
        end loop;
        if not (p_def -> 'nodes' ? coalesce(v_node ->> 'pass', '')) or not (p_def -> 'nodes' ? coalesce(v_node ->> 'reject', ''))
          or (v_node ? 'exception' and not (p_def -> 'nodes' ? coalesce(v_node ->> 'exception', ''))) then
          raise exception '"%" kural düğümünün bir dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
        if v_node ? 'wait_hours' and (jsonb_typeof(v_node -> 'wait_hours') <> 'number'
          or (v_node ->> 'wait_hours')::numeric not between 1 and 720) then
          raise exception '"%" kural düğümünde istisna bekleme süresi 1–720 saat olmalı', v_id using errcode = '22023';
        end if;
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
        end if;
        if v_node #> '{effect,leave_use,days}' is not null then
          perform private.flow_check_expr(v_node #> '{effect,leave_use,days}');
        end if;
      else
        raise exception '"%" düğümünün tipi bilinmiyor: %', v_id, coalesce(v_node ->> 'type', '(yok)')
          using errcode = '22023';
    end case;
    -- Salary is read for expressions only (decision 2026-12-17): a bare value is never kept or sent.
    for v_x in select value from jsonb_each(coalesce(v_node -> 'assign', '{}') || coalesce(v_node -> 'data', '{}'))
      union all select v_node -> 'to' where v_node ? 'to' loop
      if v_x ->> 'var' like 'secret.%' then
        raise exception '"%" düğümünde maaş değeri olduğu gibi kullanılamaz, yalnızca hesapta kullanılır', v_id
          using errcode = '22023';
      end if;
    end loop;
    if v_node ->> 'type' in ('compute', 'wait', 'notify', 'read') then
      v_next := v_node ->> 'next';
      if not (p_def -> 'nodes' ? coalesce(v_next, '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
    end if;
  end loop;
end
$$;

create or replace function private.flow_people(p_run public.flow_runs, p_sel jsonb)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_subject uuid := p_run.subject_employee_id;
begin
  return case p_sel ->> 'kind'
    when 'subject' then array[v_subject]
    when 'manager' then array[private.flow_upper(v_subject)]
    -- The end of the manager chain; for that person themselves, the same substitution rules as "manager" apply.
    when 'top_manager' then array[coalesce(
      (select a from private.flow_ancestors(v_subject) a where private.flow_upper(a) is null limit 1), v_subject)]
    when 'department_head' then array(
      select d.manager_employee_id from public.employees e
      join public.positions p on p.id = e.position_id
      join public.departments d on d.id = p.department_id
      where e.id = v_subject)
    when 'position' then array(
      select e.id from public.employees e
      where e.tenant_id = p_run.tenant_id and e.position_id = (p_sel ->> 'id')::uuid)
    when 'person' then array(
      select e.id from public.employees e
      where e.tenant_id = p_run.tenant_id and e.id = (p_sel ->> 'id')::uuid)
    else array(
      select distinct e.id from public.role_assignments ra
      join public.employees e on e.user_id = ra.user_id and e.tenant_id = ra.tenant_id
      where ra.tenant_id = p_run.tenant_id and ra.role_id = (p_sel ->> 'id')::uuid
        and (ra.scope_type = 'tenant' or exists (
          select 1 from public.employees s
          join public.positions p on p.id = s.position_id
          left join public.teams tm on tm.id = p.team_id
          where s.id = v_subject and case ra.scope_type
            when 'organization' then s.organization_id = ra.scope_id
            when 'location' then coalesce(s.location_id, p.location_id) = ra.scope_id
            when 'department' then ra.scope_id in (p.department_id, tm.department_id)
            when 'team' then p.team_id = ra.scope_id
            when 'own_team' then e.id in (select private.flow_ancestors(s.id))
            else false end)))
  end;
end
$$;

create or replace function private.flow_read(p_run public.flow_runs, p_node jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_n numeric;
  v_range jsonb;
  v_from date;
  v_to date;
  v_half boolean;
  v_days numeric;
  v_overlap int;
  v_start text;
  v_end text;
  v_hours numeric;
  v_day_hours numeric;
  v_month numeric;
begin
  if p_run.subject_employee_id is null then
    raise exception 'Akışın çalışanı yok, veri okunamaz' using errcode = '22023';
  end if;
  case p_node ->> 'source'
    when 'employee' then
      select to_jsonb(e) || coalesce(to_jsonb(p) - 'custom', '{}')
        || jsonb_build_object('department_id', pos.department_id, 'team_id', pos.team_id)
      into v_row
      from public.employees e
      left join public.employee_personal p on p.employee_id = e.id
      left join public.positions pos on pos.id = e.position_id
      where e.id = p_run.subject_employee_id;
    when 'salary' then
      if not (select payroll_data_enabled from public.tenants where id = p_run.tenant_id)
        and p_node ->> 'optional' is distinct from 'true' then
        raise exception 'Ücret ve banka bilgileri kapalı, maaş okunamaz' using errcode = '22023';
      end if;
      select jsonb_build_object('net', private.unseal(s.tenant_id, s.net)::numeric,
          'gross', private.unseal(s.tenant_id, s.gross)::numeric, 'currency', s.currency, 'pay_type', s.pay_type,
          'valid_from', s.valid_from)
      into v_row
      from private.employee_salaries s
      where s.employee_id = p_run.subject_employee_id and s.valid_from <= current_date
        and (select payroll_data_enabled from public.tenants where id = p_run.tenant_id)
      order by s.valid_from desc
      limit 1;
    when 'discipline' then
      v_n := private.flow_num(private.flow_eval(p_node -> 'since_months', p_run.context));
      select jsonb_build_object('count', count(*), 'last_issued_on', max(d.issued_on))
      into v_row
      from public.employee_discipline d
      where d.employee_id = p_run.subject_employee_id
        and d.issued_on > current_date - make_interval(months => v_n::int);
    when 'runs' then
      -- Earlier runs of the same flow for the same employee; failed and cancelled runs do not count.
      v_n := private.flow_num(private.flow_eval(p_node -> 'since_days', p_run.context));
      select jsonb_build_object('count', count(*), 'last_started_at', max(r.started_at))
      into v_row
      from public.flow_runs r
      join public.flow_versions v on v.id = r.flow_version_id
      where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
        and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
        and r.status not in ('failed', 'cancelled')
        and (not (p_node ? 'outcome') or r.outcome = p_node ->> 'outcome')
        and (v_n is null or r.started_at > now() - make_interval(days => v_n::int));
    when 'leave' then
      -- p_node.range = {from, to} (the request's date range), half = true for a half day,
      -- days_var = the variable that holds this flow's requested days (summed over the person's other open runs).
      -- start, end = 'HH:MM' of an hourly leave; hours_var = the variable with the counted hours, summed into
      -- month_hours over the other requests of the same calendar month with the same value of "group".
      v_range := private.flow_eval(p_node -> 'range', p_run.context);
      v_from := private.try_date(v_range ->> 'from');
      v_to := private.try_date(v_range ->> 'to');
      if v_from is null or v_to is null or v_to < v_from or v_to - v_from > 366 then
        raise exception 'İzin tarih aralığı geçersiz' using errcode = '22023';
      end if;
      v_half := coalesce(private.flow_eval(p_node -> 'half', p_run.context) = 'true'::jsonb, false);
      v_days := private.leave_work_days(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to);
      v_start := private.flow_eval(p_node -> 'start', p_run.context) #>> '{}';
      v_end := private.flow_eval(p_node -> 'end', p_run.context) #>> '{}';
      v_day_hours := private.leave_work_hours(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to, null, null);
      if v_start is not null and v_end is not null then
        v_hours := private.leave_work_hours(p_run.tenant_id, p_run.subject_employee_id, v_from, v_to, v_start, v_end);
        v_days := case when v_day_hours > 0 then round(v_days * v_hours / v_day_hours, 2) else 0 end;
      else
        v_hours := case when v_half then v_day_hours / 2 else v_day_hours end;
      end if;
      if p_node ? 'hours_var' then
        select coalesce(sum((r.context -> 'vars' ->> (p_node ->> 'hours_var'))::numeric), 0) into v_month
        from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
        where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
          and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
          and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
          and date_trunc('month', private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'from')::timestamp)
            = date_trunc('month', v_from::timestamp)
          and private.flow_eval(p_node -> 'group', r.context) = private.flow_eval(p_node -> 'group', p_run.context);
      end if;
      -- Other requests of the same flow and person, open or approved, whose dates touch this range.
      select count(*)::int into v_overlap
      from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
      where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
        and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
        and (r.status in ('running', 'waiting') or (r.status = 'completed' and r.outcome = 'approved'))
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'from') <= v_to
        and private.try_date(private.flow_eval(p_node -> 'range', r.context) ->> 'to') >= v_from
        -- Two hourly leaves on one day are fine when their hours do not touch.
        and not coalesce(private.flow_eval(p_node -> 'end', r.context) #>> '{}' <= v_start
          or private.flow_eval(p_node -> 'start', r.context) #>> '{}' >= v_end, false);
      select jsonb_build_object('balance', l.balance, 'overlap', v_overlap,
        'pending', coalesce((select sum((r.context -> 'vars' ->> (p_node ->> 'days_var'))::numeric)
          from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where v.flow_id = (select flow_id from public.flow_versions where id = p_run.flow_version_id)
            and r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
            and r.status in ('running', 'waiting')), 0),
        'days', case when v_half and v_from = v_to then 0.5 else v_days end,
        'single', v_from = v_to, 'span', v_to - v_from + 1, 'hours', round(v_hours, 2), 'month_hours', v_month)
      into v_row
      from private.employee_leave(p_run.subject_employee_id) l;
    when 'expense' then
      -- Monthly expense budget of the employee's department. spent = the department's other open or approved claims
      -- opened in the same month (Istanbul), over any flow with expense lines. No budget: over is false.
      with claims as (
        select r.id, sum((r.context #>> array['input', x.f ->> 'key', 'total'])::numeric) as total
        from public.flow_runs r
        join public.flow_versions v on v.id = r.flow_version_id
        join public.employees e on e.id = r.subject_employee_id
        join public.positions pos on pos.id = e.position_id
        cross join lateral jsonb_array_elements(coalesce(v.definition #> '{form,fields}', '[]')) x(f)
        where r.tenant_id = p_run.tenant_id and x.f ->> 'type' = 'expense_lines'
          and pos.department_id = (select p.department_id from public.employees me
            join public.positions p on p.id = me.position_id where me.id = p_run.subject_employee_id)
          and date_trunc('month', r.started_at at time zone 'Europe/Istanbul')
            = date_trunc('month', p_run.started_at at time zone 'Europe/Istanbul')
          and (r.id = p_run.id or r.status in ('running', 'waiting')
            or (r.status = 'completed' and r.outcome = 'approved'))
        group by r.id
      ), sums as (
        select coalesce(sum(c.total) filter (where c.id <> p_run.id), 0) as spent, coalesce(sum(c.total), 0) as total
        from claims c
      )
      select jsonb_build_object('budget', b.amount, 'spent', s.spent, 'over', coalesce(s.total > b.amount, false))
      into v_row
      from sums s
      left join public.department_budgets b on b.department_id = (select p.department_id from public.employees me
        join public.positions p on p.id = me.position_id where me.id = p_run.subject_employee_id);
    when 'advance' then
      -- Open records and requests still on their way to one. The lock makes a second request filed at the same
      -- moment wait for the first, so it sees it.
      perform pg_advisory_xact_lock(hashtextextended('advance:' || p_run.subject_employee_id::text, 0));
      select jsonb_build_object('open',
        (select count(*) from public.advances a
          where a.employee_id = p_run.subject_employee_id and a.kind = 'salary' and a.status in ('approved', 'paid'))
        + (select count(*) from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
          where r.subject_employee_id = p_run.subject_employee_id and r.id <> p_run.id
            and r.status in ('running', 'waiting') and jsonb_path_exists(v.definition, '$.nodes.*.effect.advance ? (!exists(@.kind) || @.kind == "salary")')))
      into v_row;
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
end
$$;

-- Approved emergency advances still without a document: remind every third day from two days before the due date,
-- for a month. Overdue ones are also told to those who manage advances. Nothing is blocked.
create function private.run_advance_documents(p_today date default (now() at time zone 'Europe/Istanbul')::date)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
  v_id uuid;
  v_count int := 0;
begin
  for v_id in
    select a.id from public.advances a
    join public.tenants t on t.id = a.tenant_id
    join public.employees e on e.id = a.employee_id
    where a.kind = 'emergency' and a.status in ('approved', 'paid') and a.doc_seen_at is null
      and t.status in ('trial', 'active') and e.status <> 'left' and private.tenant_has_feature(a.tenant_id, 'advances')
      and p_today between a.doc_due_on - 2 and a.doc_due_on + 30
      and (a.doc_reminded_on is null or p_today >= a.doc_reminded_on + 3)
      and not exists (select 1 from private.advance_documents d where d.run_id = a.run_id)
  loop
    begin
      select * into v from public.advances where id = v_id and doc_seen_at is null for update skip locked;
      if v.id is null then
        continue;
      end if;
      insert into public.notifications (tenant_id, employee_id, kind, data)
      values (v.tenant_id, v.employee_id, 'advance_document', jsonb_build_object('team', false, 'due_on', v.doc_due_on));
      -- Once, at the first reminder after the date.
      if p_today > v.doc_due_on and coalesce(v.doc_reminded_on, v.doc_due_on) <= v.doc_due_on then
        insert into public.notifications (tenant_id, employee_id, kind, data)
        select distinct v.tenant_id, e.id, 'advance_document', jsonb_build_object('team', true, 'due_on', v.doc_due_on,
          'subject_name', (select s.first_name || ' ' || s.last_name from public.employees s where s.id = v.employee_id))
        from public.employees e
        join public.role_assignments ra on ra.user_id = e.user_id and ra.tenant_id = e.tenant_id and ra.scope_type = 'tenant'
        join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'advances.manage'
        where e.tenant_id = v.tenant_id and e.status <> 'left' and e.id <> v.employee_id;
      end if;
      update public.advances set doc_reminded_on = p_today where id = v.id;
      v_count := v_count + 1;
    exception when others then
      raise warning 'advance document %: %', v_id, sqlstate;
    end;
  end loop;
  return v_count;
end
$$;
revoke all on function private.run_advance_documents(date) from public, anon, authenticated;
select cron.schedule('advance-documents', '10 6 * * *', 'select private.run_advance_documents()');

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid', 'advance_reminder', 'advance_converted', 'advance_document'));

create or replace function private.push_topic(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('approval_decided', 'exception_offered', 'rules_rejected', 'flow_message', 'request_completed',
      'request_withdrawn', 'advance_paid', 'advance_reminder', 'advance_converted', 'advance_document')
      then 'requests'
    when p_kind in ('announcement', 'announcement_reminder') then 'announcements'
    when p_kind in ('celebration', 'congratulation') then 'celebrations'
    when p_kind in ('document_ack', 'document_expiring', 'document_reminder', 'asset_assigned', 'policy_published')
      then 'documents'
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment', 'task_assigned', 'task_reminder') then 'tasks'
  end
$$;

create or replace function private.export_tenant_data(p_tenant_id uuid, p_sensitive boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  result jsonb;
  files jsonb;
begin
  select * into t from public.tenants where id = p_tenant_id
    and owner_user_id = (select auth.uid()) and status <> 'anonymized';
  if not found or p_sensitive is null then
    raise exception 'owner required' using errcode = '42501';
  end if;
  -- amr keeps the time of the real password entry; refreshing the session does not renew it.
  if not exists (select 1 from jsonb_array_elements(coalesce((select auth.jwt()) -> 'amr', '[]')) a
    where a ->> 'method' = 'password'
      and to_timestamp((a ->> 'timestamp')::double precision) > now() - interval '15 minutes') then
    raise exception 'recent password required' using errcode = '28000';
  end if;

  with person as (
    select e.id, e.employee_no as no, e.first_name || ' ' || e.last_name as name
    from public.employees e where e.tenant_id = p_tenant_id
  )
  select jsonb_build_object(
    -- The SGK number is the TCKN for many people, so it follows the sensitive choice.
    'employees', (select jsonb_agg(to_jsonb(x) - 'sgk_no'
        || case when p_sensitive then jsonb_build_object('sgk_no', x.sgk_no) else '{}' end order by x.employee_no) from (
      select e.employee_no, e.first_name, e.last_name, e.status, o.name as organization, d.name as department,
        tm.name as team, p.name as position, l.name as location, e.title, m.name as manager, dp.name as deputy,
        e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
        e.work_mode, e.leave_date, e.leave_reason, e.work_email, e.extension,
        array_to_string(e.driving_licences, ', ') as driving_licences, e.licence_expiry_date, e.osh_training_date,
        e.education_level, sb.name as salary_band, cc.name as cost_center, ep.mobile_phone, ep.personal_email,
        ep.birth_date, ep.gender, ep.nationality, ep.marital_status, ep.children_count, ep.address, ep.city,
        ep.district, ep.neighborhood, ep.retired, ep.military_status, ep.school, ep.school_department, ep.emergency_name,
        ep.emergency_relation, ep.emergency_phone, ep.sgk_no
      from public.employees e
      left join public.employee_personal ep on ep.employee_id = e.id
      left join public.positions p on p.id = e.position_id
      left join public.departments d on d.id = p.department_id
      left join public.teams tm on tm.id = p.team_id
      left join public.organizations o on o.id = coalesce(e.organization_id, p.organization_id)
      left join public.locations l on l.id = coalesce(e.location_id, p.location_id)
      left join public.employee_managers em on em.employee_id = e.id
      left join person m on m.id = em.manager_employee_id
      left join person dp on dp.id = e.deputy_employee_id
      left join public.salary_bands sb on sb.id = e.salary_band_id
      left join public.cost_centers cc on cc.id = e.cost_center_id
      where e.tenant_id = p_tenant_id) x),
    'custom_values', (select jsonb_agg(to_jsonb(x) order by x.employee_no, x.field) from (
      select pn.no as employee_no, pn.name, f.label as field,
        case when jsonb_typeof(v.value) = 'array'
          then (select string_agg(i, ', ') from jsonb_array_elements_text(v.value) i)
          else v.value #>> '{}' end as value
      from public.employees e
      join person pn on pn.id = e.id
      left join public.employee_personal ep on ep.employee_id = e.id
      cross join lateral jsonb_each(coalesce(e.custom, '{}') || coalesce(ep.custom, '{}')) v
      join public.custom_fields f on f.id::text = v.key
      where e.tenant_id = p_tenant_id) x),
    'languages', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'language', a.language, 'level', a.level) order by pn.no)
      from public.employee_languages a join person pn on pn.id = a.employee_id),
    'certificates', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'certificate', a.name, 'issuer', a.issuer, 'expires_on', a.expires_on) order by pn.no)
      from public.employee_certificates a join person pn on pn.id = a.employee_id),
    'departments', (select jsonb_agg(jsonb_build_object('organization', o.name, 'department', d.name,
        'parent', pd.name, 'manager', m.name) order by o.name, d.name)
      from public.departments d join public.organizations o on o.id = d.organization_id
      left join public.departments pd on pd.id = d.parent_department_id
      left join person m on m.id = d.manager_employee_id where d.tenant_id = p_tenant_id),
    'positions', (select jsonb_agg(jsonb_build_object('organization', o.name, 'department', d.name,
        'team', tm.name, 'position', p.name, 'reports_to', pp.name, 'location', l.name, 'headcount', p.headcount)
        order by o.name, d.name, p.name)
      from public.positions p join public.departments d on d.id = p.department_id
      join public.organizations o on o.id = p.organization_id
      left join public.teams tm on tm.id = p.team_id
      left join public.positions pp on pp.id = p.parent_position_id
      left join public.locations l on l.id = p.location_id where p.tenant_id = p_tenant_id),
    'locations', (select jsonb_agg(jsonb_build_object('organization', o.name, 'location', l.name) order by o.name, l.name)
      from public.locations l join public.organizations o on o.id = l.organization_id
      where l.tenant_id = p_tenant_id),
    'leave_balances', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'accrued', b.accrued, 'adjusted', b.adjusted, 'used', b.used, 'balance', b.balance) order by pn.no)
      from public.employees e join person pn on pn.id = e.id
      cross join lateral private.employee_leave(e.id) b where e.status <> 'left'),
    'advances', (select jsonb_agg(jsonb_build_object('advance', a.id, 'employee_no', pn.no, 'name', pn.name,
        'kind', a.kind, 'return_on', a.return_on, 'converted_on', a.converted_on, 'doc_due_on', a.doc_due_on, 'doc_seen_at', a.doc_seen_at, 'amount', a.amount, 'installments', a.installments, 'status', a.status, 'paid_on', a.paid_on,
        'note', a.note, 'created_at', a.created_at) order by a.created_at)
      from public.advances a join person pn on pn.id = a.employee_id where a.tenant_id = p_tenant_id),
    'advance_installments', (select jsonb_agg(jsonb_build_object('advance', i.advance_id, 'employee_no', pn.no,
        'month', i.month, 'amount', i.amount, 'deducted_on', i.deducted_on) order by i.advance_id, i.seq)
      from public.advance_installments i join person pn on pn.id = i.employee_id where i.tenant_id = p_tenant_id),
    'advance_settlements', (select jsonb_agg(jsonb_build_object('advance', s.advance_id, 'employee_no', pn.no,
        'amount', s.amount, 'claimed', s.claimed, 'note', s.note, 'created_at', s.created_at) order by s.created_at)
      from public.advance_settlements s join person pn on pn.id = s.employee_id where s.tenant_id = p_tenant_id),
    'leave_entries', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'days', a.days, 'on_date', a.on_date, 'note', a.note) order by pn.no, a.on_date)
      from public.leave_entries a join person pn on pn.id = a.employee_id),
    'requests', (select jsonb_agg(jsonb_build_object('request', r.id, 'flow', f.name, 'employee_no', pn.no,
        'name', pn.name, 'status', r.status, 'outcome', r.outcome, 'started_at', r.started_at,
        'ended_at', r.ended_at) order by r.started_at)
      from public.flow_runs r join public.flow_versions fv on fv.id = r.flow_version_id
      join public.flows f on f.id = fv.flow_id
      left join person pn on pn.id = r.subject_employee_id where r.tenant_id = p_tenant_id),
    'request_fields', (select jsonb_agg(jsonb_build_object('request', r.id, 'field', x.f ->> 'label',
        'value', r.context -> 'input' ->> (x.f ->> 'key')) order by r.started_at, r.id, x.n)
      from public.flow_runs r join public.flow_versions fv on fv.id = r.flow_version_id
      cross join lateral jsonb_array_elements(fv.definition -> 'form' -> 'fields') with ordinality x(f, n)
      where r.tenant_id = p_tenant_id and x.f ->> 'type' <> 'file'
        and r.context -> 'input' ->> (x.f ->> 'key') is not null),
    'approvals', (select jsonb_agg(jsonb_build_object('request', a.run_id, 'employee_no', pn.no, 'name', pn.name,
        'status', a.status, 'comment', a.comment, 'created_at', a.created_at, 'decided_at', a.decided_at)
        order by a.created_at)
      from public.flow_approvals a join person pn on pn.id = a.approver_employee_id),
    'tasks', (select jsonb_agg(jsonb_build_object('request', k.run_id, 'employee_no', pn.no, 'name', pn.name,
        'kind', k.kind, 'title', k.title, 'note', k.note, 'answer', k.answer, 'status', k.status,
        'created_at', k.created_at, 'done_at', k.done_at) order by k.created_at)
      from public.flow_tasks k join person pn on pn.id = k.assignee_employee_id where k.tenant_id = p_tenant_id),
    'announcements', (select jsonb_agg(jsonb_build_object('title', a.title, 'kind', a.kind, 'status', a.status,
        'audience', a.audience, 'published_at', a.published_at, 'body', a.body) order by a.created_at)
      from public.announcements a where a.tenant_id = p_tenant_id),
    'announcement_reads', (select jsonb_agg(jsonb_build_object('title', a.title, 'published_at', a.published_at,
        'employee_no', pn.no, 'name', pn.name, 'read_at', r.read_at, 'acked_at', r.acked_at)
        order by a.created_at, pn.no)
      from public.announcement_recipients r join public.announcements a on a.id = r.announcement_id
      join person pn on pn.id = r.employee_id),
    'company_documents', (select jsonb_agg(jsonb_build_object('title', c.title, 'category', c.category,
        'description', c.description, 'status', c.status, 'valid_until', c.valid_until, 'version', v.version,
        'note', v.note, 'created_at', v.created_at) order by c.title, v.version)
      from public.company_documents c join public.document_versions v on v.document_id = c.id
      where c.tenant_id = p_tenant_id),
    'document_acks', (select jsonb_agg(jsonb_build_object('title', c.title, 'version', a.version,
        'employee_no', pn.no, 'name', pn.name, 'acked_at', a.acked_at) order by c.title, a.version, pn.no)
      from public.document_acks a join public.company_documents c on c.id = a.document_id
      join person pn on pn.id = a.employee_id),
    'assets', (select jsonb_agg(jsonb_build_object('tag', a.tag, 'asset', a.name, 'category', a.category,
        'serial_no', a.serial_no, 'status', a.status, 'note', a.note) order by a.tag)
      from public.assets a where a.tenant_id = p_tenant_id),
    'asset_assignments', (select jsonb_agg(jsonb_build_object('tag', a.tag, 'asset', a.name,
        'employee_no', pn.no, 'name', pn.name, 'assigned_at', s.assigned_at, 'confirmed_at', s.confirmed_at,
        'returned_at', s.returned_at, 'note', s.note, 'return_note', s.return_note) order by a.tag, s.assigned_at)
      from public.asset_assignments s join public.assets a on a.id = s.asset_id
      join person pn on pn.id = s.employee_id),
    'checklist_tasks', (select jsonb_agg(jsonb_build_object('kind', r.kind, 'employee_no', pn.no, 'name', pn.name,
        'anchor_on', r.anchor_on, 'task', k.title, 'who', k.who, 'assignee', pa.name, 'due_on', k.due_on,
        'done_at', k.done_at) order by r.anchor_on, pn.no, k.sort)
      from public.checklist_runs r join public.checklist_tasks k on k.run_id = r.id
      join person pn on pn.id = r.employee_id left join person pa on pa.id = k.assignee_id),
    'discipline', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'issued_on', a.issued_on, 'ends_on', a.ends_on)
        || case when p_sensitive then jsonb_build_object('note', private.unseal(p_tenant_id, a.note)) else '{}' end
        order by pn.no, a.issued_on)
      from public.employee_discipline a join person pn on pn.id = a.employee_id),
    'employee_documents', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'kind', a.kind, 'title', a.title, 'valid_until', a.valid_until, 'created_at', a.created_at)
        order by pn.no, a.created_at)
      from public.employee_documents a join person pn on pn.id = a.employee_id),
    'consents', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name, 'kind', a.kind,
        'version', a.version, 'source', a.source, 'given_at', a.given_at, 'withdrawn_at', a.withdrawn_at)
        order by pn.no, a.given_at)
      from public.employee_consents a join person pn on pn.id = a.employee_id),
    'policies', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', v.version, 'status', v.status,
        'published_at', v.published_at, 'body', v.body) order by p.name, v.version)
      from public.policy_versions v join public.policies p on p.id = v.policy_id where p.tenant_id = p_tenant_id),
    'policy_parameters', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', v.version,
        'code', x.code, 'label', x.label, 'value', x.value #>> '{}', 'unit', x.unit) order by p.name, v.version, x.sort)
      from public.policy_parameters x join public.policy_versions v on v.id = x.policy_version_id
      join public.policies p on p.id = v.policy_id where x.tenant_id = p_tenant_id),
    'policy_acks', (select jsonb_agg(jsonb_build_object('policy', p.name, 'version', a.version,
        'employee_no', pn.no, 'name', pn.name, 'acked_at', a.acked_at) order by p.name, a.version, pn.no)
      from public.policy_acks a join public.policies p on p.id = a.policy_id
      join person pn on pn.id = a.employee_id),
    'legal_texts', (select jsonb_agg(jsonb_build_object('kind', a.kind, 'version', a.version,
        'published_at', a.published_at, 'body', a.body) order by a.kind, a.version)
      from public.tenant_legal_texts a where a.tenant_id = p_tenant_id)
  ) into result;

  -- The firm's own switches decide here as on the card: a section that is off is not shown anywhere.
  if p_sensitive and t.payroll_data_enabled then
    result := result || jsonb_build_object(
      'secure', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'national_id', private.unseal(p_tenant_id, s.national_id),
          'iban', private.unseal(p_tenant_id, s.iban)) order by e.employee_no)
        from private.employee_secure s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id),
      'salaries', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'valid_from', s.valid_from, 'pay_type', s.pay_type,
          'currency', s.currency, 'net', private.unseal(p_tenant_id, s.net),
          'gross', private.unseal(p_tenant_id, s.gross)) order by e.employee_no, s.valid_from)
        from private.employee_salaries s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id));
  end if;
  if p_sensitive and t.special_data_enabled then
    result := result || jsonb_build_object(
      'special', (select jsonb_agg(jsonb_build_object('employee_no', e.employee_no,
          'name', e.first_name || ' ' || e.last_name, 'disability', private.unseal(p_tenant_id, s.disability),
          'disability_rate', private.unseal(p_tenant_id, s.disability_rate),
          'blood_group', private.unseal(p_tenant_id, s.blood_group),
          'health_check_date', private.unseal(p_tenant_id, s.health_check_date)) order by e.employee_no)
        from private.employee_special s join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id and exists (select 1 from public.employee_consents c
          where c.employee_id = s.employee_id and c.kind = 'special_data' and c.withdrawn_at is null)));
  end if;

  -- Staff documents and request files can be identity cards or health reports: they follow the sensitive choice.
  select coalesce(jsonb_agg(to_jsonb(x)), '[]') into files from (
    select 'avatars' as bucket, e.avatar_path as path, 'fotograflar' as folder,
      e.employee_no || ' ' || e.first_name || ' ' || e.last_name as name
    from public.employees e where e.tenant_id = p_tenant_id and e.avatar_path is not null
    union all
    select 'library', v.file_path, 'evrak', c.title || ' s' || v.version
    from public.document_versions v join public.company_documents c on c.id = v.document_id
    where v.tenant_id = p_tenant_id
    union all
    select 'request-files', r.file_path, 'talepler', r.run_id || ' ' || r.field_key
    from public.flow_run_files r where r.tenant_id = p_tenant_id and p_sensitive
    union all
    select 'documents', d.file_path, 'personel', e.employee_no || ' ' || e.first_name || ' ' || e.last_name || ' ' || d.kind
    from public.employee_documents d join public.employees e on e.id = d.employee_id
    where d.tenant_id = p_tenant_id and p_sensitive
  ) x;

  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'export', 'tenants', p_tenant_id::text, jsonb_build_object(
    'sensitive', p_sensitive, 'payroll', result ? 'secure', 'special', result ? 'special', 'files', jsonb_array_length(files),
    'employees', coalesce(jsonb_array_length(nullif(result -> 'employees', 'null')), 0)));

  return result || jsonb_build_object('files', files);
end
$$;

create or replace function private.shred_anonymized_tenant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.employee_discipline where tenant_id = new.id;
  delete from private.employee_special where tenant_id = new.id;
  delete from private.employee_salaries where tenant_id = new.id;
  delete from private.employee_secure where tenant_id = new.id;
  -- Unsent values of these two would otherwise stay: a locked firm's queue is never claimed.
  delete from private.outbox where tenant_id = new.id and channel in ('webhook', 'document');
  delete from private.webhook_endpoints where tenant_id = new.id;
  update public.advances set note = null where tenant_id = new.id;
  delete from private.advance_documents where tenant_id = new.id;
  update public.advance_settlements set note = null where tenant_id = new.id;
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;


insert into public.flow_templates (key, name, summary, policy_template_key, definition, sort)
select 'emergency_advance', 'Acil durum avansı',
  'Sağlık, vefat, afet gibi durumlar için. Kıdem şartı aranmaz; en üst yöneticinin (ya da vekilinin) tek onayı yeter. Belge sonradan da yüklenebilir.',
  'advance', $tpl${"start": "maas", "form": {"fields": [
    {"key": "tutar", "label": "Avans tutarı", "type": "money", "required": true},
    {"key": "taksit", "label": "Taksit sayısı (boş bırakılırsa tek seferde)", "type": "number", "required": false, "min": 1, "max": {"param": "P-25"}},
    {"key": "aciklama", "label": "Kısa açıklama (sağlık bilgisi yazmayın)", "type": "text", "required": true}]},
  "nodes": {
    "maas": {"type": "read", "source": "salary", "fields": {"net_maas": "net"}, "optional": true, "next": "hesap"},
    "hesap": {"type": "compute", "assign": {"oran": {"op": "round", "args": [{"op": "div", "args": [{"op": "mul", "args": [{"var": "input.tutar"}, 100]}, {"var": "secret.net_maas"}]}, 1]}}, "next": "kural"},
    "kural": {"type": "rules", "pass": "onay", "reject": "ret", "checks": [
      {"id": "P-23", "label": "Acil avans üst sınırı aşılmıyor", "ok": {"op": "or", "args": [{"op": "is_null", "args": [{"var": "vars.oran"}]}, {"op": "lte", "args": [{"var": "vars.oran"}, {"op": "mul", "args": [{"param": "P-23"}, 100]}]}]}},
      {"id": "P-18", "label": "Aylık kesinti sınırı aşılmıyor", "ok": {"op": "or", "args": [{"op": "is_null", "args": [{"var": "input.taksit"}]}, {"op": "lte", "args": [{"var": "input.taksit"}, 1]}, {"op": "is_null", "args": [{"var": "vars.oran"}]}, {"op": "lte", "args": [{"var": "vars.oran"}, {"op": "mul", "args": [{"param": "P-18"}, {"var": "input.taksit"}]}]}]}}]},
    "onay": {"type": "approval", "approvers": [{"kind": "top_manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"},
    "tamam": {"type": "end", "outcome": "approved", "effect": {"advance": {"kind": "emergency", "amount": {"var": "input.tutar"}, "installments": {"var": "input.taksit"}}}},
    "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb, 3;
select private.flow_validate(definition) from public.flow_templates;
