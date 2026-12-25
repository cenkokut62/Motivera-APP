-- Dated history of organization, department, team and position (doc §4). One row per person and start date;
-- names are copied so renaming or deleting a position never rewrites the past. Triggers write it, so every
-- path (card, import, org editor, flow step) is covered. Effective date is today; the start date can be
-- corrected afterwards. Future-dated transfers are not supported.

create table public.employee_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid not null,
  valid_from date not null,
  -- True: the situation when recording began, not the day it started.
  baseline boolean not null default false,
  -- Ids are kept without foreign keys: history must not block deleting a unit.
  organization_id uuid not null,
  department_id uuid not null,
  team_id uuid,
  position_id uuid not null,
  organization_name text not null,
  department_name text not null,
  team_name text,
  position_name text not null,
  unique (employee_id, valid_from),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index employee_history_tenant on public.employee_history (tenant_id);
alter table public.employee_history enable row level security;
revoke all on public.employee_history from anon, authenticated;
grant select on public.employee_history to authenticated;
create policy "employees.view reads history" on public.employee_history for select to authenticated
  using (private.has_permission(tenant_id, 'employees.view') or private.scoped_access(employee_id, 'employees.view'));

create function private.record_history(p_employee_id uuid, p_from date, p_baseline boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n public.employee_history;
  prev public.employee_history;
begin
  select gen_random_uuid(), e.tenant_id, e.id, greatest(p_from, e.hire_date), p_baseline,
    e.organization_id, pos.department_id, pos.team_id, pos.id, o.name, d.name, t.name, pos.name
  into n
  from public.employees e
  join public.positions pos on pos.id = e.position_id
  join public.organizations o on o.id = e.organization_id
  join public.departments d on d.id = pos.department_id
  left join public.teams t on t.id = pos.team_id
  where e.id = p_employee_id;
  if n.id is null then
    return;
  end if;
  select * into prev from public.employee_history
  where employee_id = p_employee_id and valid_from < n.valid_from
  order by valid_from desc limit 1;
  -- Moved and moved back on the same day: nothing changed.
  if prev.id is not null and (prev.organization_id, prev.department_id, prev.team_id, prev.position_id)
      is not distinct from (n.organization_id, n.department_id, n.team_id, n.position_id) then
    delete from public.employee_history where employee_id = p_employee_id and valid_from = n.valid_from;
    return;
  end if;
  insert into public.employee_history values (n.*)
  on conflict (employee_id, valid_from) do update set organization_id = excluded.organization_id,
    department_id = excluded.department_id, team_id = excluded.team_id, position_id = excluded.position_id,
    organization_name = excluded.organization_name, department_name = excluded.department_name,
    team_name = excluded.team_name, position_name = excluded.position_name;
end
$$;

create function private.history_on_employee()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.record_history(new.id, new.hire_date, false);
    return null;
  end if;
  -- A corrected hire date moves the first row with it.
  if new.hire_date is distinct from old.hire_date then
    update public.employee_history h set valid_from = new.hire_date
    where h.employee_id = new.id and h.valid_from = old.hire_date and not h.baseline
      and not exists (select 1 from public.employee_history x
        where x.employee_id = new.id and x.id <> h.id and x.valid_from <= new.hire_date);
  end if;
  if (new.position_id, new.organization_id) is distinct from (old.position_id, old.organization_id) then
    perform private.record_history(new.id, (now() at time zone 'Europe/Istanbul')::date, false);
  end if;
  return null;
end
$$;
create trigger history_on_employee after insert or update of position_id, organization_id, hire_date
  on public.employees for each row execute function private.history_on_employee();

-- The org editor moves a position: everyone in it moved too.
create function private.history_on_position()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.record_history(e.id, (now() at time zone 'Europe/Istanbul')::date, false)
  from public.employees e where e.position_id = new.id and e.status <> 'left';
  return null;
end
$$;
create trigger history_on_position after update of department_id, team_id, organization_id on public.positions
  for each row when ((old.department_id, old.team_id, old.organization_id)
    is distinct from (new.department_id, new.team_id, new.organization_id))
  execute function private.history_on_position();

create function private.set_history_date(p_id uuid, p_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  h public.employee_history;
  v_hired date;
begin
  select * into h from public.employee_history where id = p_id for update;
  if h.id is null or not private.can_on_employee(h.employee_id, 'employees.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select hire_date into v_hired from public.employees where id = h.employee_id;
  if p_date is null or p_date < v_hired
      or p_date > greatest(v_hired, (now() at time zone 'Europe/Istanbul')::date) then
    raise exception 'Tarih işe giriş ile bugün arasında olmalı' using errcode = '22023';
  end if;
  -- The order of the rows stays as it happened.
  if exists (select 1 from public.employee_history x where x.employee_id = h.employee_id and x.id <> h.id
      and (x.valid_from < h.valid_from and x.valid_from >= p_date
        or x.valid_from > h.valid_from and x.valid_from <= p_date)) then
    raise exception 'Tarih önceki kayıttan sonra, sonraki kayıttan önce olmalı' using errcode = '22023';
  end if;
  update public.employee_history set valid_from = p_date, baseline = false where id = h.id;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, old_data, new_data)
  values (h.tenant_id, (select auth.uid()), 'update', 'employee_history', h.employee_id::text,
    jsonb_build_object('valid_from', h.valid_from), jsonb_build_object('valid_from', p_date));
end
$$;
create function public.set_history_date(p_id uuid, p_date date)
returns void
language sql security invoker set search_path = ''
as $$ select private.set_history_date(p_id, p_date) $$;
revoke all on function private.record_history(uuid, date, boolean), private.history_on_employee(),
  private.history_on_position(), private.set_history_date(uuid, date), public.set_history_date(uuid, date)
  from public, anon, authenticated;
grant execute on function private.set_history_date(uuid, date), public.set_history_date(uuid, date) to authenticated;

-- Existing staff: today's situation, marked as the baseline (we do not know since when).
select private.record_history(e.id, (now() at time zone 'Europe/Istanbul')::date, true) from public.employees e;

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
    'history', (select jsonb_agg(jsonb_build_object('employee_no', pn.no, 'name', pn.name,
        'valid_from', h.valid_from, 'organization', h.organization_name, 'department', h.department_name,
        'team', h.team_name, 'position', h.position_name) order by pn.no, h.valid_from)
      from public.employee_history h join person pn on pn.id = h.employee_id),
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
