-- Packages (PR 1.6a, doc §15, §18 "Paketler"): per-employee monthly/yearly price and quotas, managed
-- in HQ. Each package is two Polar products (monthly, yearly) with a seat-based price; the BFF
-- creates and updates them, then writes this table with service_role. Clients only read.
-- Prices are in kuruş (TRY minor unit), per seat. Null quota = unlimited.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.plans.manage', 'plans');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.plans.manage' from public.hq_roles r where r.name = 'Yönetici';

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 3 and 50),
  description text check (length(description) <= 500),
  monthly_price integer not null check (monthly_price >= 0),
  yearly_price integer not null check (yearly_price >= 0),
  min_seats integer not null default 1 check (min_seats between 1 and 100000),
  storage_gb integer check (storage_gb >= 0),
  sms_per_month integer check (sms_per_month >= 0),
  voice_minutes_per_month integer check (voice_minutes_per_month >= 0),
  flow_limit integer check (flow_limit >= 0),
  is_active boolean not null default true,
  polar_monthly_product_id text unique,
  polar_yearly_product_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger audit_plans after insert or update or delete on public.plans
  for each row execute function private.write_audit_log();

alter table public.plans enable row level security;
revoke all on public.plans from anon, authenticated;
grant select on public.plans to authenticated;
grant all on public.plans to service_role;

-- Panels list active packages (checkout, PR 1.6b); HQ with hq.plans.manage also sees archived ones.
create policy "read active plans, all with hq.plans.manage"
  on public.plans for select to authenticated
  using (is_active or (select private.hq_has_permission('hq.plans.manage')));
