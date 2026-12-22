-- Expense lines, limit per type, foreign currency (doc §10, decisions 2026-12-22).
-- * Form field type "expense_lines": up to 20 lines, each with a type, date, amount, currency, note and its own receipt.
--   The client sends an array; the server stores {items, total, first_date, last_date, over} and adds rate, rate_date,
--   total (TL) and over to every line. "limits" of the field maps a type to an expression: a receipt above it is marked
--   "over", it is not refused. 0 means no limit.
-- * exchange_rates: the Central Bank (TCMB) forex selling rates in TL for one unit, one row per bulletin day. The BFF
--   fills it hourly. An empty row is a weekday without a bulletin (holiday). A line uses the last bulletin on or before
--   its date, at most 15 days old.
-- * Template "expense" uses the new field; E-04 .. E-09 are the limits per type (example values). Above a limit or above
--   E-03 the department head approves too. No firm had copied the template when this was written.
-- * money_request_report lists each expense line.

create table public.exchange_rates (
  day date primary key,
  rates jsonb not null check (jsonb_typeof(rates) = 'object')
);
alter table public.exchange_rates enable row level security;
create policy "signed-in people read exchange rates" on public.exchange_rates for select to authenticated using (true);
revoke all on public.exchange_rates from anon, authenticated;
grant select on public.exchange_rates to authenticated;
grant all on public.exchange_rates to service_role;

create function public.exchange_rate(p_currency text, p_day date)
returns table (rate numeric, rate_date date)
language sql stable security invoker set search_path = ''
as $$
  select 1::numeric, p_day where p_currency = 'TRY'
  union all
  (select (x.rates ->> p_currency)::numeric, x.day from public.exchange_rates x
    where p_currency <> 'TRY' and x.day <= p_day and x.day >= p_day - 15 and x.rates ? p_currency
    order by x.day desc limit 1)
$$;
revoke all on function public.exchange_rate(text, date) from public, anon;
grant execute on function public.exchange_rate(text, date) to authenticated, service_role;

