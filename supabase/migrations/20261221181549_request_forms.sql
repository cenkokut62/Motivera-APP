-- Request forms and starting a request (Faz 2, PR F2.5a; doc §8.5, §9).
-- Decisions 2026-12-21:
-- * The form is part of the flow version: definition.form = {fields, duplicate_minutes, limit_per_hour,
--   reject_cooldown}. It is versioned and pinned with the flow; a flow with a form can be requested.
-- * Fields: text, number, money, date, date_range, list (options), person. Each has key, label,
--   required, show_if (expression), min / max (expressions; {"param": "P-09"} binds a policy value),
--   prefill (a personnel card field, only those flows may read). File/photo and signature: F2.5b.
-- * start_request validates server-side, keeps only the known visible fields, then starts the flow
--   for the signed-in person's own card. Abuse protections (doc §8.5): the same flow for the same
--   person is refused for duplicate_minutes (default 10, 0 = off); at most limit_per_hour requests per
--   person and hour (default 10); reject_cooldown {count, hours} (off unless set) blocks after
--   repeated rejections.
-- * Requests on behalf of someone else and cancelling a request are not in this PR.

create function private.try_date(p_text text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_text !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return p_text::date;
exception when others then
  return null;
end
$$;

-- Publish-time check of definition.form.
create function private.flow_form_check(p_form jsonb)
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
    if coalesce(v_f ->> 'type', '') not in ('text', 'number', 'money', 'date', 'date_range', 'list', 'person') then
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

create or replace function private.flow_validate(p_def jsonb)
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
        if coalesce(v_node ->> 'channel', '') not in ('email', 'sms', 'push', 'webhook')
          or coalesce(v_node ->> 'template', '') = '' or not (v_node ? 'to') then
          raise exception '"%" bildirim düğümünde kanal, şablon veya alıcı eksik', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(v_node -> 'to');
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
          if coalesce(v_x ->> 'kind', '') not in ('manager', 'department_head', 'role', 'position', 'person') then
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
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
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

-- Policy values for a flow and an employee, as flow_start pins them (kept in step with flow_start).
create function private.flow_params(p_flow_id uuid, p_employee uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_version uuid;
  v_params jsonb;
begin
  if (select policy_id from public.flows where id = p_flow_id) is null then
    return '{}';
  end if;
  select pv.id into v_version from public.policy_versions pv
  join public.flows f on f.policy_id = pv.policy_id
  where f.id = p_flow_id and pv.status = 'published';
  if v_version is null then
    raise exception 'Akışın bağlı olduğu yönetmeliğin yayında sürümü yok' using errcode = '22023';
  end if;
  select jsonb_object_agg(p.code, coalesce(o.value, p.value)) into v_params
  from public.policy_parameters p
  left join public.policy_parameter_overrides o on o.parameter_id = p.id
    and o.organization_id = (select e.organization_id from public.employees e where e.id = p_employee)
  where p.policy_version_id = v_version;
  return coalesce(v_params, '{}');
end
$$;

-- Validates a submission against definition.form and returns only the known, visible fields.
create function private.flow_form_validate(p_tenant uuid, p_form jsonb, p_input jsonb, p_params jsonb)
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

create function private.try_uuid(p_text text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p_text::uuid;
exception when others then
  return null;
end
$$;

-- Requestable flows with the form and the caller's prefilled defaults.
create function private.request_flows(p_tenant_id uuid)
returns table (flow_id uuid, name text, form jsonb, defaults jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select to_jsonb(e) || coalesce(to_jsonb(p) - 'custom', '{}')
      || jsonb_build_object('department_id', pos.department_id, 'team_id', pos.team_id) as card
    from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    left join public.employee_personal p on p.employee_id = e.id
    left join public.positions pos on pos.id = e.position_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status in ('active', 'on_leave', 'leaving')
  )
  select f.id, f.name, v.definition -> 'form',
    coalesce((select jsonb_object_agg(x ->> 'key', me.card -> (x ->> 'prefill'))
      from jsonb_array_elements(v.definition -> 'form' -> 'fields') x
      where x ? 'prefill' and jsonb_typeof(me.card -> (x ->> 'prefill')) not in ('null')), '{}')
  from me
  join public.flows f on f.tenant_id = p_tenant_id
  join public.flow_versions v on v.flow_id = f.id and v.status = 'published' and v.definition ? 'form'
  order by f.name
$$;

create function private.start_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb)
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
  return private.flow_start(p_flow_id, v_emp.id, (select auth.uid()),
    private.flow_form_validate(p_tenant_id, v_form, p_input, private.flow_params(p_flow_id, v_emp.id)));
end
$$;

create function private.my_requests(p_tenant_id uuid)
returns table (id uuid, flow_name text, status text, outcome text, started_at timestamptz, ended_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, f.name, r.status, r.outcome, r.started_at, r.ended_at
  from public.flow_runs r
  join public.employees me on me.id = r.subject_employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  where r.tenant_id = p_tenant_id
  order by r.started_at desc
  limit 100
$$;

create function public.request_flows(p_tenant_id uuid)
returns table (flow_id uuid, name text, form jsonb, defaults jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.request_flows(p_tenant_id) $$;

create function public.start_request(p_tenant_id uuid, p_flow_id uuid, p_input jsonb)
returns uuid
language sql security invoker set search_path = ''
as $$ select private.start_request(p_tenant_id, p_flow_id, p_input) $$;

create function public.my_requests(p_tenant_id uuid)
returns table (id uuid, flow_name text, status text, outcome text, started_at timestamptz, ended_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_requests(p_tenant_id) $$;

revoke all on function private.try_date(text), private.try_uuid(text), private.flow_form_check(jsonb),
  private.flow_params(uuid, uuid), private.flow_form_validate(uuid, jsonb, jsonb, jsonb),
  private.request_flows(uuid), private.start_request(uuid, uuid, jsonb), private.my_requests(uuid),
  public.request_flows(uuid), public.start_request(uuid, uuid, jsonb), public.my_requests(uuid)
  from public, anon, authenticated;
grant execute on function private.request_flows(uuid), private.start_request(uuid, uuid, jsonb),
  private.my_requests(uuid), public.request_flows(uuid), public.start_request(uuid, uuid, jsonb),
  public.my_requests(uuid) to authenticated;
