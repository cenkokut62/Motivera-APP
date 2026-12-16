-- Policies and parameters (Faz 2, PR F2.2a; doc §7, §8.1 "Veri oku").
-- * A policy (yönetmelik) is a data object of its own: text plus parameters (P-01 … P-26 in the
--   advance example). Flows hold no numbers; they read {"param": "P-12"}.
-- * Text and parameters are versioned together: one draft, at most one published, the rest archived.
--   A new draft copies the published version (create_policy_draft); publishing freezes it.
-- * A parameter has a firm-wide value; each organization may override it in the same version.
-- * A flow may be tied to a policy (flows.policy_id). At start the published values for the subject's
--   organization are copied into the run (context.params), so a run keeps the values it started with.
-- * "Veri oku" node (type "read"): reads the subject's card, current salary, discipline records or
--   earlier runs of the same flow into the run.
-- * Salary (decision 2026-12-17): read into context.secret, used only in expressions, never stored:
--   the run is saved without it and its step records only field names. A bare salary value cannot be
--   assigned or sent; derived results (a ratio) are kept. The firm switch "Ücret ve banka bilgileri"
--   must be on.

-- sync:permissions:start
insert into public.permissions (key, module) values
  ('policies.view', 'policies'),
  ('policies.manage', 'policies');
-- sync:permissions:end

create table public.policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (tenant_id, name),
  unique (id, tenant_id)
);

create table public.policy_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  policy_id uuid not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  version int check (version > 0),
  -- The policy text shown to employees (Markdown).
  body text not null default '' check (length(body) <= 100000),
  published_at timestamptz,
  published_by uuid,
  updated_at timestamptz not null default now(),
  foreign key (policy_id, tenant_id) references public.policies (id, tenant_id) on delete cascade,
  check ((status = 'draft') = (version is null)),
  unique (policy_id, version),
  unique (id, tenant_id)
);
create unique index policy_versions_one_draft on public.policy_versions (policy_id) where status = 'draft';
create unique index policy_versions_one_published on public.policy_versions (policy_id) where status = 'published';
create index policy_versions_policy on public.policy_versions (policy_id, tenant_id);

-- Doc §7 types: sayı, gün, saat, yüzde, para are 'number' with a unit label (gün, saat, %, TL, ay,
-- iş günü …); 'range' is a number range such as P-10 "ayın 1–20'si" ({"min": 1, "max": 20}).
create table public.policy_parameters (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  policy_version_id uuid not null,
  code text not null check (code ~ '^[A-Za-z][A-Za-z0-9_-]{0,31}$'),
  label text not null check (length(btrim(label)) between 1 and 200),
  type text not null check (type in ('number', 'boolean', 'choice', 'multi_choice', 'role', 'range', 'date_range')),
  unit text check (length(unit) between 1 and 30),
  options jsonb,
  value jsonb not null,
  sort int not null default 0,
  foreign key (policy_version_id, tenant_id) references public.policy_versions (id, tenant_id) on delete cascade,
  unique (policy_version_id, code),
  unique (id, tenant_id)
);
create index policy_parameters_version on public.policy_parameters (policy_version_id, tenant_id);

create table public.policy_parameter_overrides (
  parameter_id uuid not null,
  organization_id uuid not null,
  tenant_id uuid not null,
  value jsonb not null,
  primary key (parameter_id, organization_id),
  foreign key (parameter_id, tenant_id) references public.policy_parameters (id, tenant_id) on delete cascade,
  foreign key (organization_id, tenant_id) references public.organizations (id, tenant_id) on delete cascade
);
create index policy_parameter_overrides_org on public.policy_parameter_overrides (organization_id, tenant_id);
create index policy_parameter_overrides_param on public.policy_parameter_overrides (parameter_id, tenant_id);

alter table public.flows add column policy_id uuid;
alter table public.flows add foreign key (policy_id, tenant_id) references public.policies (id, tenant_id);
create index flows_policy on public.flows (policy_id, tenant_id);
alter table public.flow_runs add column policy_version_id uuid;
alter table public.flow_runs add foreign key (policy_version_id, tenant_id)
  references public.policy_versions (id, tenant_id);
create index flow_runs_policy_version on public.flow_runs (policy_version_id, tenant_id);
-- Advisor (F2.1): composite foreign keys get covering indexes.
drop index public.flow_runs_version;
drop index public.flow_runs_subject;
create index flow_runs_version on public.flow_runs (flow_version_id, tenant_id);
create index flow_runs_subject on public.flow_runs (subject_employee_id, tenant_id);
create index flow_versions_flow on public.flow_versions (flow_id, tenant_id);

alter table public.policies enable row level security;
alter table public.policy_versions enable row level security;
alter table public.policy_parameters enable row level security;
alter table public.policy_parameter_overrides enable row level security;