-- An uploaded object of the caller's own: {tenant}/{employee}/{uuid}.{ext} in request-files.
create function private.is_own_request_file(p_tenant uuid, p_val jsonb)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_typeof(p_val) = 'string' and split_part(p_val #>> '{}', '/', 1) = p_tenant::text
    and exists (select 1 from public.employees e where e.id = private.request_file_employee(p_val #>> '{}')
      and e.tenant_id = p_tenant and e.user_id = (select auth.uid()))
    and exists (select 1 from storage.objects o where o.bucket_id = 'request-files' and o.name = p_val #>> '{}'), false)
$$;
revoke all on function private.is_own_request_file(uuid, jsonb) from public, anon, authenticated;

create function private.expense_lines(p_tenant uuid, p_field jsonb, p_val jsonb, p_ctx jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_x jsonb;
  v_i int := 0;
  v_at text;
  v_day date;
  v_amount numeric;
  v_rate numeric;
  v_rate_date date;
  v_limit jsonb;
  v_over boolean;
  v_items jsonb := '[]';
  v_files text[] := '{}';
begin
  if jsonb_typeof(p_val) <> 'array' or jsonb_array_length(p_val) not between 1 and 20 then
    raise exception '%: 1 ile 20 arası satır olmalı', p_field ->> 'label' using errcode = '22023';
  end if;
  for v_x in select value from jsonb_array_elements(p_val) loop
    v_i := v_i + 1;
    v_at := (p_field ->> 'label') || ', ' || v_i || '. satır';
    if jsonb_typeof(v_x -> 'category') is distinct from 'string' or not (p_field -> 'options') @> jsonb_build_array(v_x -> 'category') then
      raise exception '%: tür seçin', v_at using errcode = '22023';
    end if;
    v_day := private.try_date(case when jsonb_typeof(v_x -> 'date') = 'string' then v_x ->> 'date' end);
    if v_day is null then
      raise exception '%: tarih geçersiz', v_at using errcode = '22023';
    end if;
    if jsonb_typeof(v_x -> 'amount') is distinct from 'number' then
      raise exception '%: tutar geçersiz', v_at using errcode = '22023';
    end if;
    v_amount := (v_x ->> 'amount')::numeric;
    if v_amount <= 0 or v_amount > 1000000000 or v_amount <> round(v_amount, 2) then
      raise exception '%: tutar geçersiz', v_at using errcode = '22023';
    end if;
    if jsonb_typeof(coalesce(v_x -> 'currency', 'null')) <> 'string'
      or not coalesce(p_field -> 'currencies', '["TRY"]') @> jsonb_build_array(v_x -> 'currency') then
      raise exception '%: para birimi geçersiz', v_at using errcode = '22023';
    end if;
    select e.rate, e.rate_date into v_rate, v_rate_date from public.exchange_rate(v_x ->> 'currency', v_day) e;
    if v_rate is null then
      raise exception '%: % için bu tarihin kuru bulunamadı', v_at, v_x ->> 'currency' using errcode = '22023';
    end if;
    if jsonb_typeof(coalesce(v_x -> 'note', '""')) <> 'string' or length(coalesce(v_x ->> 'note', '')) > 200 then
      raise exception '%: not en fazla 200 karakter olabilir', v_at using errcode = '22023';
    end if;
    if jsonb_typeof(coalesce(v_x -> 'file', 'null')) = 'null' then
      if coalesce((p_field ->> 'receipt_required')::boolean, true) then
        raise exception '%: fiş ya da fatura ekleyin', v_at using errcode = '22023';
      end if;
    elsif not private.is_own_request_file(p_tenant, v_x -> 'file') then
      raise exception '%: dosya bulunamadı, yeniden yükleyin', v_at using errcode = '22023';
    elsif v_x ->> 'file' = any (v_files) then
      raise exception '%: aynı dosya iki satırda kullanılamaz', v_at using errcode = '22023';
    else
      v_files := v_files || (v_x ->> 'file');
    end if;
    v_limit := private.flow_eval(p_field -> 'limits' -> (v_x ->> 'category'), p_ctx);
    v_over := coalesce(jsonb_typeof(v_limit) = 'number' and (v_limit #>> '{}')::numeric > 0
      and round(v_amount * v_rate, 2) > (v_limit #>> '{}')::numeric, false);
    v_items := v_items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('category', v_x -> 'category', 'date', v_day,
      'amount', v_amount, 'currency', v_x -> 'currency', 'rate', v_rate, 'rate_date', v_rate_date,
      'total', round(v_amount * v_rate, 2), 'over', v_over, 'file', v_x -> 'file',
      'note', nullif(btrim(v_x ->> 'note'), ''))));
  end loop;
  return (select jsonb_build_object('items', v_items, 'total', sum((i ->> 'total')::numeric), 'first_date', min(i ->> 'date'),
    'last_date', max(i ->> 'date'), 'over', count(*) filter (where i -> 'over' = 'true')) from jsonb_array_elements(v_items) i);
end
$$;
revoke all on function private.expense_lines(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;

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
    if coalesce(v_f ->> 'type', '') not in ('text', 'number', 'money', 'date', 'date_range', 'list', 'person', 'file', 'consent',
      'expense_lines') then
      raise exception '"%" alanının tipi geçersiz', v_key using errcode = '22023';
    end if;
    if v_f ->> 'type' in ('list', 'expense_lines') then
      if jsonb_typeof(v_f -> 'options') <> 'array' or jsonb_array_length(v_f -> 'options') not between 1 and 50
        or exists (select 1 from jsonb_array_elements(v_f -> 'options') o
          where jsonb_typeof(o) <> 'string' or length(o #>> '{}') not between 1 and 100) then
        raise exception '"%" liste alanında 1–50 seçenek olmalı', v_key using errcode = '22023';
      end if;
    end if;
    if v_f ->> 'type' = 'expense_lines' then
      if v_f ? 'currencies' and (jsonb_typeof(v_f -> 'currencies') <> 'array'
        or jsonb_array_length(v_f -> 'currencies') not between 1 and 20
        or exists (select 1 from jsonb_array_elements(v_f -> 'currencies') c
          where jsonb_typeof(c) <> 'string' or c #>> '{}' !~ '^[A-Z]{3}$')) then
        raise exception '"%" alanında para birimleri geçersiz', v_key using errcode = '22023';
      end if;
      if jsonb_typeof(coalesce(v_f -> 'limits', '{}')) <> 'object'
        or exists (select 1 from jsonb_object_keys(coalesce(v_f -> 'limits', '{}')) k
          where not (v_f -> 'options') @> to_jsonb(array[k])) then
        raise exception '"%" alanında limit, listede olmayan bir tür için girilmiş', v_key using errcode = '22023';
      end if;
      for v_o in select value from jsonb_each(coalesce(v_f -> 'limits', '{}')) loop
        perform private.flow_check_expr(v_o);
      end loop;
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
        if not private.is_own_request_file(p_tenant, v_val) then
          raise exception '%: dosya bulunamadı, yeniden yükleyin', v_label using errcode = '22023';
        end if;
      when 'expense_lines' then
        v_val := private.expense_lines(p_tenant, v_f, v_val, v_ctx);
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
  where x ->> 'type' = 'file' and v_in ? (x ->> 'key')
  union all
  select v_run, p_tenant_id, (x ->> 'key') || '.' || i.n, i.v ->> 'file'
  from jsonb_array_elements(v_form -> 'fields') x
  cross join lateral jsonb_array_elements(case when x ->> 'type' = 'expense_lines'
    then coalesce(v_in #> array[x ->> 'key', 'items'], '[]') else '[]' end) with ordinality i(v, n)
  where i.v ? 'file';
  return v_run;
end
$$;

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
        (select jsonb_agg(case f ->> 'type' when 'file' then f - 'required'
          when 'expense_lines' then f || '{"receipt_required": false}' else f end)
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

create or replace function private.money_request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, detail text, field_label text,
  amount numeric, state text, started_at timestamptz, ended_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name,
    x.detail, m.v ->> 'label', x.amount,
    case when r.status = 'completed' then r.outcome when r.status = 'running' then 'waiting' else r.status end,
    r.started_at, r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  cross join lateral jsonb_array_elements(v.definition -> 'form' -> 'fields') m(v)
  cross join lateral (
    -- Choices made in the form, such as the expense type.
    select (select string_agg(r.context -> 'input' ->> (l.v ->> 'key'), ', ')
        from jsonb_array_elements(v.definition -> 'form' -> 'fields') l(v) where l.v ->> 'type' = 'list') as detail,
      (r.context -> 'input' ->> (m.v ->> 'key'))::numeric as amount
    where m.v ->> 'type' = 'money' and jsonb_typeof(r.context -> 'input' -> (m.v ->> 'key')) = 'number'
    union all
    -- One row per expense line, in TL; a foreign amount is named next to the type.
    select (i ->> 'category') || case when i ->> 'currency' = 'TRY' then ''
        else ' (' || (i ->> 'amount') || ' ' || (i ->> 'currency') || ')' end, (i ->> 'total')::numeric
    from jsonb_array_elements(case when m.v ->> 'type' = 'expense_lines'
      then coalesce(r.context #> array['input', m.v ->> 'key', 'items'], '[]') else '[]' end) i
  ) x
  left join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where r.tenant_id = p_tenant_id
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  order by r.started_at desc
  limit 2000;
end
$$;

-- templates -----------------------------------------------------------------------------------------------------
update public.policy_templates set
  summary = 'Masraf talebinde en fazla tutar, tür başına fiş limiti, bildirim süresi ve üst onay eşiği.',
  body = $body$## 1. Amaç
Bu yönetmelik, çalışanların firma adına yaptıkları harcamaların iade şartlarını belirler.

## 2. Belge
Bir talebe birden çok harcama yazılabilir. Her harcamaya kendi fatura ya da fişi eklenir; belgesiz harcama yazılamaz.

## 3. Süre ve tutar
Harcama tarihinden sonra yalnızca belirli süre içinde talep açılabilir; tek talepte istenebilecek toplam tutarın bir üst sınırı vardır.

## 4. Döviz
Yabancı para ile yapılan harcama, harcama tarihindeki TCMB döviz satış kuruyla TL'ye çevrilir. O gün kur yayınlanmadıysa bir önceki iş gününün kuru kullanılır.

## 5. Onay
Talep yöneticinin onayına bağlıdır. Toplam tutar belirli bir eşiği ya da bir fiş kendi türünün limitini aşarsa departman müdürü de onaylar.$body$
where key = 'expense';
insert into public.policy_template_parameters (template_key, code, label, topic, sentence, help, type, unit, value, sort) values
('expense', 'E-04', 'Yemek fiş limiti', 'Tür limitleri', 'Yemek türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 500 TL.', 'number', 'TL', '500', 4),
('expense', 'E-05', 'Ulaşım fiş limiti', 'Tür limitleri', 'Ulaşım türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 1000 TL.', 'number', 'TL', '1000', 5),
('expense', 'E-06', 'Konaklama fiş limiti', 'Tür limitleri', 'Konaklama türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 3000 TL.', 'number', 'TL', '3000', 6),
('expense', 'E-07', 'Müşteri ağırlama fiş limiti', 'Tür limitleri', 'Müşteri ağırlama türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 2000 TL.', 'number', 'TL', '2000', 7),
('expense', 'E-08', 'Ofis gideri fiş limiti', 'Tür limitleri', 'Ofis gideri türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 1000 TL.', 'number', 'TL', '1000', 8),
('expense', 'E-09', 'Diğer fiş limiti', 'Tür limitleri', 'Diğer türünde tek fiş {value} tutarını aşarsa departman müdürü de onaylar.',
 'Aşan talep reddedilmez, işaretlenir. 0 yazarsanız bu türde limit olmaz. Örnek değer 500 TL.', 'number', 'TL', '500', 9);
update public.flow_templates set
  summary = 'Satır satır masraf: her satırda tür, tarih, tutar, para birimi ve fiş. Döviz TCMB kuruyla TL''ye çevrilir; süre ve tutar sınırı kontrol edilir, yöneticinin (büyük tutarda ya da limit aşımında müdürün de) onayından sonra biter.',
  definition = $tpl${"start": "hesap", "form": {"duplicate_minutes": 1, "fields": [{"key": "masraflar", "label": "Masraflar", "type": "expense_lines", "required": true, "options": ["Yemek", "Ulaşım", "Konaklama", "Müşteri ağırlama", "Ofis gideri", "Diğer"], "currencies": ["TRY", "USD", "EUR", "GBP"], "limits": {"Yemek": {"param": "E-04"}, "Ulaşım": {"param": "E-05"}, "Konaklama": {"param": "E-06"}, "Müşteri ağırlama": {"param": "E-07"}, "Ofis gideri": {"param": "E-08"}, "Diğer": {"param": "E-09"}}}, {"key": "aciklama", "label": "Açıklama", "type": "text", "required": false}]}, "nodes": {"hesap": {"type": "compute", "assign": {"en_eski": {"op": "days_between", "args": [{"var": "input.masraflar.first_date"}, {"op": "today"}]}, "en_yeni": {"op": "days_between", "args": [{"var": "input.masraflar.last_date"}, {"op": "today"}]}}, "next": "kural"}, "kural": {"type": "rules", "pass": "dal", "reject": "ret", "checks": [{"id": "EK", "label": "Harcama tarihi bugünden sonra değil", "ok": {"op": "gte", "args": [{"var": "vars.en_yeni"}, 0]}}, {"id": "E-02", "label": "Bildirim süresi aşılmamış", "ok": {"op": "lte", "args": [{"var": "vars.en_eski"}, {"param": "E-02"}]}}, {"id": "E-01", "label": "Tek talepte en çok tutar aşılmamış", "ok": {"op": "lte", "args": [{"var": "input.masraflar.total"}, {"param": "E-01"}]}}]}, "dal": {"type": "condition", "branches": [{"when": {"op": "or", "args": [{"op": "gt", "args": [{"var": "input.masraflar.total"}, {"param": "E-03"}]}, {"op": "gt", "args": [{"var": "input.masraflar.over"}, 0]}]}, "next": "onay_yonetici_buyuk"}], "else": "onay_yonetici"}, "onay_yonetici": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "onay_yonetici_buyuk": {"type": "approval", "approvers": [{"kind": "manager"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "onay_mudur", "rejected": "ret"}, "onay_mudur": {"type": "approval", "approvers": [{"kind": "department_head"}], "quorum": "any", "sla": {"hours": 48, "mode": "business"}, "on_timeout": "escalate", "approved": "tamam", "rejected": "ret"}, "tamam": {"type": "end", "outcome": "approved"}, "ret": {"type": "end", "outcome": "rejected"}}}$tpl$::jsonb
where key = 'expense';
