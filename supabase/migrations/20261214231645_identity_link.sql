-- One identity per person (decision 2026-12-15, doc §6): the personnel card is the identity record,
-- a sign-in account hangs off it (employees.user_id). Web panel = panel.access role permission;
-- mobile is for everyone with a card. PR 2.5a: data only. The card-based invite and the rule that
-- every new member must have a card arrive with the new invite flow in PR 2.5b.

------------------------------------------------------------------------------
-- Account link and the unverified hire date of auto-created owner cards
------------------------------------------------------------------------------
alter table public.employees
  add column user_id uuid references auth.users (id) on delete set null,
  -- false only on the owner card created at signup: leave accrual reads hire_date, so the
  -- setup wizard asks the owner to confirm it. Any change of hire_date confirms it.
  add column hire_date_verified boolean not null default true;

-- One card per account in a tenant; the same person may hold cards in several tenants (group companies).
create unique index employees_user_idx on public.employees (tenant_id, user_id);

-- The panel never sets user_id: only the invite and mobile sign-up paths (service_role) link accounts.
-- Table-level INSERT from 2.1a would let a direct insert pick any account, so it becomes column-level.
revoke insert on public.employees from authenticated;
grant insert (position_id, location_id, manager_employee_id, deputy_employee_id, employee_no, first_name,
  last_name, title, work_email, extension, hire_date, group_seniority_date, contract_type, contract_end_date,
  probation_end_date, work_mode, status, leave_date, leave_reason, avatar_path)
  on public.employees to authenticated;
grant update (hire_date_verified) on public.employees to authenticated;

create function private.verify_hire_date()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.hire_date is distinct from old.hire_date then
    new.hire_date_verified := true;
  end if;
  return new;
end
$$;

create trigger employees_verify_hire_date before update of hire_date on public.employees
  for each row execute function private.verify_hire_date();

------------------------------------------------------------------------------
-- Leaving ends access: a person who left keeps the card (history) but loses membership and roles.
------------------------------------------------------------------------------
create function private.end_access_on_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'left' and old.status <> 'left' and new.user_id is not null then
    if exists (select 1 from public.tenants t where t.id = new.tenant_id and t.owner_user_id = new.user_id) then
      raise exception 'Firma sahibi ayrıldı olarak işaretlenemez. Önce sahipliği devredin.'
        using errcode = 'P0001';
    end if;
    delete from public.role_assignments where tenant_id = new.tenant_id and user_id = new.user_id;
    delete from public.tenant_members where tenant_id = new.tenant_id and user_id = new.user_id;
  end if;
  return null;
end
$$;

create trigger employees_end_access_on_leave after update of status on public.employees
  for each row execute function private.end_access_on_leave();

------------------------------------------------------------------------------
-- Owner card: "Yönetim" department, a position named after the signup title, indefinite contract,
-- hire date = signup date (unverified), phone from signup. Reuses the department if it exists.
------------------------------------------------------------------------------
create function private.create_owner_card(p_tenant_id uuid, p_user_id uuid, p_phone text, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  org_id uuid;
  dept_id uuid;
  pos_id uuid;
  emp_id uuid;
  full_name text;
  emp_no text := '1';
begin
  select o.id into org_id from public.organizations o where o.tenant_id = p_tenant_id order by o.created_at limit 1;
  select d.id into dept_id from public.departments d where d.organization_id = org_id and d.name = 'Yönetim';
  if dept_id is null then
    insert into public.departments (organization_id, name) values (org_id, 'Yönetim') returning id into dept_id;
  end if;
  insert into public.positions (department_id, name)
  values (dept_id, case p_title when 'hr' then 'İK' when 'manager' then 'Yönetici' when 'owner' then 'Sahip'
    else 'Firma Yetkilisi' end)
  returning id into pos_id;

  select coalesce(nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1))
  into full_name from auth.users u where u.id = p_user_id;
  if exists (select 1 from public.employees e where e.tenant_id = p_tenant_id and e.employee_no = emp_no) then
    emp_no := 'S-' || left(p_user_id::text, 8);
  end if;

  insert into public.employees (position_id, user_id, employee_no, first_name, last_name, hire_date,
    hire_date_verified, contract_type)
  values (
    pos_id, p_user_id, emp_no,
    left(coalesce(nullif(regexp_replace(full_name, '\s+\S+$', ''), full_name), full_name), 100),
    -- One-word names: the card shows "-" until the owner fixes it.
    left(case when full_name ~ '\s' then substring(full_name from '\S+$') else '-' end, 100),
    current_date, false, 'indefinite'
  )
  returning id into emp_id;
  insert into public.employee_personal (employee_id, mobile_phone) values (emp_id, p_phone);
  return emp_id;
end
$$;

revoke all on function private.verify_hire_date(), private.end_access_on_leave(),
  private.create_owner_card(uuid, uuid, text, text) from public, anon, authenticated;

create or replace function public.create_tenant_signup(
  p_owner_user_id uuid,
  p_company_name text,
  p_slug text,
  p_owner_phone text,
  p_email_domain text,
  p_is_personal_email boolean,
  p_employee_range text,
  p_sector text,
  p_title text,
  p_referral_source text,
  p_terms_version text,
  p_marketing_consent boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_tenant_id uuid;
begin
  new_tenant_id := public.create_tenant_with_owner(p_company_name, p_slug, p_owner_user_id);

  insert into public.tenant_signups (
    tenant_id, owner_phone, email_domain, is_personal_email, employee_range, sector, title,
    referral_source, terms_version, terms_accepted_at, marketing_consent, marketing_consent_at
  ) values (
    new_tenant_id, p_owner_phone, p_email_domain, p_is_personal_email, p_employee_range, p_sector, p_title,
    p_referral_source, p_terms_version, now(), p_marketing_consent,
    case when p_marketing_consent then now() end
  );

  perform private.create_owner_card(new_tenant_id, p_owner_user_id, p_owner_phone, p_title);
  return new_tenant_id;
end
$$;

------------------------------------------------------------------------------
-- Existing data: link members to cards by e-mail (work, then personal; only a single match),
-- then give owners that are still unlinked a card from their signup record. Owners without a
-- signup record (no phone) stay unlinked; the members screen flags them (PR 2.5b).
------------------------------------------------------------------------------
with candidates as (
  select m.tenant_id, m.user_id, e.id as employee_id
  from public.tenant_members m
  join auth.users u on u.id = m.user_id
  join public.employees e on e.tenant_id = m.tenant_id and e.user_id is null
  left join public.employee_personal p on p.employee_id = e.id
  where lower(u.email) = lower(e.work_email) or lower(u.email) = lower(p.personal_email)
),
single as (
  select c.* from candidates c
  where (select count(*) from candidates x where x.tenant_id = c.tenant_id and x.user_id = c.user_id) = 1
    and (select count(*) from candidates x where x.employee_id = c.employee_id) = 1
)
update public.employees e set user_id = s.user_id
from single s where e.id = s.employee_id;

select private.create_owner_card(t.id, t.owner_user_id, s.owner_phone, s.title)
from public.tenants t
join public.tenant_signups s on s.tenant_id = t.id
where t.owner_user_id is not null
  and not exists (select 1 from public.employees e where e.tenant_id = t.id and e.user_id = t.owner_user_id);