revoke all on public.policies, public.policy_versions, public.policy_parameters,
  public.policy_parameter_overrides from anon, authenticated;
grant select, insert, delete on public.policies to authenticated;
grant update (name) on public.policies to authenticated;
grant select, delete on public.policy_versions to authenticated;
grant update (body) on public.policy_versions to authenticated;
grant select, insert, update, delete on public.policy_parameters, public.policy_parameter_overrides to authenticated;
grant update (policy_id) on public.flows to authenticated;

create function private.can_view_policies(p_tenant_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.has_permission(p_tenant_id, 'policies.view') or private.has_permission(p_tenant_id, 'policies.manage')
$$;

create function private.is_policy_draft(p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.policy_versions where id = p_version_id and status = 'draft')
$$;

create policy "policies.view reads policies" on public.policies for select to authenticated
  using (private.can_view_policies(tenant_id));
create policy "policies.manage adds policies" on public.policies for insert to authenticated
  with check (private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage renames policies" on public.policies for update to authenticated
  using (private.has_permission(tenant_id, 'policies.manage'))
  with check (private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage deletes policies" on public.policies for delete to authenticated
  using (private.has_permission(tenant_id, 'policies.manage'));

-- Versions are created by create_policy_draft and published by publish_policy_version; the client
-- edits a draft's text and deletes drafts.
create policy "policies.view reads versions" on public.policy_versions for select to authenticated
  using (private.can_view_policies(tenant_id));
create policy "policies.manage edits drafts" on public.policy_versions for update to authenticated
  using (status = 'draft' and private.has_permission(tenant_id, 'policies.manage'))
  with check (status = 'draft' and private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage deletes drafts" on public.policy_versions for delete to authenticated
  using (status = 'draft' and private.has_permission(tenant_id, 'policies.manage'));

create policy "policies.view reads parameters" on public.policy_parameters for select to authenticated
  using (private.can_view_policies(tenant_id));
create policy "policies.manage writes draft parameters" on public.policy_parameters for all to authenticated
  using (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'))
  with check (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'));

create policy "policies.view reads overrides" on public.policy_parameter_overrides for select to authenticated
  using (private.can_view_policies(tenant_id));
create policy "policies.manage writes draft overrides" on public.policy_parameter_overrides for all to authenticated
  using (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'))
  with check (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'));

create trigger touch_policy_version before update on public.policy_versions
  for each row execute function private.touch_flow_version();
create trigger audit_policies after insert or update or delete on public.policies
  for each row execute function private.write_audit_log();
create trigger audit_policy_parameters after insert or update or delete on public.policy_parameters
  for each row execute function private.write_audit_log();
create trigger audit_policy_parameter_overrides after insert or update or delete on public.policy_parameter_overrides
  for each row execute function private.write_audit_log();

-- A value must fit its parameter's type; refused with a message the panel can show.
create function private.check_policy_value(p_tenant_id uuid, p_type text, p_options jsonb, p_value jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ok boolean;
begin
  v_ok := case p_type
    when 'number' then jsonb_typeof(p_value) = 'number'
    when 'boolean' then jsonb_typeof(p_value) = 'boolean'
    when 'choice' then jsonb_typeof(p_value) = 'string' and p_options @> jsonb_build_array(p_value)
    when 'multi_choice' then jsonb_typeof(p_value) = 'array' and p_options @> p_value
      and not exists (select 1 from jsonb_array_elements(p_value) x where jsonb_typeof(x) <> 'string')
    when 'role' then jsonb_typeof(p_value) = 'string' and exists (select 1 from public.roles r
      where r.tenant_id = p_tenant_id and r.id::text = p_value #>> '{}')
    when 'range' then jsonb_typeof(p_value -> 'min') = 'number' and jsonb_typeof(p_value -> 'max') = 'number'
      and (p_value ->> 'min')::numeric <= (p_value ->> 'max')::numeric
    when 'date_range' then jsonb_typeof(p_value -> 'from') = 'string' and jsonb_typeof(p_value -> 'to') = 'string'
      and (p_value ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' and (p_value ->> 'to') ~ '^\d{4}-\d{2}-\d{2}$'
      and (p_value ->> 'from')::date <= (p_value ->> 'to')::date
  end;
  if not coalesce(v_ok, false) then
    raise exception 'Değer parametre tipine uymuyor (%)', p_type using errcode = '22023';
  end if;
end
$$;

create function private.check_policy_parameter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.type in ('choice', 'multi_choice') then
    if jsonb_typeof(new.options) <> 'array' or jsonb_array_length(new.options) = 0
      or exists (select 1 from jsonb_array_elements(new.options) x where jsonb_typeof(x) <> 'string') then
      raise exception 'Seçim parametresinin seçenekleri eksik' using errcode = '22023';
    end if;
  elsif new.options is not null then
    raise exception 'Seçenek yalnızca seçim parametresinde olur' using errcode = '22023';
  end if;
  perform private.check_policy_value(new.tenant_id, new.type, new.options, new.value);
  if tg_op = 'UPDATE' and (new.type, new.options) is distinct from (old.type, old.options) then
    perform private.check_policy_value(new.tenant_id, new.type, new.options, o.value)
    from public.policy_parameter_overrides o where o.parameter_id = new.id;
  end if;
  return new;
end
$$;
create trigger check_policy_parameter before insert or update on public.policy_parameters
  for each row execute function private.check_policy_parameter();

create function private.check_policy_override()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_policy_value(p.tenant_id, p.type, p.options, new.value)
  from public.policy_parameters p where p.id = new.parameter_id;
  return new;
end
$$;
create trigger check_policy_override before insert or update on public.policy_parameter_overrides
  for each row execute function private.check_policy_override();

-- Returns the policy's draft, creating it from the published version (text, parameters, overrides)
-- when there is none.
create function public.create_policy_draft(p_policy_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.policies;
  v_pub public.policy_versions;
  v_draft uuid;
begin
  select * into v_policy from public.policies where id = p_policy_id for update;
  if v_policy.id is null or not private.has_permission(v_policy.tenant_id, 'policies.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select id into v_draft from public.policy_versions where policy_id = p_policy_id and status = 'draft';
  if v_draft is not null then
    return v_draft;
  end if;
  select * into v_pub from public.policy_versions where policy_id = p_policy_id and status = 'published';
  insert into public.policy_versions (tenant_id, policy_id, body)
  values (v_policy.tenant_id, p_policy_id, coalesce(v_pub.body, ''))
  returning id into v_draft;
  if v_pub.id is not null then
    with copied as (
      insert into public.policy_parameters (tenant_id, policy_version_id, code, label, type, unit, options, value, sort)
      select tenant_id, v_draft, code, label, type, unit, options, value, sort
      from public.policy_parameters where policy_version_id = v_pub.id
      returning id, code
    )
    insert into public.policy_parameter_overrides (parameter_id, organization_id, tenant_id, value)
    select c.id, o.organization_id, o.tenant_id, o.value
    from copied c
    join public.policy_parameters p on p.policy_version_id = v_pub.id and p.code = c.code
    join public.policy_parameter_overrides o on o.parameter_id = p.id;
  end if;
  return v_draft;
end
$$;

create function public.publish_policy_version(p_version_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_draft public.policy_versions;
  v_number int;
begin
  select * into v_draft from public.policy_versions where id = p_version_id and status = 'draft' for update;
  if v_draft.id is null or not private.has_permission(v_draft.tenant_id, 'policies.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- A role chosen as a value may have been deleted since.
  perform private.check_policy_value(p.tenant_id, p.type, p.options, coalesce(o.value, p.value))
  from public.policy_parameters p
  left join public.policy_parameter_overrides o on o.parameter_id = p.id
  where p.policy_version_id = v_draft.id;
  perform pg_advisory_xact_lock(hashtext(v_draft.policy_id::text));
  update public.policy_versions set status = 'archived'
  where policy_id = v_draft.policy_id and status = 'published';
  select coalesce(max(version), 0) + 1 into v_number from public.policy_versions where policy_id = v_draft.policy_id;
  update public.policy_versions
  set status = 'published', version = v_number, published_at = now(), published_by = (select auth.uid())
  where id = v_draft.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (v_draft.tenant_id, (select auth.uid()), 'update', 'policy_versions', v_draft.id::text,
    jsonb_build_object('status', 'published', 'version', v_number));
  return v_number;
end
$$;

-- "Veri oku" (doc §8.1). Fields a flow may read, per source. Employee fields follow
-- personel-karti-alanlari.csv "Akışta Kullanılabilir"; contact details, address, SGK number and
-- emergency contact are left out.
create function private.flow_read_fields(p_source text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_source
    when 'employee' then array['first_name', 'last_name', 'employee_no', 'title', 'hire_date',
      'group_seniority_date', 'contract_type', 'contract_end_date', 'probation_end_date', 'work_mode', 'status',
      'leave_date', 'leave_reason', 'organization_id', 'department_id', 'team_id', 'position_id', 'location_id',
      'manager_employee_id', 'deputy_employee_id', 'education_level', 'salary_band_id', 'cost_center_id',
      'driving_licences', 'licence_expiry_date', 'osh_training_date', 'birth_date', 'gender', 'nationality',
      'marital_status', 'children_count', 'city', 'retired']
    when 'salary' then array['net', 'gross', 'currency', 'pay_type', 'valid_from']
    when 'discipline' then array['count', 'last_issued_on']
    when 'runs' then array['count', 'last_started_at']
  end
$$;

-- Returns {var: value} for the node's fields. The subject is the run's employee.
create function private.flow_read(p_run public.flow_runs, p_node jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_n numeric;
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
      if not (select payroll_data_enabled from public.tenants where id = p_run.tenant_id) then
        raise exception 'Ücret ve banka bilgileri kapalı, maaş okunamaz' using errcode = '22023';
      end if;
      select jsonb_build_object('net', private.unseal(s.tenant_id, s.net)::numeric,
          'gross', private.unseal(s.tenant_id, s.gross)::numeric, 'currency', s.currency, 'pay_type', s.pay_type,
          'valid_from', s.valid_from)
      into v_row
      from private.employee_salaries s
      where s.employee_id = p_run.subject_employee_id and s.valid_from <= current_date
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
  end case;
  return coalesce((select jsonb_object_agg(f.key, coalesce(v_row -> (f.value #>> '{}'), 'null'))
    from jsonb_each(p_node -> 'fields') f), '{}');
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
      when 'read' then
        v_out := private.flow_read(v_run, v_node);
        if v_node ->> 'source' = 'salary' then
          v_run.context := jsonb_set(v_run.context, '{secret}', coalesce(v_run.context -> 'secret', '{}') || v_out);
          v_out := jsonb_build_object('source', 'salary', 'fields', (select jsonb_agg(k) from jsonb_object_keys(v_out) k));
        else
          v_run.context := jsonb_set(v_run.context, '{vars}', coalesce(v_run.context -> 'vars', '{}') || v_out);
        end if;
        v_next := v_node ->> 'next';
      when 'end' then
        v_out := jsonb_build_object('outcome', v_node ->> 'outcome');
      else
        raise exception '"%" düğümünün tipi bilinmiyor', v_cur using errcode = '22023';
    end case;

    insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
    values (v_run.id, v_run.tenant_id, v_run.seq, v_cur, v_node ->> 'type', v_out);

    if v_node ->> 'type' in ('wait', 'end') then
      v_run.context := v_run.context - 'secret';
    end if;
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

create or replace function private.flow_start(p_flow_id uuid, p_subject_employee_id uuid, p_started_by uuid,
  p_input jsonb, p_params jsonb default '{}')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version public.flow_versions;
  v_run uuid;
  v_policy_version uuid;
  v_params jsonb;
begin
  select v.* into v_version from public.flow_versions v
  join public.tenants t on t.id = v.tenant_id and t.status in ('trial', 'active')
  where v.flow_id = p_flow_id and v.status = 'published';
  if v_version.id is null then
    raise exception 'Akışın yayında bir sürümü yok' using errcode = '22023';
  end if;
  -- Policy values for the subject's organization, pinned for the whole run (doc §7). Explicit
  -- p_params win (test mode, F2.9).
  if (select policy_id from public.flows where id = p_flow_id) is not null then
    select pv.id into v_policy_version from public.policy_versions pv
    join public.flows f on f.policy_id = pv.policy_id
    where f.id = p_flow_id and pv.status = 'published';
    if v_policy_version is null then
      raise exception 'Akışın bağlı olduğu yönetmeliğin yayında sürümü yok' using errcode = '22023';
    end if;
    select jsonb_object_agg(p.code, coalesce(o.value, p.value)) into v_params
    from public.policy_parameters p
    left join public.policy_parameter_overrides o on o.parameter_id = p.id
      and o.organization_id = (select e.organization_id from public.employees e where e.id = p_subject_employee_id)
    where p.policy_version_id = v_policy_version;
  end if;
  insert into public.flow_runs (tenant_id, flow_version_id, policy_version_id, subject_employee_id, started_by, context)
  values (v_version.tenant_id, v_version.id, v_policy_version, p_subject_employee_id, p_started_by,
    jsonb_build_object('input', coalesce(p_input, '{}'), 'params', coalesce(v_params, '{}') || coalesce(p_params, '{}'),
      'vars', '{}'::jsonb))
  returning id into v_run;
  perform private.flow_advance(v_run, v_version.definition ->> 'start');
  return v_run;
end
$$;

revoke all on function private.can_view_policies(uuid), private.is_policy_draft(uuid),
  private.check_policy_value(uuid, text, jsonb, jsonb), private.check_policy_parameter(),
  private.check_policy_override(), private.flow_read_fields(text), private.flow_read(public.flow_runs, jsonb)
  from public, anon, authenticated;
grant execute on function private.can_view_policies(uuid), private.is_policy_draft(uuid) to authenticated;
revoke all on function public.create_policy_draft(uuid), public.publish_policy_version(uuid) from public, anon;
grant execute on function public.create_policy_draft(uuid), public.publish_policy_version(uuid) to authenticated;
