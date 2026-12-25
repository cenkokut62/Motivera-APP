-- Demo firms: HQ fills an empty firm with sample people, and turns a flow built in one into a library template.
alter table public.tenants add column is_demo boolean not null default false;

create function private.hq_load_demo_data(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_dep uuid;
  v_pos uuid;
  v_head uuid;
  v_top uuid;
  v_no int := 0;
  r record;
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  perform 1 from public.tenants where id = p_tenant_id and status in ('trial', 'active') for update;
  if not found then
    raise exception 'Firma bulunamadı ya da açık değil' using errcode = '22023';
  end if;
  -- A paying firm is billed by its active people, so made-up ones must never be added to it.
  if exists (select 1 from public.tenant_subscriptions where tenant_id = p_tenant_id)
    or exists (select 1 from private.polar_subscriptions where tenant_id = p_tenant_id) then
    raise exception 'Aboneliği olan firmaya örnek veri yüklenmez' using errcode = '22023';
  end if;
  -- Never beside real records; the owner's own card is always there.
  if exists (select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id is distinct from t.owner_user_id)
    or exists (select 1 from public.departments d join public.organizations o on o.id = d.organization_id
      where o.tenant_id = p_tenant_id) then
    raise exception 'Örnek veri yalnızca boş firmaya yüklenir' using errcode = '22023';
  end if;

  select id into v_org from public.organizations where tenant_id = p_tenant_id order by name limit 1;
  if v_org is null then
    insert into public.organizations (tenant_id, name) values (p_tenant_id, 'Merkez') returning id into v_org;
  end if;

  for r in
    select * from (values
      (1, 'Yönetim', 'Genel Müdür', 'Müdür', array['Kemal Arslan']),
      (2, 'Satış', 'Satış Müdürü', 'Satış Uzmanı', array['Selin Koç', 'Burak Yıldız', 'Zeynep Aydın']),
      (3, 'İnsan Kaynakları', 'İK Müdürü', 'İK Uzmanı', array['Elif Kaya', 'Mert Demir']),
      (4, 'Üretim', 'Üretim Şefi', 'Operatör', array['Hasan Çelik', 'Ayşe Şahin', 'Emre Öztürk', 'Derya Aksoy'])
    ) as t(n, department, head_title, staff_title, people) order by n
  loop
    insert into public.departments (organization_id, name) values (v_org, r.department) returning id into v_dep;
    insert into public.positions (department_id, name, parent_position_id)
    values (v_dep, r.head_title, v_top) returning id into v_head;
    if r.n = 1 then v_top := v_head; end if;
    v_pos := v_head;
    for i in 1 .. array_length(r.people, 1) loop
      if i = 2 then
        insert into public.positions (department_id, name, parent_position_id)
        values (v_dep, r.staff_title, v_head) returning id into v_pos;
      end if;
      v_no := v_no + 1;
      with e as (
        insert into public.employees (position_id, employee_no, first_name, last_name, hire_date, contract_type)
        values (v_pos, 'D' || lpad(v_no::text, 3, '0'), split_part(r.people[i], ' ', 1), split_part(r.people[i], ' ', 2),
          current_date - (v_no * 137), 'indefinite')
        returning id, tenant_id
      )
      -- Not a dialable number, and no account: nothing is ever sent to these people.
      insert into public.employee_personal (employee_id, tenant_id, mobile_phone)
      select e.id, e.tenant_id, '+90000000' || lpad(v_no::text, 4, '0') from e;
    end loop;
  end loop;

  insert into public.assets (tenant_id, tag, name, category) values
    (p_tenant_id, 'DMB-001', 'Dizüstü bilgisayar', 'Bilgisayar'),
    (p_tenant_id, 'DMB-002', 'Cep telefonu', 'Telefon'),
    (p_tenant_id, 'DMB-003', 'Baret ve koruyucu ayakkabı', 'İSG');
  update public.tenants set is_demo = true where id = p_tenant_id;
end
$$;

-- Flows of demo firms only: a customer's own flow never becomes a template.
create function private.hq_demo_flows()
returns table (flow_id uuid, firm text, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.templates.manage') then
    raise exception 'hq.templates.manage required' using errcode = '42501';
  end if;
  return query
  select f.id, t.name, f.name from public.flows f
  join public.tenants t on t.id = f.tenant_id and t.is_demo
  where exists (select 1 from public.flow_versions v where v.flow_id = f.id and v.status = 'published')
  order by t.name, f.name;
end
$$;

create function private.hq_template_from_flow(p_flow_id uuid, p_key text, p_name text, p_summary text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not private.hq_has_permission('hq.templates.manage') then
    raise exception 'hq.templates.manage required' using errcode = '42501';
  end if;
  select v2.definition into v from public.flow_versions v2
  join public.flows f on f.id = v2.flow_id
  join public.tenants t on t.id = f.tenant_id and t.is_demo
  where v2.flow_id = p_flow_id and v2.status = 'published'
  order by v2.version desc limit 1;
  if v is null then
    raise exception 'Demo firmada yayınlanmış akış bulunamadı' using errcode = '22023';
  end if;
  -- Ids of roles, people, fields or sub-flows mean nothing in another firm; webhook addresses stay private.
  if v::text ~* '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' or v::text like '%"webhook"%'
    or v::text like '%custom.%' or v::text ~ '[^"@ ]+@[^"@ ]+\.[a-z]{2,}' or v::text ~ '\+[1-9][0-9]{7,14}' then
    raise exception 'Bu akış role, kişiye, özel alana, web adresine, e-postaya ya da telefona bağlı; şablon olamaz' using errcode = '22023';
  end if;
  insert into public.flow_templates (key, name, summary, definition, sort)
  values (p_key, btrim(p_name), btrim(p_summary), v,
    (select coalesce(max(sort), 0) + 10 from public.flow_templates));
end
$$;

create function public.hq_load_demo_data(p_tenant_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_load_demo_data(p_tenant_id) $$;
create function public.hq_demo_flows()
returns table (flow_id uuid, firm text, name text) language sql security invoker set search_path = ''
as $$ select * from private.hq_demo_flows() $$;
create function public.hq_template_from_flow(p_flow_id uuid, p_key text, p_name text, p_summary text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_template_from_flow(p_flow_id, p_key, p_name, p_summary) $$;

revoke all on function private.hq_load_demo_data(uuid), public.hq_load_demo_data(uuid), private.hq_demo_flows(),
  public.hq_demo_flows(), private.hq_template_from_flow(uuid, text, text, text),
  public.hq_template_from_flow(uuid, text, text, text) from public, anon;
grant execute on function private.hq_load_demo_data(uuid), public.hq_load_demo_data(uuid), private.hq_demo_flows(),
  public.hq_demo_flows(), private.hq_template_from_flow(uuid, text, text, text),
  public.hq_template_from_flow(uuid, text, text, text) to authenticated;
