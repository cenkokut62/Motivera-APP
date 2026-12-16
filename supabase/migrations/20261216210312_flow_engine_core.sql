-- Flow engine core (Faz 2, PR F2.1; doc §2.4 and §8). The engine runs inside Postgres:
-- * a flow has versions: one draft, at most one published, the rest archived; a published
--   definition never changes and a run keeps the version it started with,
-- * a step transition is one transaction: the step's result, the run's new state and the next job
--   (or outbox message) commit together or not at all,
-- * user actions run the first steps in their own transaction (private.flow_start); due jobs
--   (waits) are run every minute by pg_cron (private.flow_tick), each in its own subtransaction,
--   taken with FOR UPDATE SKIP LOCKED. A crash rolls the whole tick back, so the row lock is the
--   lease: an interrupted job is simply taken again on the next tick,
-- * every step has a unique key (run, seq): a step never produces its result twice,
-- * external effects (e-mail, SMS, push, webhook) are only written to private.outbox; the BFF
--   sends them (F2.7) with the row's idempotency key.
-- Definitions are JSON (doc §8.1); expressions are JSON too and never eval'd (private.flow_eval).

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('flows.view', 'flows'),
  ('flows.manage', 'flows');
-- sync:permissions:end

create table public.flows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);

create table public.flow_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  flow_id uuid not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  -- Numbered at publish; a draft has none.
  version int check (version > 0),
  definition jsonb not null default '{"start": null, "nodes": {}}' check (jsonb_typeof(definition) = 'object'),
  published_at timestamptz,
  published_by uuid,
  updated_at timestamptz not null default now(),
  foreign key (flow_id, tenant_id) references public.flows (id, tenant_id) on delete cascade,
  check ((status = 'draft') = (version is null)),
  unique (flow_id, version),
  unique (id, tenant_id)
);
create unique index flow_versions_one_draft on public.flow_versions (flow_id) where status = 'draft';
create unique index flow_versions_one_published on public.flow_versions (flow_id) where status = 'published';

create table public.flow_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  flow_version_id uuid not null,
  subject_employee_id uuid,
  started_by uuid,
  status text not null default 'running'
    check (status in ('running', 'waiting', 'completed', 'failed', 'cancelled')),
  outcome text check (outcome in ('approved', 'rejected', 'completed')),
  current_node text,
  -- { input: form data, params: policy values pinned at start, vars: computed values }
  context jsonb not null,
  seq int not null default 0,
  error text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  foreign key (flow_version_id, tenant_id) references public.flow_versions (id, tenant_id),
  foreign key (subject_employee_id, tenant_id) references public.employees (id, tenant_id)
    on delete set null (subject_employee_id)
);
create index flow_runs_tenant on public.flow_runs (tenant_id, started_at desc);
create index flow_runs_version on public.flow_runs (flow_version_id);
create index flow_runs_subject on public.flow_runs (subject_employee_id);

-- Run history (doc §8.4): which node, what it produced, when. (run_id, seq) is the step's key.
create table public.flow_run_steps (
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  seq int not null,
  node_id text not null,
  node_type text not null,
  output jsonb,
  at timestamptz not null default now(),
  primary key (run_id, seq)
);
create index flow_run_steps_tenant on public.flow_run_steps (tenant_id);

create table private.flow_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  -- The waiting node and the step that created the job; a job whose run moved on is stale.
  node_id text not null,
  step_seq int not null,
  due_at timestamptz not null,
  attempts int not null default 0,
  last_error text,
  done_at timestamptz,
  unique (run_id, step_seq)
);
create index flow_jobs_due on private.flow_jobs (due_at) where done_at is null;
create index flow_jobs_tenant on private.flow_jobs (tenant_id);

create table private.outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid references public.flow_runs (id) on delete cascade,
  idempotency_key text not null unique,
  channel text not null check (channel in ('email', 'sms', 'push', 'webhook')),
  template text not null,
  recipient jsonb not null,
  data jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index outbox_pending on private.outbox (next_attempt_at) where status = 'pending';
create index outbox_tenant on private.outbox (tenant_id);
create index outbox_run on private.outbox (run_id);

alter table public.flows enable row level security;
alter table public.flow_versions enable row level security;
alter table public.flow_runs enable row level security;
alter table public.flow_run_steps enable row level security;
alter table private.flow_jobs enable row level security;
alter table private.outbox enable row level security;

revoke all on public.flows, public.flow_versions, public.flow_runs, public.flow_run_steps
  from anon, authenticated;
grant select, insert, delete on public.flows to authenticated;
grant update (name) on public.flows to authenticated;
grant select, insert, delete on public.flow_versions to authenticated;
grant update (definition) on public.flow_versions to authenticated;
grant select on public.flow_runs, public.flow_run_steps to authenticated;

