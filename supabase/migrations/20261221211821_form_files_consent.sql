-- Form file and consent fields (Faz 2, PR F2.5b; doc §9).
-- * file: a PDF / image uploaded to the private `request-files` bucket by the requester
--   ({tenant}/{employee}/{uuid}.{ext}, 10 MB). The form value is the object path; start_request checks the
--   object exists and is the caller's. Who may read it: the requester, the approvers of the run and
--   flows.view holders, through flow_run_files (written when the request starts).
-- * consent: a checkbox ("okudum, onaylıyorum"). Value true; required means it must be ticked. Who and when
--   is the run itself (started_by, started_at) and the form text is part of the published version.
-- * Test mode cannot upload, so flow_simulate drops "required" from file fields.

create or replace function private.flow_form_check(p_form jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_f jsonb;
  v_keys text[] := '{}';
  v_key text;
  v_o jsonb;
begin
  if jsonb_typeof(p_form -> 'fields') <> 'array' or jsonb_array_length(p_form -> 'fields') not between 1 and 50 then
    raise exception 'Formda 1 ile 50 arası alan olmalı' using errcode = '22023';
  end if;
  for v_f in select value from jsonb_array_elements(p_form -> 'fields') loop
    v_key := v_f ->> 'key';
    if coalesce(v_key, '') !~ '^[a-z][a-z0-9_]{0,31}$' then
      raise exception 'Form alanının kodu geçersiz: %', coalesce(v_key, '(yok)') using errcode = '22023';
    end if;
    if v_key = any (v_keys) then
      raise exception 'Formda "%" kodu iki kez kullanılmış', v_key using errcode = '22023';
    end if;
    v_keys := v_keys || v_key;
    if length(btrim(coalesce(v_f ->> 'label', ''))) not between 1 and 100 then
      raise exception '"%" alanının adı 1–100 karakter olmalı', v_key using errcode = '22023';
    end if;
    if coalesce(v_f ->> 'type', '') not in ('text', 'number', 'money', 'date', 'date_range', 'list', 'person', 'file', 'consent') then
      raise exception '"%" alanının tipi geçersiz', v_key using errcode = '22023';
    end if;
    if v_f ->> 'type' = 'list' then
      if jsonb_typeof(v_f -> 'options') <> 'array' or jsonb_array_length(v_f -> 'options') not between 1 and 50
        or exists (select 1 from jsonb_array_elements(v_f -> 'options') o
          where jsonb_typeof(o) <> 'string' or length(o #>> '{}') not between 1 and 100) then
        raise exception '"%" liste alanında 1–50 seçenek olmalı', v_key using errcode = '22023';
      end if;
    end if;
    foreach v_key in array array['show_if', 'min', 'max'] loop
      if v_f ? v_key then
        perform private.flow_check_expr(v_f -> v_key);
      end if;
    end loop;
    if v_f ? 'prefill' and not coalesce(v_f ->> 'prefill' = any (private.flow_read_fields('employee')), false) then
      raise exception '"%" alanı personel kartından doldurulamaz: %', v_f ->> 'key', v_f ->> 'prefill'
        using errcode = '22023';
    end if;
  end loop;
  if p_form ? 'duplicate_minutes' and (jsonb_typeof(p_form -> 'duplicate_minutes') <> 'number'
    or (p_form ->> 'duplicate_minutes')::numeric not between 0 and 1440) then
    raise exception 'Mükerrer talep süresi 0–1440 dakika olmalı' using errcode = '22023';
  end if;
  if p_form ? 'limit_per_hour' and (jsonb_typeof(p_form -> 'limit_per_hour') <> 'number'
    or (p_form ->> 'limit_per_hour')::numeric not between 1 and 100) then
    raise exception 'Saatlik talep sınırı 1–100 olmalı' using errcode = '22023';
  end if;
  if p_form ? 'reject_cooldown' then
    v_o := p_form -> 'reject_cooldown';
    if jsonb_typeof(v_o) <> 'object' or jsonb_typeof(v_o -> 'count') <> 'number' or jsonb_typeof(v_o -> 'hours') <> 'number'
      or (v_o ->> 'count')::numeric not between 1 and 20 or (v_o ->> 'hours')::numeric not between 1 and 720 then
      raise exception 'Ret sonrası bekleme: 1–20 ret ve 1–720 saat olmalı' using errcode = '22023';
    end if;
  end if;
end
$$;

create or replace function private.flow_form_validate(p_tenant uuid, p_form jsonb, p_input jsonb, p_params jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_in jsonb := coalesce(p_input, '{}');
  v_f jsonb;
  v_key text;
  v_type text;
  v_label text;
  v_val jsonb;
  v_out jsonb := '{}';
  v_ctx jsonb;
  v_lim jsonb;
  v_n numeric;
  v_d date;
  v_d2 date;
  v_s text;
  v_emp uuid;
begin
  if jsonb_typeof(v_in) <> 'object' then
    raise exception 'Form verisi geçersiz' using errcode = '22023';
  end if;
  -- Conditions see the values as sent, so a field can depend on another.
  v_ctx := jsonb_build_object('input', v_in, 'params', coalesce(p_params, '{}'), 'vars', '{}'::jsonb);
  for v_f in select value from jsonb_array_elements(p_form -> 'fields') loop
    v_key := v_f ->> 'key';
    v_type := v_f ->> 'type';
    v_label := v_f ->> 'label';
    if v_f ? 'show_if' and private.flow_eval(v_f -> 'show_if', v_ctx) is distinct from 'true'::jsonb then
      continue;
    end if;
    v_val := v_in -> v_key;
    if v_val is null or v_val in ('null'::jsonb, '""'::jsonb) then
      if coalesce((v_f ->> 'required')::boolean, false) then
        raise exception '%: zorunlu alan', v_label using errcode = '22023';
      end if;
      continue;
    end if;
    case v_type
      when 'text' then
        if jsonb_typeof(v_val) <> 'string' or length(v_val #>> '{}') > coalesce((v_f ->> 'max_length')::int, 2000) then
          raise exception '%: metin geçersiz ya da çok uzun', v_label using errcode = '22023';
        end if;
        v_val := to_jsonb(btrim(v_val #>> '{}'));
      when 'number', 'money' then
        if jsonb_typeof(v_val) <> 'number' or abs((v_val #>> '{}')::numeric) > 1000000000000 then
          raise exception '%: sayı geçersiz', v_label using errcode = '22023';
        end if;
        v_n := (v_val #>> '{}')::numeric;
        if v_type = 'money' and (v_n < 0 or v_n <> round(v_n, 2)) then
          raise exception '%: tutar geçersiz', v_label using errcode = '22023';
        end if;
        if v_f ? 'min' then
          v_lim := private.flow_eval(v_f -> 'min', v_ctx);
          if jsonb_typeof(v_lim) = 'number' and v_n < (v_lim #>> '{}')::numeric then
            raise exception '%: en az % olabilir', v_label, v_lim #>> '{}' using errcode = '22023';
          end if;
        end if;
        if v_f ? 'max' then
          v_lim := private.flow_eval(v_f -> 'max', v_ctx);
          if jsonb_typeof(v_lim) = 'number' and v_n > (v_lim #>> '{}')::numeric then
            raise exception '%: en çok % olabilir', v_label, v_lim #>> '{}' using errcode = '22023';
          end if;
        end if;
      when 'date', 'date_range' then
        if v_type = 'date' then
          v_d := private.try_date(case when jsonb_typeof(v_val) = 'string' then v_val #>> '{}' end);
          v_d2 := v_d;
        else
          v_d := private.try_date(case when jsonb_typeof(v_val -> 'from') = 'string' then v_val ->> 'from' end);
          v_d2 := private.try_date(case when jsonb_typeof(v_val -> 'to') = 'string' then v_val ->> 'to' end);
          if v_d is not null and v_d2 is not null then
            v_val := jsonb_build_object('from', v_d, 'to', v_d2);
          end if;
        end if;
        if v_d is null or v_d2 is null or v_d > v_d2 then
          raise exception '%: tarih geçersiz', v_label using errcode = '22023';
        end if;
        if v_type = 'date' then
          v_val := to_jsonb(v_d);
        end if;
        if v_f ? 'min' then
          v_s := private.flow_eval(v_f -> 'min', v_ctx) #>> '{}';
          if private.try_date(v_s) is not null and v_d < private.try_date(v_s) then
            raise exception '%: % tarihinden önce olamaz', v_label, v_s using errcode = '22023';
          end if;
        end if;
        if v_f ? 'max' then
          v_s := private.flow_eval(v_f -> 'max', v_ctx) #>> '{}';
          if private.try_date(v_s) is not null and v_d2 > private.try_date(v_s) then
            raise exception '%: % tarihinden sonra olamaz', v_label, v_s using errcode = '22023';
          end if;
        end if;
      when 'list' then
        if jsonb_typeof(v_val) <> 'string' or not (v_f -> 'options') @> jsonb_build_array(v_val) then
          raise exception '%: listede olmayan bir seçenek', v_label using errcode = '22023';
        end if;
      when 'file' then
        -- An uploaded object of the caller's own: {tenant}/{employee}/{uuid}.{ext} in request-files.
        v_s := case when jsonb_typeof(v_val) = 'string' then v_val #>> '{}' end;
        v_emp := private.request_file_employee(v_s);
        if v_emp is null or split_part(v_s, '/', 1) <> p_tenant::text
          or not exists (select 1 from public.employees e where e.id = v_emp and e.tenant_id = p_tenant
            and e.user_id = (select auth.uid()))
          or not exists (select 1 from storage.objects o where o.bucket_id = 'request-files' and o.name = v_s) then
          raise exception '%: dosya bulunamadı, yeniden yükleyin', v_label using errcode = '22023';
        end if;
      when 'consent' then
        if v_val <> 'true'::jsonb then
          if coalesce((v_f ->> 'required')::boolean, false) then
            raise exception '%: onaylamanız gerekir', v_label using errcode = '22023';
          end if;
          continue;
        end if;
      when 'person' then
        if jsonb_typeof(v_val) <> 'string' or private.try_uuid(v_val #>> '{}') is null or not exists (
          select 1 from public.employees e
          where e.id = private.try_uuid(v_val #>> '{}') and e.tenant_id = p_tenant and e.status <> 'left') then
          raise exception '%: kişi bulunamadı', v_label using errcode = '22023';
        end if;
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end
$$;

create function private.request_file_employee(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
    then split_part(p_name, '/', 2)::uuid end
$$;
grant execute on function private.request_file_employee(text) to authenticated;

-- Files attached to a run, written by start_request.
create table public.flow_run_files (
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  field_key text not null,
  file_path text not null unique,
  primary key (run_id, field_key)
);
create index flow_run_files_tenant on public.flow_run_files (tenant_id);
alter table public.flow_run_files enable row level security;
revoke all on public.flow_run_files from anon, authenticated;
grant all on public.flow_run_files to service_role;

-- May the caller read this request file? Requester, an approver of the run, or flows.view.
create function private.request_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.flow_run_files f
    join public.flow_runs r on r.id = f.run_id
    where f.file_path = p_name
      and (private.has_permission(f.tenant_id, 'flows.view')
        or private.is_my_employee(r.subject_employee_id)
        or exists (select 1 from public.flow_approvals a
          where a.run_id = r.id and private.is_my_employee(a.approver_employee_id))))
$$;
grant execute on function private.request_file_readable(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-files', 'request-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

create policy "requester uploads request files" on storage.objects for insert to authenticated
  with check (bucket_id = 'request-files' and private.is_my_employee(private.request_file_employee(name)));
create policy "request files are read by those involved" on storage.objects for select to authenticated
  using (bucket_id = 'request-files' and (private.request_file_readable(name)
    or private.is_my_employee(private.request_file_employee(name))));
create function private.request_file_attached(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.flow_run_files f where f.file_path = p_name) $$;
grant execute on function private.request_file_attached(text) to authenticated;

create policy "requester removes unattached request files" on storage.objects for delete to authenticated
  using (bucket_id = 'request-files' and private.is_my_employee(private.request_file_employee(name))
    and not private.request_file_attached(name));

-- start_request records the files of the run.
create or replace function private.start_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp public.employees;
  v_ver public.flow_versions;
  v_form jsonb;
  v_dup int;
  v_ck jsonb;
  v_in jsonb;
  v_run uuid;
begin
  select e.* into v_emp from public.employees e
  join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status in ('active', 'on_leave', 'leaving');
  if v_emp.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select v.* into v_ver from public.flow_versions v
  where v.flow_id = p_flow_id and v.tenant_id = p_tenant_id and v.status = 'published';
  v_form := v_ver.definition -> 'form';
  if v_ver.id is null or v_form is null then
    raise exception 'Bu talep şu an açılamıyor' using errcode = '22023';
  end if;
  if (select count(*) from public.flow_runs r
    where r.tenant_id = p_tenant_id and r.started_by = (select auth.uid()) and r.started_at > now() - interval '1 hour')
    >= coalesce((v_form ->> 'limit_per_hour')::int, 10) then
    raise exception 'Çok sık talep açtınız, biraz sonra tekrar deneyin' using errcode = '53400';
  end if;
  v_dup := coalesce((v_form ->> 'duplicate_minutes')::int, 10);
  if v_dup > 0 and exists (select 1 from public.flow_runs r
    join public.flow_versions fv on fv.id = r.flow_version_id
    where fv.flow_id = p_flow_id and r.subject_employee_id = v_emp.id and r.status not in ('failed', 'cancelled')
      and r.started_at > now() - make_interval(mins => v_dup)) then
    raise exception 'Aynı talebi kısa süre önce gönderdiniz' using errcode = '23505';
  end if;
  v_ck := v_form -> 'reject_cooldown';
  if v_ck is not null and (select count(*) from public.flow_runs r
    join public.flow_versions fv on fv.id = r.flow_version_id
    where fv.flow_id = p_flow_id and r.subject_employee_id = v_emp.id and r.outcome = 'rejected'
      and r.started_at > now() - make_interval(hours => (v_ck ->> 'hours')::int)) >= (v_ck ->> 'count')::int then
    raise exception 'Art arda reddedilen talepler nedeniyle bu talebi şimdilik açamazsınız' using errcode = '53400';
  end if;
  v_in := private.flow_form_validate(p_tenant_id, v_form, p_input, private.flow_params(p_flow_id, v_emp.id));
  v_run := private.flow_start(p_flow_id, v_emp.id, (select auth.uid()), v_in);
  insert into public.flow_run_files (run_id, tenant_id, field_key, file_path)
  select v_run, p_tenant_id, x ->> 'key', v_in ->> (x ->> 'key')
  from jsonb_array_elements(v_form -> 'fields') x
  where x ->> 'type' = 'file' and v_in ? (x ->> 'key');
  return v_run;
end
$$;

-- Test mode cannot upload: file fields are not required there.
create or replace function private.flow_simulate(p_flow_id uuid, p_def jsonb, p_employee uuid, p_input jsonb,
  p_decisions jsonb default '{}')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_policy uuid;
  v_tmp uuid := gen_random_uuid();
  v_run uuid;
  v_r public.flow_runs;
  v_node jsonb;
  v_a public.flow_approvals;
  v_x public.flow_exceptions;
  v_job private.flow_jobs;
  v_dec boolean;
  v_i int;
  v_input jsonb;
  v_result jsonb;
begin
  select f.tenant_id, f.policy_id into v_tenant, v_policy from public.flows f where f.id = p_flow_id;
  if v_tenant is null or not private.has_permission(v_tenant, 'flows.manage')
    or not private.has_permission(v_tenant, 'employees.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.employees e where e.id = p_employee and e.tenant_id = v_tenant) then
    return jsonb_build_object('error', 'Çalışan bulunamadı');
  end if;
  begin
    perform private.flow_validate(p_def);
    insert into public.flows (id, tenant_id, name, policy_id) values (v_tmp, v_tenant, 'test-' || v_tmp, v_policy);
    insert into public.flow_versions (tenant_id, flow_id, definition, status, version, published_at)
    values (v_tenant, v_tmp, p_def, 'published', 1, now());
    v_input := case when p_def ? 'form'
      then private.flow_form_validate(v_tenant, jsonb_set(p_def -> 'form', '{fields}',
        (select jsonb_agg(case when f ->> 'type' = 'file' then f - 'required' else f end)
          from jsonb_array_elements(p_def -> 'form' -> 'fields') f)), p_input, private.flow_params(v_tmp, p_employee))
      else coalesce(p_input, '{}') end;
    v_run := private.flow_start(v_tmp, p_employee, null, v_input);
    for v_i in 1..60 loop
      select * into v_r from public.flow_runs where id = v_run;
      exit when v_r.status <> 'waiting';
      v_node := p_def -> 'nodes' -> v_r.current_node;
      v_dec := coalesce((p_decisions ->> v_r.current_node)::boolean, v_node ->> 'type' <> 'rules');
      if v_node ->> 'type' = 'approval' then
        select * into v_a from public.flow_approvals
        where run_id = v_run and step_seq = v_r.seq and status = 'pending' order by created_at limit 1;
        exit when v_a.id is null;
        perform private.flow_apply_decision(v_a.id, v_dec, null, false);
      elsif v_node ->> 'type' = 'rules' then
        select * into v_x from public.flow_exceptions where run_id = v_run and step_seq = v_r.seq and status = 'pending';
        exit when v_x.id is null;
        update public.flow_exceptions set status = case when v_dec then 'requested' else 'declined' end,
          reason = case when v_dec then 'Deneme' end, decided_at = now() where id = v_x.id;
        update public.flow_runs set status = 'running',
          context = case when v_dec then jsonb_set(context, '{vars}',
            coalesce(context -> 'vars', '{}') || '{"exception_reason": "Deneme"}') else context end
        where id = v_run;
        perform private.flow_advance(v_run, case when v_dec then v_node ->> 'exception' else v_node ->> 'reject' end);
      elsif v_node ->> 'type' = 'wait' then
        select * into v_job from private.flow_jobs where run_id = v_run and step_seq = v_r.seq and done_at is null;
        exit when v_job.id is null;
        update private.flow_jobs set done_at = now() where id = v_job.id;
        update public.flow_runs set status = 'running' where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      else
        exit;
      end if;
    end loop;
    select * into v_r from public.flow_runs where id = v_run;
    v_result := jsonb_build_object(
      'status', v_r.status, 'outcome', v_r.outcome, 'error', v_r.error,
      'vars', coalesce(v_r.context -> 'vars', '{}'), 'params', coalesce(v_r.context -> 'params', '{}'),
      'input', v_r.context -> 'input',
      'steps', coalesce((select jsonb_agg(jsonb_build_object('node', s.node_id, 'type', s.node_type, 'output', s.output)
        order by s.seq) from public.flow_run_steps s where s.run_id = v_run), '[]'),
      'messages', coalesce((select jsonb_agg(jsonb_build_object('channel', o.channel, 'template', o.template)
        order by o.created_at) from private.outbox o where o.run_id = v_run), '[]'),
      'notifications', coalesce((select jsonb_agg(n.kind order by n.created_at)
        from public.notifications n where n.run_id = v_run), '[]'));
    raise exception 'rollback' using errcode = 'P0099';
  exception
    when sqlstate 'P0099' then null;
    when others then
      v_result := jsonb_build_object('error', sqlerrm);
  end;
  return v_result;
end
$$;