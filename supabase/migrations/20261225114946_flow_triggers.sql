-- Flow triggers (doc §8.1, decisions 2026-12-25): a flow starts from the request form (as before), by hand, when a
-- person is added one by one or their status changes, or around a date on their card.
-- * The setting lives in definition.trigger (missing = form), so it is versioned with the flow.
-- * A card change only queues the start: a broken flow can never roll back HR's save.
-- * A run nobody asked for is invisible to its subject: not in "Taleplerim", no automatic notification.
--   A message step aimed at them still reaches them.
-- * Excel-imported cards do not count as new people.

alter table public.flows add column enabled boolean not null default true;
grant update (enabled) on public.flows to authenticated;

alter table public.flow_runs add column trigger text not null default 'form'
  check (trigger in ('form', 'manual', 'hired', 'status', 'date'));

create function private.set_run_trigger()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select coalesce(v.definition #>> '{trigger,kind}', 'form') into new.trigger
  from public.flow_versions v where v.id = new.flow_version_id;
  return new;
end
$$;
create trigger set_run_trigger before insert on public.flow_runs
  for each row execute function private.set_run_trigger();

create function private.flow_trigger_check(p_def jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
declare
  t jsonb := p_def -> 'trigger';
  v_kind text := coalesce(p_def #>> '{trigger,kind}', 'form');
begin
  if t is null then
    return;
  end if;
  if v_kind not in ('form', 'manual', 'hired', 'status', 'date') then
    raise exception 'Akışın başlama şekli geçersiz' using errcode = '22023';
  end if;
  if v_kind = 'status' and coalesce(t ->> 'status', '') not in ('active', 'on_leave', 'leaving', 'left') then
    raise exception 'Hangi durum değişikliğinde başlayacağını seçin' using errcode = '22023';
  end if;
  if v_kind = 'date' and (coalesce(t ->> 'field', '') not in ('contract_end_date', 'probation_end_date', 'hire_date')
    or coalesce(t ->> 'offset_days', '') !~ '^-?[0-9]{1,3}$' or abs((t ->> 'offset_days')::int) > 365) then
    raise exception 'Hangi tarihe kaç gün kala ya da kaç gün sonra başlayacağını seçin (en çok 365 gün)'
      using errcode = '22023';
  end if;
  if v_kind <> 'form' and p_def ? 'form' then
    raise exception 'Kendiliğinden ya da elle başlayan akışta talep formu olmaz' using errcode = '22023';
  end if;
  if v_kind <> 'form' and jsonb_path_exists(p_def, '$.nodes.* ? (@.type == "rules" && exists(@.exception))') then
    raise exception 'İstisna yalnızca çalışanın açtığı talepte istenebilir' using errcode = '22023';
  end if;
end
$$;

-- New step types go into flow_validate_nodes; replacing flow_validate would drop the trigger check.
alter function private.flow_validate(jsonb) rename to flow_validate_nodes;
create function private.flow_validate(p_def jsonb)
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  perform private.flow_validate_nodes(p_def);
  perform private.flow_trigger_check(p_def);
end
$$;

------------------------------------------------------------------------------
-- The queue of automatic starts.
------------------------------------------------------------------------------
create table private.flow_starts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  flow_id uuid not null references public.flows (id) on delete cascade,
  employee_id uuid not null references public.employees (id) on delete cascade,
  kind text not null check (kind in ('hired', 'status', 'date')),
  -- What set it off; the same thing never starts a flow twice, whatever version is published by then.
  key text not null,
  run_id uuid references public.flow_runs (id) on delete set null,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  unique (flow_id, employee_id, key)
);
create index flow_starts_pending on private.flow_starts (next_at) where done_at is null;
create index flow_starts_tenant on private.flow_starts (tenant_id);
create index flow_starts_employee on private.flow_starts (employee_id);
create index flow_starts_run on private.flow_starts (run_id);
alter table private.flow_starts enable row level security;

create function private.queue_flow_starts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_kind text;
begin
  if tg_op = 'INSERT' then
    -- Same meaning of "new" as the onboarding checklist: started within the last week or later.
    if new.status in ('leaving', 'left') or coalesce(new.hire_date < current_date - 7, false)
      or current_setting('motivera.import', true) = '1' then
      return null;
    end if;
    v_kind := 'hired';
  elsif new.status is distinct from old.status then
    v_kind := 'status';
  else
    return null;
  end if;
  insert into private.flow_starts (tenant_id, flow_id, employee_id, kind, key)
  select new.tenant_id, v.flow_id, new.id, v_kind,
    case v_kind when 'hired' then 'hired' else 'status:' || new.status || ':' || current_date end
  from public.flow_versions v
  join public.flows f on f.id = v.flow_id and f.enabled
  where v.tenant_id = new.tenant_id and v.status = 'published' and v.definition #>> '{trigger,kind}' = v_kind
    and (v_kind = 'hired' or v.definition #>> '{trigger,status}' = new.status)
  on conflict do nothing;
  return null;
end
$$;
create trigger employees_flow_starts after insert or update of status on public.employees
  for each row execute function private.queue_flow_starts();

-- Date triggers. "N days before" starts while the date is still ahead; "on / after" catches up at most a week, so
-- publishing "60 days after hire" does not start a flow for everyone ever hired.
create function private.queue_date_flow_starts(p_today date)
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_count int;
begin
  insert into private.flow_starts (tenant_id, flow_id, employee_id, kind, key)
  select v.tenant_id, v.flow_id, e.id, 'date',
    'date:' || (v.definition #>> '{trigger,field}') || ':' || d.on_date
  from public.flow_versions v
  join public.flows f on f.id = v.flow_id and f.enabled
  join public.tenants t on t.id = v.tenant_id and t.status in ('trial', 'active')
  join public.employees e on e.tenant_id = v.tenant_id and e.status <> 'left'
  cross join lateral (select (v.definition #>> '{trigger,offset_days}')::int as days) o
  cross join lateral (select (to_jsonb(e) ->> (v.definition #>> '{trigger,field}'))::date as on_date) d
  where v.status = 'published' and v.definition #>> '{trigger,kind}' = 'date'
    and p_today >= d.on_date + o.days
    and p_today <= case when o.days < 0 then d.on_date else d.on_date + o.days + 7 end
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

create function private.flow_start_tick(p_limit int default 50)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  s private.flow_starts;
  v_version uuid;
  v_run uuid;
  v_done int := 0;
  v_error text;
begin
  for s in
    select q.* from private.flow_starts q
    join public.tenants t on t.id = q.tenant_id and t.status in ('trial', 'active')
    where q.done_at is null and q.next_at <= now()
    order by q.next_at
    limit p_limit
    for update of q skip locked
  loop
    begin
      -- Checked again now: the flow may have been switched off or changed since it was queued.
      select v.id into v_version from public.flow_versions v
      join public.flows f on f.id = v.flow_id and f.enabled
      join public.employees e on e.id = s.employee_id
        and (e.status <> 'left' or v.definition #>> '{trigger,status}' = 'left')
      where v.flow_id = s.flow_id and v.status = 'published' and v.definition #>> '{trigger,kind}' = s.kind;
      v_run := null;
      if v_version is not null and private.tenant_has_feature(s.tenant_id, private.flow_feature(s.flow_id)) then
        v_run := private.flow_start(s.flow_id, s.employee_id, null, '{}');
        v_done := v_done + 1;
      end if;
      update private.flow_starts set done_at = now(), run_id = v_run where id = s.id;
    exception when others then
      v_error := left(sqlstate || ' ' || sqlerrm, 500);
      update private.flow_starts
      set attempts = attempts + 1, next_at = now() + make_interval(mins => power(2, attempts + 1)::int)
      where id = s.id;
      if s.attempts + 1 >= 5 and v_version is not null then
        -- A failed run the firm can see, told the same way as any other failure.
        insert into public.flow_runs (tenant_id, flow_version_id, subject_employee_id, context)
        values (s.tenant_id, v_version, s.employee_id, '{"input": {}, "params": {}, "vars": {}}')
        returning id into v_run;
        perform private.flow_fail(v_run, v_error);
        update private.flow_starts set done_at = now(), run_id = v_run where id = s.id;
      end if;
    end;
  end loop;
  return v_done;
end
$$;

select cron.schedule('flow-starts', '* * * * *', 'select private.flow_start_tick()');
-- Daytime only (Istanbul): approval pushes do not wait for quiet hours.
select cron.schedule('flow-date-starts', '5 * * * *',
  $$select private.queue_date_flow_starts((now() at time zone 'Europe/Istanbul')::date)
    where extract(hour from now() at time zone 'Europe/Istanbul') between 9 and 18$$);

------------------------------------------------------------------------------
-- Start by hand
------------------------------------------------------------------------------
create function private.start_flow_for(p_flow_id uuid, p_employee_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select f.tenant_id into v_tenant from public.flows f where f.id = p_flow_id;
  -- HQ support sessions look and set up; they do not start a firm's work.
  if v_tenant is null or private.support_session_id(v_tenant) is not null
    or not private.has_permission(v_tenant, 'flows.manage')
    or not private.can_on_employee(p_employee_id, 'employees.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from public.employees e where e.id = p_employee_id and e.tenant_id = v_tenant
    and e.status <> 'left') then
    raise exception 'Çalışan bulunamadı' using errcode = '22023';
  end if;
  if not exists (select 1 from public.flows f join public.flow_versions v on v.flow_id = f.id and v.status = 'published'
      where f.id = p_flow_id and f.enabled and v.definition #>> '{trigger,kind}' = 'manual')
    or not private.tenant_has_feature(v_tenant, private.flow_feature(p_flow_id)) then
    raise exception 'Bu akış şu an elle başlatılamıyor' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_flow_id::text || p_employee_id::text));
  if exists (select 1 from public.flow_runs r join public.flow_versions v on v.id = r.flow_version_id
    where v.flow_id = p_flow_id and r.subject_employee_id = p_employee_id and r.status in ('running', 'waiting')) then
    raise exception 'Bu kişi için bu akış zaten sürüyor' using errcode = '23505';
  end if;
  return private.flow_start(p_flow_id, p_employee_id, (select auth.uid()), '{}');
end
$$;
create function public.start_flow_for(p_flow_id uuid, p_employee_id uuid)
returns uuid language sql security invoker set search_path = ''
as $$ select private.start_flow_for(p_flow_id, p_employee_id) $$;

------------------------------------------------------------------------------
-- A run nobody asked for stays out of its subject's sight.
------------------------------------------------------------------------------
create or replace function private.notify_employee(p_tenant uuid, p_employee uuid, p_kind text, p_run uuid,
  p_data jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, run_id, data)
  select p_tenant, p_employee, p_kind, case when h.hidden then null else p_run end,
    case when h.hidden then coalesce(p_data, '{}') - 'own' else coalesce(p_data, '{}') end || case when h.hidden then '{}'::jsonb else jsonb_build_object('flow_name', f.name,
      'subject_name', nullif(btrim(coalesce(s.first_name || ' ' || s.last_name, '')), '')) end
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  cross join lateral (select r.trigger <> 'form' and p_employee is not distinct from r.subject_employee_id as hidden) h
  where r.id = p_run and p_employee is not null and (not h.hidden or p_kind = 'flow_message')
$$;

create or replace function private.my_requests(p_tenant_id uuid)
returns table (id uuid, flow_name text, status text, outcome text, started_at timestamptz, ended_at timestamptz,
  can_withdraw boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, f.name, r.status, r.outcome, r.started_at, r.ended_at,
    coalesce(r.started_by = (select auth.uid()) and me.status <> 'left' and private.withdraw_problem(r) is null, false)
  from public.flow_runs r
  join public.employees me on me.id = r.subject_employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  where r.tenant_id = p_tenant_id and r.trigger = 'form'
  order by r.started_at desc
  limit 100
$$;

create or replace function private.request_timeline(p_run_id uuid)
returns table (at timestamptz, kind text, actor_name text, detail jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
begin
  select r.* into v_run from public.flow_runs r
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  where r.id = p_run_id;
  -- coalesce: a null in the or-chain must mean "no", never skip the check
  if v_run.id is null or not coalesce(
    (private.has_permission(v_run.tenant_id, 'flows.view')
      and (private.support_session_id(v_run.tenant_id) is null or not private.support_hides_run(v_run.id)))
    or (v_run.trigger = 'form' and private.is_my_employee(v_run.subject_employee_id))
    or v_run.started_by = (select auth.uid())
    or exists (select 1 from public.flow_approvals a
      where a.run_id = v_run.id and private.is_my_employee(a.approver_employee_id)), false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select ev.at, ev.kind, ev.actor_name, ev.detail
  from (
    select v_run.started_at as at, 'started'::text as kind,
      (select nullif(btrim(e.first_name || ' ' || e.last_name), '') from public.employees e
        where e.tenant_id = v_run.tenant_id and case v_run.trigger when 'form' then e.id = v_run.subject_employee_id
          else e.user_id = v_run.started_by end) as actor_name,
      jsonb_build_object('trigger', v_run.trigger) as detail
    union all
    select s.at, case when jsonb_array_length(coalesce(s.output -> 'violations', '[]')) = 0 then 'rules_passed' else 'rules_failed' end,
      null, jsonb_build_object('violations', private.violations_with_rule(v_run, s.node_id, s.output -> 'violations'))
    from public.flow_run_steps s where s.run_id = v_run.id and s.node_type = 'rules'
    union all
    select x.created_at, 'exception_offered', null, jsonb_build_object('due_at', x.due_at)
    from public.flow_exceptions x where x.run_id = v_run.id
    union all
    select x.decided_at, 'exception_' || x.status, null, '{}'::jsonb
    from public.flow_exceptions x where x.run_id = v_run.id and x.status in ('requested', 'declined', 'expired') and x.decided_at is not null
    union all
    select a.created_at, 'approval_requested',
      nullif(btrim(e.first_name || ' ' || e.last_name), ''), jsonb_build_object('level', a.level)
    from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id where a.run_id = v_run.id
    union all
    select a.decided_at, 'approval_' || a.status, nullif(btrim(e.first_name || ' ' || e.last_name), ''),
      jsonb_build_object('auto', a.auto)
    from public.flow_approvals a join public.employees e on e.id = a.approver_employee_id
    where a.run_id = v_run.id and a.status in ('approved', 'rejected', 'escalated') and a.decided_at is not null
    union all
    select v_run.ended_at, 'finished', null, jsonb_build_object('status', v_run.status, 'outcome', v_run.outcome)
    where v_run.ended_at is not null
  ) ev
  -- A request often runs its first steps in one transaction (same time): the rank keeps the story in order.
  order by ev.at, case
    when ev.kind = 'started' then 0
    when ev.kind in ('rules_passed', 'rules_failed') then 1
    when ev.kind = 'exception_offered' then 2
    when ev.kind = 'approval_requested' then 3
    when ev.kind = 'finished' then 9
    else 5 end;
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
  if v_ver.id is null or v_form is null
    or not private.tenant_has_feature(p_tenant_id, private.flow_feature(p_flow_id)) then
    raise exception 'Bu talep şu an açılamıyor' using errcode = '22023';
  end if;
  if (select count(*) from public.flow_runs r
    where r.tenant_id = p_tenant_id and r.started_by = (select auth.uid()) and r.trigger = 'form' and r.started_at > now() - interval '1 hour')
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

create or replace function public.create_employee(p_employee jsonb, p_personal jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
  -- An Excel import is not a wave of new hires (flow triggers).
  if p_employee ? 'imported' then
    perform set_config('motivera.import', '1', true);
  end if;
  insert into public.employees (position_id, location_id, manager_employee_id, deputy_employee_id,
    employee_no, first_name, last_name, title, work_email, extension, hire_date, group_seniority_date,
    contract_type, contract_end_date, probation_end_date, work_mode, status, driving_licences,
    licence_expiry_date, osh_training_date, education_level, salary_band_id, cost_center_id, custom)
  select e.position_id, e.location_id, e.manager_employee_id, e.deputy_employee_id,
    btrim(e.employee_no), btrim(e.first_name), btrim(e.last_name), e.title, e.work_email, e.extension,
    e.hire_date, e.group_seniority_date, e.contract_type, e.contract_end_date, e.probation_end_date,
    e.work_mode, coalesce(e.status, 'active'), e.driving_licences, e.licence_expiry_date,
    e.osh_training_date, e.education_level, e.salary_band_id, e.cost_center_id, coalesce(e.custom, '{}')
  from jsonb_populate_record(null::public.employees, p_employee) e
  returning id into new_id;

  insert into public.employee_personal (employee_id, mobile_phone, personal_email, birth_date, gender,
    nationality, marital_status, children_count, address, city, district, neighborhood, sgk_no, retired,
    military_status, school, school_department, emergency_name, emergency_relation, emergency_phone, custom)
  select new_id, p.mobile_phone, p.personal_email, p.birth_date, p.gender, p.nationality,
    p.marital_status, p.children_count, p.address, p.city, p.district, p.neighborhood, p.sgk_no, p.retired,
    p.military_status, p.school, p.school_department, p.emergency_name, p.emergency_relation, p.emergency_phone,
    coalesce(p.custom, '{}')
  from jsonb_populate_record(null::public.employee_personal, p_personal) p;

  return new_id;
end
$$;

create index security_blocks_created_by on private.security_blocks (created_by);
create index security_blocks_lifted_by on private.security_blocks (lifted_by);

revoke all on function private.set_run_trigger(), private.flow_trigger_check(jsonb), private.flow_validate(jsonb),
  private.queue_flow_starts(), private.queue_date_flow_starts(date), private.flow_start_tick(int),
  private.start_flow_for(uuid, uuid), public.start_flow_for(uuid, uuid) from public, anon, authenticated;
grant execute on function private.start_flow_for(uuid, uuid), public.start_flow_for(uuid, uuid) to authenticated;
