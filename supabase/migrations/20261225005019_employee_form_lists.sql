-- Lists the personnel card picks from, and the firm's probation period (doc §6, decisions 2026-12-25).
-- * reference_items: provinces, districts, neighbourhoods and villages (TurkiyeAPI: TÜİK and PTT data) and universities
--   (YÖK). The card stores the chosen NAME, not a key: an import, an old card or a place the list lacks stays valid.
--   `parent` is "" for a province or university, "İl" for a district, "İl/İlçe" for a neighbourhood.
-- * The API refreshes each source once a month; a failed one is tried again the next day. A list that comes back clearly
--   shorter is refused and the old one stays; HQ "Sistem izleme" shows it.
-- * employee_personal.neighborhood and school_department are new personal fields: also in the owner's data copy and in
--   the list that hides personal flow reads from a support session.
-- * tenants.probation_period: ISO 8601 duration the card adds to the hire date ("P2M", "P45D"); null = not filled in.
--   Labour Law 4857 art. 15: at most two months, four with a collective agreement.

alter table public.tenants add column probation_period text default 'P2M'
  check (probation_period ~ '^P([1-4]M|[1-9][0-9]?D|1[01][0-9]D|120D)$');
grant update (probation_period) on public.tenants to authenticated;

alter table public.employee_personal
  add column neighborhood text check (length(btrim(neighborhood)) between 1 and 100),
  add column school_department text check (length(btrim(school_department)) between 1 and 200);
grant update (neighborhood, school_department) on public.employee_personal to authenticated;

create table public.reference_items (
  list text not null check (list in ('province', 'district', 'neighborhood', 'university')),
  parent text not null default '',
  name text not null check (name = btrim(name) and length(name) between 1 and 100),
  -- Postal code of a neighbourhood, city of a university.
  detail text,
  primary key (list, parent, name)
);
alter table public.reference_items enable row level security;
create policy "signed-in people read the lists" on public.reference_items for select to authenticated using (true);
revoke all on public.reference_items from anon, authenticated;
grant select on public.reference_items to authenticated;
grant all on public.reference_items to service_role;

create table private.reference_sources (
  source text primary key check (source in ('address', 'university')),
  attempted_at timestamptz,
  updated_at timestamptz,
  version text,
  items int not null default 0,
  error text check (error ~ '^[a-z0-9_]{1,40}$')
);
alter table private.reference_sources enable row level security;
insert into private.reference_sources (source) values ('address'), ('university');

create function public.reference_due()
returns table (source text, version text)
language sql stable security definer set search_path = ''
as $$
  select s.source, s.version from private.reference_sources s
  where s.attempted_at is null
    or s.attempted_at < now() - case when s.error is null then interval '30 days' else interval '1 day' end
$$;

