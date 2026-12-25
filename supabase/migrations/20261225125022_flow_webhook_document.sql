-- Flow steps, part 2 (doc §8.1, decisions 2026-12-25): a webhook to an address the firm owner added, and a PDF
-- document written by the firm, added to the person's card.
-- * A webhook never stops the flow (doc §2.4: a failed send does not undo state). The document step waits.
-- * What may leave is a fixed list, checked here: ordinary card fields, form answers and asked answers. Never pay,
--   bank, identity or special data, and never a value a step computed or read.
-- * Values are copied into the queue row when the step runs and removed once it is delivered or given up.

alter table private.outbox drop constraint outbox_channel_check;
alter table private.outbox add constraint outbox_channel_check
  check (channel in ('email', 'sms', 'push', 'webhook', 'document'));

-------------------------------------------------------------------------------
-- Addresses. The signing secret is encrypted with the tenant's data key and shown once, when the address is added.
-------------------------------------------------------------------------------
create table private.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  url text not null check (length(url) <= 500
    and url ~* '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(:443)?(/[^[:space:]#]*)?$'),
  secret bytea not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  last_ok_at timestamptz,
  last_error text,
  last_error_at timestamptz,
  unique (tenant_id, name)
);
alter table private.webhook_endpoints enable row level security;
revoke all on private.webhook_endpoints from public, anon, authenticated;
create trigger audit_webhook_endpoints after insert or delete on private.webhook_endpoints
  for each row execute function private.write_audit_log_redacted();

-- Only the firm owner, signed in as themself (a support visit is not the owner).
create function private.webhook_owner(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.has_permission(p_tenant_id, 'flows.manage') and private.support_session_id(p_tenant_id) is null
    and exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid()))
$$;