create policy "flows.view reads flows" on public.flows for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view') or private.has_permission(tenant_id, 'flows.manage'));
create policy "flows.manage adds flows" on public.flows for insert to authenticated
  with check (private.has_permission(tenant_id, 'flows.manage'));
create policy "flows.manage renames flows" on public.flows for update to authenticated
  using (private.has_permission(tenant_id, 'flows.manage'))
  with check (private.has_permission(tenant_id, 'flows.manage'));
create policy "flows.manage deletes flows" on public.flows for delete to authenticated
  using (private.has_permission(tenant_id, 'flows.manage'));

create policy "flows.view reads versions" on public.flow_versions for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view') or private.has_permission(tenant_id, 'flows.manage'));
-- Only drafts are written from the client; publishing goes through publish_flow_version.
create policy "flows.manage adds drafts" on public.flow_versions for insert to authenticated
  with check (status = 'draft' and private.has_permission(tenant_id, 'flows.manage'));
create policy "flows.manage edits drafts" on public.flow_versions for update to authenticated
  using (status = 'draft' and private.has_permission(tenant_id, 'flows.manage'))
  with check (status = 'draft' and private.has_permission(tenant_id, 'flows.manage'));
create policy "flows.manage deletes drafts" on public.flow_versions for delete to authenticated
  using (status = 'draft' and private.has_permission(tenant_id, 'flows.manage'));

create policy "flows.view reads runs" on public.flow_runs for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view'));
create policy "flows.view reads run steps" on public.flow_run_steps for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view'));

create function private.touch_flow_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger touch_flow_version before update on public.flow_versions
  for each row execute function private.touch_flow_version();

create trigger audit_flows after insert or update or delete on public.flows
  for each row execute function private.write_audit_log();