/** Replaces the lists of one source: [[list, parent, name, detail], …]. Null items: the source has nothing new. */
create function public.save_reference(p_source text, p_items jsonb, p_version text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  lists constant text[] := case p_source when 'address' then array['province', 'district', 'neighborhood']
    when 'university' then array['university'] end;
  total int;
begin
  perform 1 from private.reference_sources where source = p_source for update;
  if not found then
    raise exception 'unknown source' using errcode = '22023';
  end if;
  if p_items is not null then
    create temp table if not exists new_items (list text, parent text, name text, detail text) on commit drop;
    truncate pg_temp.new_items;
    insert into pg_temp.new_items select i ->> 0, i ->> 1, i ->> 2, i ->> 3 from jsonb_array_elements(p_items) i;
    if exists (select 1 from pg_temp.new_items where list <> all (lists)) or exists (
      select 1 from unnest(lists) l where (select count(*) from pg_temp.new_items n where n.list = l)
        < greatest(1, 0.9 * (select count(*) from public.reference_items r where r.list = l))) then
      raise exception 'list too short' using errcode = '22023';
    end if;
    delete from public.reference_items r where r.list = any (lists)
      and not exists (select 1 from pg_temp.new_items n where (n.list, n.parent, n.name) = (r.list, r.parent, r.name));
    insert into public.reference_items as r (list, parent, name, detail)
      select n.list, n.parent, n.name, n.detail from pg_temp.new_items n
      on conflict (list, parent, name) do update set detail = excluded.detail
        where r.detail is distinct from excluded.detail;
  end if;
  select count(*) into total from public.reference_items where list = any (lists);
  update private.reference_sources set attempted_at = now(), error = null, items = total,
    updated_at = case when p_items is null then updated_at else now() end, version = p_version
    where source = p_source;
  return total;
end
$$;

create function public.reference_failed(p_source text, p_error text)
returns void
language sql security definer set search_path = ''
as $$
  update private.reference_sources set attempted_at = now(),
    error = case when p_error ~ '^[a-z0-9_]{1,40}$' then p_error else 'other' end
  where source = p_source
$$;

revoke all on function public.reference_due(), public.save_reference(text, jsonb, text), public.reference_failed(text, text)
  from public, anon, authenticated;
grant execute on function public.reference_due(), public.save_reference(text, jsonb, text), public.reference_failed(text, text)
  to service_role;

/** Schools up to high school already on the cards the caller may read: MEB publishes no list. */
create function public.school_names(p_tenant_id uuid)
returns setof text
language sql stable security invoker set search_path = ''
as $$
  select distinct p.school from public.employee_personal p join public.employees e on e.id = p.employee_id
  where p.tenant_id = p_tenant_id and p.school is not null
    and e.education_level in ('primary', 'secondary', 'high_school')
  order by 1 limit 500
$$;
revoke all on function public.school_names(uuid) from public, anon;
grant execute on function public.school_names(uuid) to authenticated;

------------------------------------------------------------------------------
-- The new personal fields where the others are listed; hq_system also tells how fresh the lists are
------------------------------------------------------------------------------
create or replace function public.create_employee(p_employee jsonb, p_personal jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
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

create or replace function private.flow_reads_closed(p_definition jsonb)
returns boolean
language sql immutable
set search_path = ''
as $$
  select coalesce(jsonb_path_exists(p_definition,
    '$.nodes.* ? (@.type == "read" && (@.source == "salary" || @.source == "discipline" ||
      @.fields.* like_regex "^(sgk_no|mobile_phone|personal_email|birth_date|gender|nationality|marital_status|children_count|address|city|district|neighborhood|retired|military_status|school|school_department|emergency_.*)$"))'), false)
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

create or replace function private.hq_system()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.system.view') then
    raise exception 'hq.system.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'jobs', (
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'schedule', j.schedule, 'active', j.active,
        'last', r.last, 'failed', coalesce(r.last_status = 'failed', false), 'failures', coalesce(r.failures, 0),
        'late', coalesce(private.job_late(j.schedule, r.last, now()), false)) order by j.jobname), '[]')
      from cron.job j
      left join (
        select d.jobid, max(d.start_time) last,
          (array_agg(d.status order by d.start_time desc nulls last))[1] last_status,
          count(*) filter (where d.status = 'failed' and d.start_time > now() - interval '24 hours') failures
        from cron.job_run_details d group by d.jobid
      ) r on r.jobid = j.jobid),
    -- Never reported counts as late: these two always run.
    'workers', (
      select jsonb_agg(jsonb_build_object('name', w.name, 'schedule', w.schedule, 'last', r.last_run_at,
        'result', r.result, 'late', coalesce(private.job_late(w.schedule, r.last_run_at, now()), true)) order by w.name desc)
      from (values ('outbox', '* * * * *'), ('lifecycle', '0 * * * *')) w (name, schedule)
      left join private.worker_runs r on r.name = w.name),
    'lists', (
      select jsonb_agg(jsonb_build_object('source', s.source, 'checked', s.attempted_at, 'updated', s.updated_at,
        'items', s.items, 'error', s.error) order by s.source)
      from private.reference_sources s),
    'failed_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select o.tenant_id, t.name tenant_name, o.channel, o.template,
          case when o.last_error ~ '^[a-z_]{1,40}$' then o.last_error
            else coalesce('http_' || substring(o.last_error from 'HTTP (\d{3})'), 'other') end code,
          count(*) n, max(o.created_at) at
        from private.outbox o join public.tenants t on t.id = o.tenant_id
        where o.status = 'failed' and o.created_at > now() - interval '7 days'
        group by 1, 2, 3, 4, 5 order by at desc limit 50) x),
    -- As the senders pick them (webhook has none yet): a locked firm's messages wait on purpose, except support e-mails.
    'late_messages', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select o.tenant_id, t.name tenant_name, o.channel, o.template, count(*) n, min(o.next_attempt_at) at
        from private.outbox o join public.tenants t on t.id = o.tenant_id
        where o.status = 'pending' and o.channel <> 'webhook' and o.next_attempt_at < now() - interval '15 minutes'
          and (t.status in ('trial', 'active')
            or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))
        group by 1, 2, 3, 4 order by at limit 50) x),
    'failed_flows', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
        select r.tenant_id, t.name tenant_name, f.name flow, count(*) n, max(r.ended_at) at
        from public.flow_runs r join public.tenants t on t.id = r.tenant_id
        join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where r.status = 'failed' and r.ended_at > now() - interval '7 days'
        group by 1, 2, 3 order by at desc limit 50) x),
    'late_steps', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.at), '[]') from (
        select j.tenant_id, t.name tenant_name, f.name flow, count(*) n, min(j.due_at) at
        from private.flow_jobs j join public.tenants t on t.id = j.tenant_id
        join public.flow_runs r on r.id = j.run_id
        join public.flow_versions v on v.id = r.flow_version_id join public.flows f on f.id = v.flow_id
        where j.done_at is null and j.due_at < now() - interval '15 minutes' and t.status in ('trial', 'active')
        group by 1, 2, 3 order by at limit 50) x),
    'database_bytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o));
end
$$;