create function private.webhook_list(p_tenant_id uuid)
returns table (id uuid, name text, host text, url text, last_ok_at timestamptz, last_error text,
  last_error_at timestamptz, can_manage boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_owner boolean := private.webhook_owner(p_tenant_id);
begin
  if not private.has_permission(p_tenant_id, 'flows.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Others pick an address by name; the full address may carry a token of the receiving system.
  return query select w.id, w.name, substring(w.url from '^https://([^/:]+)'),
    case when v_owner then w.url end, w.last_ok_at, w.last_error, w.last_error_at, v_owner
  from private.webhook_endpoints w where w.tenant_id = p_tenant_id order by w.name;
end
$$;

create function private.webhook_add(p_tenant_id uuid, p_name text, p_url text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_secret text := 'whsec_' || encode(extensions.gen_random_bytes(32), 'base64');
  v_id uuid;
begin
  if not private.webhook_owner(p_tenant_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform 1 from public.tenants where id = p_tenant_id for update;
  if (select count(*) from private.webhook_endpoints where tenant_id = p_tenant_id) >= 10 then
    raise exception 'En çok 10 adres eklenebilir' using errcode = '22023';
  end if;
  begin
    insert into private.webhook_endpoints (tenant_id, name, url, secret)
    values (p_tenant_id, btrim(p_name), btrim(p_url), private.seal(p_tenant_id, v_secret))
    returning id into v_id;
  exception
    when check_violation then
      raise exception 'Adres "https://alanadi.com/..." biçiminde olmalı; ad 1–60 karakter' using errcode = '22023';
    when unique_violation then
      raise exception 'Bu adla bir adres zaten var' using errcode = '22023';
  end;
  return jsonb_build_object('id', v_id, 'secret', v_secret);
end
$$;

create function private.webhook_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from private.webhook_endpoints where id = p_id for update;
  if v_tenant is null or not private.webhook_owner(v_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.flow_versions v, jsonb_each(v.definition -> 'nodes') n
    where v.tenant_id = v_tenant and v.status = 'published' and n.value ->> 'endpoint_id' = p_id::text) then
    raise exception 'Bu adres yayındaki bir akışta kullanılıyor. Önce akıştan kaldırın.' using errcode = '22023';
  end if;
  delete from private.webhook_endpoints where id = p_id;
end
$$;

create function public.webhook_endpoints(p_tenant_id uuid)
returns table (id uuid, name text, host text, url text, last_ok_at timestamptz, last_error text,
  last_error_at timestamptz, can_manage boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.webhook_list(p_tenant_id) $$;
create function public.add_webhook_endpoint(p_tenant_id uuid, p_name text, p_url text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.webhook_add(p_tenant_id, p_name, p_url) $$;
create function public.delete_webhook_endpoint(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.webhook_delete(p_id) $$;

revoke all on function private.webhook_owner(uuid), private.webhook_list(uuid),
  private.webhook_add(uuid, text, text), private.webhook_delete(uuid), public.webhook_endpoints(uuid),
  public.add_webhook_endpoint(uuid, text, text), public.delete_webhook_endpoint(uuid) from public, anon, authenticated;
grant execute on function private.webhook_list(uuid), private.webhook_add(uuid, text, text),
  private.webhook_delete(uuid), public.webhook_endpoints(uuid), public.add_webhook_endpoint(uuid, text, text),
  public.delete_webhook_endpoint(uuid) to authenticated;

-------------------------------------------------------------------------------
-- What may leave a flow. One vocabulary for both steps: card fields by name, "form.<key>", "yanit.<key>".
-------------------------------------------------------------------------------
create function private.flow_key_allowed(p_def jsonb, p_key text)
returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when p_key in ('ad_soyad', 'sicil_no', 'unvan', 'pozisyon', 'departman', 'yonetici', 'is_eposta', 'ise_giris',
      'calisma_sekli', 'sozlesme_bitis', 'deneme_bitis', 'bugun') then true
    when p_key ~ '^form\.' then exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(p_def -> 'form' -> 'fields') = 'array'
        then p_def -> 'form' -> 'fields' else '[]' end) f
      where f ->> 'key' = substr(p_key, 6) and f ->> 'type' not in ('file', 'expense_lines', 'person'))
    -- An answer someone typed, and no other step writes to the same name (that step's value would leave instead).
    when p_key ~ '^yanit\.' then exists (
        select 1 from jsonb_each(p_def -> 'nodes') n, jsonb_array_elements(n.value -> 'fields') f
        where n.value ->> 'type' = 'ask' and f ->> 'key' = substr(p_key, 7))
      and not exists (
        select 1 from jsonb_each(p_def -> 'nodes') n
        where (n.value ->> 'type' = 'compute' and n.value -> 'assign' ? substr(p_key, 7))
          or (n.value ->> 'type' = 'read' and n.value -> 'fields' ? substr(p_key, 7)))
    else false
  end
$$;

-- The values of the chosen keys for one run, as they are now.
create function private.flow_fields(p_run public.flow_runs, p_keys text[])
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(k, case
      when k like 'form.%' then p_run.context -> 'input' -> substr(k, 6)
      when k like 'yanit.%' then p_run.context -> 'vars' -> substr(k, 7)
      else card.v -> k end), '{}')
  from unnest(p_keys) k
  left join lateral (
    select jsonb_build_object('ad_soyad', btrim(e.first_name || ' ' || e.last_name), 'sicil_no', e.employee_no,
      'unvan', e.title, 'pozisyon', p.name, 'departman', d.name,
      'yonetici', nullif(btrim(concat_ws(' ', m.first_name, m.last_name)), ''), 'is_eposta', e.work_email,
      'ise_giris', e.hire_date, 'calisma_sekli', e.work_mode, 'sozlesme_bitis', e.contract_end_date,
      'deneme_bitis', e.probation_end_date, 'bugun', (now() at time zone 'Europe/Istanbul')::date) as v
    from (select 1) one
    left join public.employees e on e.id = p_run.subject_employee_id
    left join public.positions p on p.id = e.position_id
    left join public.departments d on d.id = p.department_id
    left join public.employees m on m.id = e.manager_employee_id
  ) card on true
$$;

create function private.flow_text_keys(p_text text)
returns text[]
language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(distinct m[1]), '{}') from regexp_matches(coalesce(p_text, ''), '\{([a-z0-9_.]+)\}', 'g') m
$$;
revoke all on function private.flow_key_allowed(jsonb, text), private.flow_fields(public.flow_runs, text[]),
  private.flow_text_keys(text) from public, anon, authenticated;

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
          if coalesce(v_x ->> 'kind', '') not in ('subject', 'manager', 'department_head', 'role', 'position', 'person')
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
  perform private.flow_validate_nodes(v_plain);
  perform private.flow_trigger_check(p_def);
end
$$;

create function private.flow_queue_webhook(p_run public.flow_runs, p_node jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
  select p_run.tenant_id, p_run.id, p_run.id || ':' || p_run.seq, 'webhook', 'flow_webhook',
    jsonb_build_object('endpoint_id', p_node ->> 'endpoint_id'),
    jsonb_build_object('event', jsonb_build_object('flow', f.name, 'run_id', p_run.id, 'occurred_at', now(),
      'fields', private.flow_fields(p_run, array(select jsonb_array_elements_text(p_node -> 'fields')))))
  from public.flow_versions v join public.flows f on f.id = v.flow_id
  where v.id = p_run.flow_version_id
  on conflict (idempotency_key) do nothing;
end
$$;

create function private.flow_queue_document(p_run public.flow_runs, p_node_id text, p_node jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  if p_run.subject_employee_id is null then
    raise exception 'Akışın çalışanı yok, belge eklenemez' using errcode = '22023';
  end if;
  insert into private.outbox (id, tenant_id, run_id, idempotency_key, channel, template, recipient, data)
  values (v_id, p_run.tenant_id, p_run.id, p_run.id || ':' || p_run.seq, 'document', 'flow_document',
    jsonb_build_object('employee_id', p_run.subject_employee_id),
    jsonb_build_object('node_id', p_node_id, 'seq', p_run.seq, 'title', btrim(p_node ->> 'title'),
      'text', p_node ->> 'text',
      'path', p_run.tenant_id || '/' || p_run.subject_employee_id || '/' || v_id || '.pdf',
      'values', private.flow_fields(p_run,
        private.flow_text_keys((p_node ->> 'title') || ' ' || (p_node ->> 'text')))))
  on conflict (idempotency_key) do nothing;
end
$$;
revoke all on function private.flow_queue_webhook(public.flow_runs, jsonb),
  private.flow_queue_document(public.flow_runs, text, jsonb) from public, anon, authenticated;

create or replace function private.flow_advance(p_run_id uuid, p_node text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_def jsonb;
  v_node jsonb;
  v_cur text := p_node;
  v_next text;
  v_out jsonb;
  v_x record;
  v_n int := 0;
  v_due timestamptz;
  v_viol jsonb;
  v_paused boolean;
begin
  select * into v_run from public.flow_runs where id = p_run_id for update;
  select v.definition into v_def from public.flow_versions v where v.id = v_run.flow_version_id;

  loop
    v_n := v_n + 1;
    -- Doc §8.4 "döngü sınırı": a loop without a wait cannot run forever.
    if v_n > 100 then
      raise exception 'Akış bekleme olmadan 100 adımı aştı' using errcode = '54000';
    end if;
    v_node := v_def -> 'nodes' -> v_cur;
    if v_node is null then
      raise exception 'Akışta "%" düğümü yok', v_cur using errcode = '22023';
    end if;
    v_run.seq := v_run.seq + 1;
    v_next := null;
    v_out := null;
    v_paused := false;

    case v_node ->> 'type'
      when 'compute' then
        v_out := '{}';
        for v_x in select key, value from jsonb_each(v_node -> 'assign') loop
          v_out := v_out || jsonb_build_object(v_x.key, private.flow_eval(v_x.value, v_run.context));
          v_run.context := jsonb_set(v_run.context, '{vars}',
            coalesce(v_run.context -> 'vars', '{}') || jsonb_build_object(v_x.key, v_out -> v_x.key));
        end loop;
        v_next := v_node ->> 'next';
      when 'condition' then
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          if private.flow_eval(v_x.value -> 'when', v_run.context) = 'true'::jsonb then
            v_next := v_x.value ->> 'next';
            exit;
          end if;
        end loop;
        v_next := coalesce(v_next, v_node ->> 'else');
        if v_next is null then
          raise exception '"%" koşul düğümünde uyan dal yok', v_cur using errcode = '22023';
        end if;
        v_out := jsonb_build_object('next', v_next);
      when 'notify' then
        if v_node ->> 'channel' = 'app' then
          v_out := jsonb_build_object('channel', 'app', 'count', private.flow_send_message(v_run, v_node));
        else
          insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
          values (v_run.tenant_id, v_run.id, v_run.id || ':' || v_run.seq, v_node ->> 'channel',
            v_node ->> 'template', private.flow_eval(v_node -> 'to', v_run.context),
            coalesce((select jsonb_object_agg(d.key, private.flow_eval(d.value, v_run.context))
              from jsonb_each(coalesce(v_node -> 'data', '{}')) d), '{}'))
          on conflict (idempotency_key) do nothing;
          v_out := jsonb_build_object('channel', v_node ->> 'channel', 'template', v_node ->> 'template');
        end if;
        v_next := v_node ->> 'next';
      when 'wait' then
        v_due := case when v_node ? 'seconds'
          then now() + make_interval(secs => private.flow_num(private.flow_eval(v_node -> 'seconds', v_run.context)))
          else (private.flow_eval(v_node -> 'until', v_run.context) #>> '{}')::timestamptz end;
        if v_due is null then
          raise exception '"%" bekleme düğümünün zamanı boş', v_cur using errcode = '22023';
        end if;
        insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
        values (v_run.tenant_id, v_run.id, v_cur, v_run.seq, v_due)
        on conflict (run_id, step_seq) do nothing;
        v_out := jsonb_build_object('due_at', v_due);
      when 'read' then
        v_out := private.flow_read(v_run, v_node);
        if v_node ->> 'source' = 'salary' then
          v_run.context := jsonb_set(v_run.context, '{secret}', coalesce(v_run.context -> 'secret', '{}') || v_out);
          v_out := jsonb_build_object('source', 'salary', 'fields', (select jsonb_agg(k) from jsonb_object_keys(v_out) k));
        else
          v_run.context := jsonb_set(v_run.context, '{vars}', coalesce(v_run.context -> 'vars', '{}') || v_out);
        end if;
        v_next := v_node ->> 'next';
      when 'approval' then
        v_out := private.flow_open_approval(v_run, v_cur, v_node);
      when 'task', 'ask' then
        v_out := private.flow_open_task(v_run, v_cur, v_node);
      when 'subflow' then
        v_out := private.flow_call(v_run, v_cur, v_node);
      when 'webhook' then
        perform private.flow_queue_webhook(v_run, v_node);
        v_out := jsonb_build_object('fields', v_node -> 'fields');
        v_next := v_node ->> 'next';
      when 'document' then
        perform private.flow_queue_document(v_run, v_cur, v_node);
        v_out := '{}';
      when 'update' then
        insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
        values (v_run.tenant_id, v_run.id, v_cur, v_run.seq, now())
        on conflict (run_id, step_seq) do nothing;
        v_out := '{}';
      when 'rules' then
        v_viol := private.flow_violations(v_run.context, v_node);
        v_out := jsonb_build_object('violations', v_viol);
        if jsonb_array_length(v_viol) = 0 then
          v_next := v_node ->> 'pass';
        else
          v_run.context := jsonb_set(v_run.context, '{vars}',
            coalesce(v_run.context -> 'vars', '{}') || jsonb_build_object('violations', v_viol));
          if v_node ? 'exception' and private.flow_exception_allowed(v_node, v_viol) then
            perform private.flow_open_exception(v_run, v_cur, v_node, v_viol);
            v_paused := true;
          else
            perform private.notify_employee(v_run.tenant_id, v_run.subject_employee_id, 'rules_rejected', v_run.id,
              jsonb_build_object('violations', v_viol));
            v_next := v_node ->> 'reject';
          end if;
        end if;
      when 'end' then
        v_out := jsonb_build_object('outcome', v_node ->> 'outcome');
        -- Effect of an approved leave request: the days leave the balance (one entry per run).
        if v_node ->> 'outcome' = 'approved' and v_node #> '{effect,leave_use,days}' is not null
          and v_run.subject_employee_id is not null then
          insert into public.leave_entries (tenant_id, employee_id, kind, days, run_id)
          select v_run.tenant_id, v_run.subject_employee_id, 'used', -d.n, v_run.id
          from (select private.flow_num(private.flow_eval(v_node #> '{effect,leave_use,days}', v_run.context)) as n) d
          where d.n > 0
          on conflict do nothing;
        end if;
        perform private.flow_tell_outcome(v_run, v_node ->> 'outcome');
      else
        raise exception '"%" düğümünün tipi bilinmiyor', v_cur using errcode = '22023';
    end case;

    insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
    values (v_run.id, v_run.tenant_id, v_run.seq, v_cur, v_node ->> 'type', v_out);

    if v_node ->> 'type' in ('wait', 'approval', 'task', 'ask', 'subflow', 'update', 'document', 'end') or v_paused then
      v_run.context := v_run.context - 'secret';
    end if;
    if v_node ->> 'type' in ('wait', 'approval', 'task', 'ask', 'subflow', 'update', 'document') or v_paused then
      update public.flow_runs set status = 'waiting', current_node = v_cur, context = v_run.context,
        seq = v_run.seq
      where id = v_run.id;
      return;
    elsif v_node ->> 'type' = 'end' then
      update public.flow_runs set status = 'completed', outcome = v_node ->> 'outcome', current_node = v_cur,
        context = v_run.context, seq = v_run.seq, ended_at = now()
      where id = v_run.id;
      return;
    end if;
    v_cur := v_next;
  end loop;
end
$$;

create or replace function public.publish_flow_version(p_version_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.flow_versions;
  v_number int;
begin
  select * into v_draft from public.flow_versions where id = p_version_id and status = 'draft' for update;
  if v_draft.id is null or not private.has_permission(v_draft.tenant_id, 'flows.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.flow_validate(v_draft.definition);
  -- A flow must not become a way around card permissions.
  if jsonb_path_exists(v_draft.definition, '$.nodes.* ? (@.type == "update")')
    and not private.has_permission(v_draft.tenant_id, 'employees.edit') then
    raise exception 'Kart değiştiren akışı yayınlamak için personel kartı düzenleme yetkisi gerekir' using errcode = '22023';
  end if;
  -- Sending or printing card fields needs the publisher's own right to read them; a document is added to the card.
  if jsonb_path_exists(v_draft.definition, '$.nodes.* ? (@.type == "webhook" || @.type == "document")')
    and not private.has_permission(v_draft.tenant_id, 'employees.view') then
    raise exception 'Bu akışı yayınlamak için personel kartlarını görme yetkisi gerekir' using errcode = '22023';
  end if;
  if jsonb_path_exists(v_draft.definition, '$.nodes.* ? (@.type == "document")')
    and not private.has_permission(v_draft.tenant_id, 'employees.documents.edit') then
    raise exception 'Belge ekleyen akışı yayınlamak için personel belgesi ekleme yetkisi gerekir' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_each(v_draft.definition -> 'nodes') n
    where n.value ->> 'type' = 'webhook' and not exists (select 1 from private.webhook_endpoints w
      where w.tenant_id = v_draft.tenant_id and w.id::text = n.value ->> 'endpoint_id')) then
    raise exception 'Akıştaki webhook adresi silinmiş; yeniden seçin' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_draft.flow_id::text));
  update public.flow_versions set status = 'archived'
  where flow_id = v_draft.flow_id and status = 'published';
  select coalesce(max(version), 0) + 1 into v_number from public.flow_versions where flow_id = v_draft.flow_id;
  update public.flow_versions
  set status = 'published', version = v_number, published_at = now(), published_by = (select auth.uid())
  where id = v_draft.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (v_draft.tenant_id, (select auth.uid()), 'update', 'flow_versions', v_draft.id::text,
    jsonb_build_object('status', 'published', 'version', v_number));
  return v_number;
end
$$;

create or replace function private.flow_run_ended()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.flow_tasks set status = 'cancelled', remind_at = null, due_at = null
  where run_id = new.id and status = 'pending';
  if new.status in ('failed', 'cancelled') then
    update public.flow_runs set status = 'cancelled', ended_at = now()
    where parent_run_id = new.id and status in ('running', 'waiting');
  end if;
  -- A stopped run gets no document any more.
  if new.status <> 'completed' then
    -- Deleted, not failed: a stopped run is not a send that went wrong.
    delete from private.outbox where run_id = new.id and channel = 'document' and status = 'pending';
  end if;
  if new.parent_run_id is not null and new.status = 'cancelled' then
    update public.flow_approvals set status = 'cancelled', due_at = null where run_id = new.id and status = 'pending';
    update public.flow_exceptions set status = 'cancelled', decided_at = now() where run_id = new.id and status = 'pending';
    update private.flow_jobs set done_at = now() where run_id = new.id and done_at is null;
    delete from private.outbox where run_id = new.id and status = 'pending';
  end if;
  if new.parent_run_id is not null then
    insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
    select p.tenant_id, p.id, new.parent_node, new.parent_seq, now()
    from public.flow_runs p where p.id = new.parent_run_id and p.status in ('running', 'waiting')
    on conflict (run_id, step_seq) do nothing;
  end if;
  return null;
end
$$;

create or replace function private.withdraw_problem(p_run public.flow_runs)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_run.status = 'cancelled' then 'Bu talep zaten geri çekildi'
    when p_run.status not in ('running', 'waiting') then 'Bu talep sonuçlandığı için geri çekilemez'
    when exists (select 1 from public.flow_approvals a where a.run_id = p_run.id and a.status in ('approved', 'rejected'))
      then 'İlk onay kararı verildiği için bu talep geri çekilemez'
    when exists (select 1 from public.flow_tasks k where k.run_id = p_run.id and k.status = 'done')
      or exists (select 1 from public.flow_run_steps s where s.run_id = p_run.id
        and s.node_type in ('card_updated', 'webhook'))
      or exists (select 1 from private.outbox o where o.run_id = p_run.id and o.channel = 'document'
        and o.status = 'sent')
      or exists (select 1 from public.flow_runs c join public.flow_approvals a on a.run_id = c.id
        where c.parent_run_id = p_run.id and a.status in ('approved', 'rejected'))
      then 'İşlem yapıldığı için bu talep geri çekilemez'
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
      elsif v_node ->> 'type' in ('task', 'ask') then
        -- Answered with a sample of each type, so later conditions have something to look at.
        update public.flow_tasks set status = 'done', done_at = now() where run_id = v_run and status = 'pending';
        update public.flow_runs set status = 'running', context = jsonb_set(context, '{vars}',
          coalesce(context -> 'vars', '{}') || coalesce((select jsonb_object_agg(f ->> 'key', case f ->> 'type'
              when 'number' then to_jsonb(0) when 'bool' then to_jsonb(v_dec)
              when 'date' then to_jsonb(current_date::text) else to_jsonb('Deneme'::text) end)
            from jsonb_array_elements(v_node -> 'fields') f), '{}'))
        where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' = 'document' then
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' = 'update' then
        perform private.flow_update_card(v_r, v_node);
        update private.flow_jobs set done_at = now() where run_id = v_run and step_seq = v_r.seq;
        update public.flow_runs set status = 'running' where id = v_run;
        perform private.flow_advance(v_run, v_node ->> 'next');
      elsif v_node ->> 'type' = 'subflow' then
        -- The child is not followed further in a trial run.
        update public.flow_runs set status = 'running', context = jsonb_set(context, '{vars}',
          coalesce(context -> 'vars', '{}') || jsonb_build_object('sub_outcome', case when v_dec then 'approved' else 'rejected' end))
        where id = v_run;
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
  delete from private.tenant_keys where tenant_id = new.id;
  return null;
end
$$;

-------------------------------------------------------------------------------
-- The BFF's lane for these two, apart from the mails so a slow address holds nothing else up.
-------------------------------------------------------------------------------
create function public.claim_hooks(p_limit int default 20)
returns table (id uuid, channel text, data jsonb, url text, secret text)
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and t.status in ('trial', 'active')
    where o.status = 'pending' and o.channel in ('webhook', 'document') and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 50)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.channel, l.data, w.url, private.unseal(w.tenant_id, w.secret)
  from leased l
  left join private.webhook_endpoints w on l.channel = 'webhook' and w.tenant_id = l.tenant_id
    and w.id = private.try_uuid(l.recipient ->> 'endpoint_id');
end
$$;

-- False when the row is no longer wanted (the run stopped): the sender removes the file it uploaded.
create function public.finish_hook(p_id uuid, p_error text default null, p_final boolean default false,
  p_size int default null)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_row private.outbox;
  v_run public.flow_runs;
  v_dead boolean;
begin
  -- The run first, then the queue row: the same order as cancelling.
  select r.* into v_run from public.flow_runs r
  where r.id = (select o.run_id from private.outbox o where o.id = p_id) for update;
  select * into v_row from private.outbox
  where id = p_id and channel in ('webhook', 'document') and status = 'pending' for update;
  if v_row.id is null then
    return false;
  end if;
  v_dead := p_error is not null and (p_final or v_row.attempts >= 5);

  if p_error is null and v_row.channel = 'document' then
    if v_run.status is distinct from 'waiting' or v_run.seq <> (v_row.data ->> 'seq')::int then
      delete from private.outbox where id = p_id;
      return false;
    end if;
    insert into public.employee_documents (tenant_id, employee_id, kind, title, file_path, mime_type, size_bytes,
      created_by)
    values (v_row.tenant_id, v_run.subject_employee_id, 'Belge', v_row.data ->> 'title', v_row.data ->> 'path',
      'application/pdf', p_size, null)
    on conflict (file_path) do nothing;
    insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
    values (v_row.tenant_id, v_run.id, v_row.data ->> 'node_id', v_run.seq, now())
    on conflict (run_id, step_seq) do nothing;
  end if;

  update private.outbox set
    status = case when p_error is null then 'sent' when v_dead then 'failed' else 'pending' end,
    sent_at = case when p_error is null then now() end,
    last_error = left(p_error, 100),
    data = case when p_error is null or v_dead then '{}' else data end,
    next_attempt_at = case when p_error is null then next_attempt_at
      else now() + make_interval(mins => attempts * attempts) end
  where id = p_id;

  if v_row.channel = 'webhook' then
    update private.webhook_endpoints set
      last_ok_at = case when p_error is null then now() else last_ok_at end,
      last_error = left(p_error, 100),
      last_error_at = case when p_error is null then last_error_at else now() end
    where tenant_id = v_row.tenant_id and id = private.try_uuid(v_row.recipient ->> 'endpoint_id');
  elsif v_dead then
    perform private.flow_fail(v_run.id, 'Belge üretilemedi');
  end if;
  return true;
end
$$;
revoke all on function public.claim_hooks(int), public.finish_hook(uuid, text, boolean, int)
  from public, anon, authenticated;
grant execute on function public.claim_hooks(int), public.finish_hook(uuid, text, boolean, int) to service_role;