-- Expressions (doc §8.1 "Hesapla", "Koşul"): a JSON scalar is itself; {"var": "input.amount"} reads
-- the run context by dotted path; {"param": "P-12"} reads a pinned policy value; {"op": ..., "args": [...]}
-- applies an operator. Unknown operators are refused at publish (flow_check_expr).
create function private.flow_num(p_value jsonb)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'number' then
    raise exception 'Sayı bekleniyordu' using errcode = '22023';
  end if;
  return (p_value #>> '{}')::numeric;
end
$$;

create function private.flow_eval(p_expr jsonb, p_ctx jsonb, p_depth int default 0)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_op text;
  v_args jsonb;
  v_a jsonb;
  v_b jsonb;
  v_x jsonb;
begin
  if p_depth > 32 then
    raise exception 'İfade çok derin' using errcode = '54001';
  end if;
  if p_expr is null or jsonb_typeof(p_expr) <> 'object' then
    return coalesce(p_expr, 'null'::jsonb);
  end if;
  if p_expr ? 'var' then
    return coalesce(p_ctx #> string_to_array(p_expr ->> 'var', '.'), 'null'::jsonb);
  end if;
  if p_expr ? 'param' then
    if not coalesce(p_ctx -> 'params' ? (p_expr ->> 'param'), false) then
      raise exception 'Parametre tanımlı değil: %', p_expr ->> 'param' using errcode = '22023';
    end if;
    return p_ctx -> 'params' -> (p_expr ->> 'param');
  end if;

  v_op := p_expr ->> 'op';
  v_args := coalesce(p_expr -> 'args', '[]');
  -- and/or evaluate lazily, so a guard can protect the next argument (e.g. a division).
  if v_op = 'and' then
    for v_x in select value from jsonb_array_elements(v_args) loop
      if private.flow_eval(v_x, p_ctx, p_depth + 1) is distinct from 'true'::jsonb then
        return 'false';
      end if;
    end loop;
    return 'true';
  elsif v_op = 'or' then
    for v_x in select value from jsonb_array_elements(v_args) loop
      if private.flow_eval(v_x, p_ctx, p_depth + 1) = 'true'::jsonb then
        return 'true';
      end if;
    end loop;
    return 'false';
  elsif v_op = 'coalesce' then
    for v_x in select value from jsonb_array_elements(v_args) loop
      v_a := private.flow_eval(v_x, p_ctx, p_depth + 1);
      if jsonb_typeof(v_a) <> 'null' then
        return v_a;
      end if;
    end loop;
    return 'null';
  elsif v_op = 'today' then
    return to_jsonb(current_date::text);
  elsif v_op = 'now' then
    return to_jsonb(now());
  end if;

  v_a := private.flow_eval(v_args -> 0, p_ctx, p_depth + 1);
  v_b := private.flow_eval(v_args -> 1, p_ctx, p_depth + 1);
  case v_op
    when 'eq' then return to_jsonb(v_a = v_b);
    when 'ne' then return to_jsonb(v_a <> v_b);
    when 'not' then return to_jsonb(v_a is distinct from 'true'::jsonb);
    when 'is_null' then return to_jsonb(jsonb_typeof(v_a) = 'null');
    when 'in' then
      return to_jsonb(jsonb_typeof(v_b) = 'array' and v_b @> jsonb_build_array(v_a));
    when 'gt', 'gte', 'lt', 'lte' then
      if jsonb_typeof(v_a) = 'null' or jsonb_typeof(v_b) = 'null' then
        return 'false';
      end if;
      if jsonb_typeof(v_a) <> jsonb_typeof(v_b) or jsonb_typeof(v_a) not in ('number', 'string') then
        raise exception 'Karşılaştırılamayan değerler (%)', v_op using errcode = '22023';
      end if;
      -- Strings compare as text, which orders ISO dates correctly.
      return to_jsonb(case v_op
        when 'gt' then v_a > v_b when 'gte' then v_a >= v_b
        when 'lt' then v_a < v_b else v_a <= v_b end);
    when 'add' then return to_jsonb(private.flow_num(v_a) + private.flow_num(v_b));
    when 'sub' then return to_jsonb(private.flow_num(v_a) - private.flow_num(v_b));
    when 'mul' then return to_jsonb(private.flow_num(v_a) * private.flow_num(v_b));
    when 'div' then
      if private.flow_num(v_b) = 0 then
        raise exception 'Sıfıra bölme' using errcode = '22012';
      end if;
      return to_jsonb(private.flow_num(v_a) / private.flow_num(v_b));
    when 'round' then
      return to_jsonb(round(private.flow_num(v_a), coalesce(private.flow_num(v_b), 0)::int));
    when 'days_between' then
      if jsonb_typeof(v_a) = 'null' or jsonb_typeof(v_b) = 'null' then
        return 'null';
      end if;
      return to_jsonb(((v_b #>> '{}')::date - (v_a #>> '{}')::date));
    else
      raise exception 'Bilinmeyen işlem: %', v_op using errcode = '22023';
  end case;
end
$$;

create function private.flow_check_expr(p_expr jsonb, p_depth int default 0)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_x jsonb;
begin
  if p_depth > 32 then
    raise exception 'İfade çok derin' using errcode = '22023';
  end if;
  if p_expr is null or jsonb_typeof(p_expr) <> 'object' then
    return;
  end if;
  if p_expr ? 'var' or p_expr ? 'param' then
    if jsonb_typeof(coalesce(p_expr -> 'var', p_expr -> 'param')) <> 'string' then
      raise exception 'Değişken adı metin olmalı' using errcode = '22023';
    end if;
    return;
  end if;
  if coalesce(p_expr ->> 'op', '') not in ('and', 'or', 'not', 'coalesce', 'today', 'now', 'eq', 'ne',
      'is_null', 'in', 'gt', 'gte', 'lt', 'lte', 'add', 'sub', 'mul', 'div', 'round', 'days_between') then
    raise exception 'Bilinmeyen işlem: %', coalesce(p_expr ->> 'op', '(yok)') using errcode = '22023';
  end if;
  if p_expr ? 'args' and jsonb_typeof(p_expr -> 'args') <> 'array' then
    raise exception 'İşlem argümanları liste olmalı' using errcode = '22023';
  end if;
  for v_x in select value from jsonb_array_elements(coalesce(p_expr -> 'args', '[]')) loop
    perform private.flow_check_expr(v_x, p_depth + 1);
  end loop;
end
$$;

-- What a published definition must satisfy. Node types of later PRs (human step, read data, ...)
-- are added here as they land.
create function private.flow_validate(p_def jsonb)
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
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
        end if;
      else
        raise exception '"%" düğümünün tipi bilinmiyor: %', v_id, coalesce(v_node ->> 'type', '(yok)')
          using errcode = '22023';
    end case;
    if v_node ->> 'type' in ('compute', 'wait', 'notify') then
      v_next := v_node ->> 'next';
      if not (p_def -> 'nodes' ? coalesce(v_next, '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
    end if;
  end loop;
end
$$;

-- Runs automatic nodes one after another inside the caller's transaction until the run waits or
-- ends. Every node writes its step; a wait writes its job, a notify its outbox message.
create function private.flow_advance(p_run_id uuid, p_node text)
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
        insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
        values (v_run.tenant_id, v_run.id, v_run.id || ':' || v_run.seq, v_node ->> 'channel',
          v_node ->> 'template', private.flow_eval(v_node -> 'to', v_run.context),
          coalesce((select jsonb_object_agg(d.key, private.flow_eval(d.value, v_run.context))
            from jsonb_each(coalesce(v_node -> 'data', '{}')) d), '{}'))
        on conflict (idempotency_key) do nothing;
        v_out := jsonb_build_object('channel', v_node ->> 'channel', 'template', v_node ->> 'template');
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
      when 'end' then
        v_out := jsonb_build_object('outcome', v_node ->> 'outcome');
      else
        raise exception '"%" düğümünün tipi bilinmiyor', v_cur using errcode = '22023';
    end case;

    insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
    values (v_run.id, v_run.tenant_id, v_run.seq, v_cur, v_node ->> 'type', v_out);

    if v_node ->> 'type' = 'wait' then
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

-- Starts a run on the flow's published version and runs it until it waits or ends, all in the
-- caller's transaction: if any step fails, nothing of the run is left. Callers (request start, F2.5)
-- check the user's rights first.
create function private.flow_start(p_flow_id uuid, p_subject_employee_id uuid, p_started_by uuid,
  p_input jsonb, p_params jsonb default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.flow_versions;
  v_run uuid;
begin
  select v.* into v_version from public.flow_versions v
  join public.tenants t on t.id = v.tenant_id and t.status in ('trial', 'active')
  where v.flow_id = p_flow_id and v.status = 'published';
  if v_version.id is null then
    raise exception 'Akışın yayında bir sürümü yok' using errcode = '22023';
  end if;
  insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, started_by, context)
  values (v_version.tenant_id, v_version.id, p_subject_employee_id, p_started_by,
    jsonb_build_object('input', coalesce(p_input, '{}'), 'params', coalesce(p_params, '{}'), 'vars', '{}'::jsonb))
  returning id into v_run;
  perform private.flow_advance(v_run, v_version.definition ->> 'start');
  return v_run;
end
$$;

-- pg_cron, every minute: runs due jobs of open tenants. Each job runs in its own subtransaction; a
-- failed job is retried with exponential backoff (2, 4, 8, 16 minutes) and after the fifth failure
-- the run stops as failed and the firm is told through the outbox (doc §2.4, §8.4).
create function private.flow_tick(p_limit int default 100)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job private.flow_jobs;
  v_run public.flow_runs;
  v_next text;
  v_done int := 0;
  v_attempts int;
  v_error text;
begin
  -- shortcut: up to p_limit jobs a minute in one transaction; split into batches when volume grows.
  for v_job in
    select j.* from private.flow_jobs j
    join public.tenants t on t.id = j.tenant_id and t.status in ('trial', 'active')
    where j.done_at is null and j.due_at <= now()
    order by j.due_at
    limit p_limit
    for update of j skip locked
  loop
    begin
      select * into v_run from public.flow_runs where id = v_job.run_id for update;
      -- A job whose run has moved on (cancelled, or resumed by another path) is only closed.
      if v_run.status = 'waiting' and v_run.current_node = v_job.node_id and v_run.seq = v_job.step_seq then
        select v.definition -> 'nodes' -> v_job.node_id ->> 'next' into v_next
        from public.flow_versions v where v.id = v_run.flow_version_id;
        update public.flow_runs set status = 'running' where id = v_run.id;
        perform private.flow_advance(v_run.id, v_next);
      end if;
      update private.flow_jobs set done_at = now() where id = v_job.id;
      v_done := v_done + 1;
    exception when others then
      -- Messages are the engine's own (node names, no form values), so they are safe to keep.
      v_error := left(sqlstate || ' ' || sqlerrm, 500);
      update private.flow_jobs
      set attempts = attempts + 1, last_error = v_error,
        due_at = now() + make_interval(mins => power(2, attempts + 1)::int)
      where id = v_job.id
      returning attempts into v_attempts;
      if v_attempts >= 5 then
        update private.flow_jobs set done_at = now() where id = v_job.id;
        update public.flow_runs set status = 'failed', error = v_error, ended_at = now()
        where id = v_job.run_id;
        insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient)
        values (v_job.tenant_id, v_job.run_id, v_job.run_id || ':failed', 'email', 'flow_failed',
          '{"tenant_owner": true}')
        on conflict (idempotency_key) do nothing;
      end if;
    end;
  end loop;
  return v_done;
end
$$;

-- Publishing: the draft is checked, numbered and frozen; the old published version is archived.
-- Running flows keep their version.
create function public.publish_flow_version(p_version_id uuid)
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

revoke all on function private.flow_num(jsonb), private.flow_eval(jsonb, jsonb, int),
  private.flow_check_expr(jsonb, int), private.flow_validate(jsonb), private.flow_advance(uuid, text),
  private.flow_start(uuid, uuid, uuid, jsonb, jsonb), private.flow_tick(int),
  private.touch_flow_version()
  from public, anon, authenticated;
revoke all on function public.publish_flow_version(uuid) from public, anon;
grant execute on function public.publish_flow_version(uuid) to authenticated;

select cron.schedule('flow-tick', '* * * * *', 'select private.flow_tick()');
