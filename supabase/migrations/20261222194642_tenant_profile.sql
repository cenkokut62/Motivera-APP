-- Firm profile (doc §3, §14.2): company details, logo, and changing the panel address (slug).
-- * tenant_profiles holds one row per firm, made at signup. Panel users of the firm and HQ (hq.tenants.view) read it,
--   settings.edit writes it. HQ never writes. Members without panel.access (mobile only) read the logo file, nothing else.
-- * tax_no takes the 10-digit VKN only. A sole trader's tax number may be their TCKN, which this project keeps
--   encrypted, so it does not belong here.
-- * Only the owner changes the address. The old one leads to the new one for a year (panel only, for people who may
--   open that panel) and nobody else can take it meanwhile. A firm holds at most three old addresses at a time.
-- * Logos are private files under the firm's id; no SVG, since it can carry scripts.

create table public.tenant_profiles (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  logo_path text,
  about text check (length(about) <= 500),
  sector text check (length(sector) <= 40),
  founded_year smallint check (founded_year between 1800 and 2100),
  website text check (website ~ '^https?://[^[:space:]]+$' and length(website) <= 200),
  legal_name text check (length(btrim(legal_name)) between 2 and 250),
  company_type text check (company_type in
    ('joint_stock', 'limited', 'sole', 'partnership', 'cooperative', 'nonprofit', 'public', 'branch', 'other')),
  tax_office text check (length(tax_office) <= 100),
  tax_no text check (tax_no ~ '^[0-9]{10}$'),
  mersis_no text check (mersis_no ~ '^[0-9]{16}$'),
  trade_registry_office text check (length(trade_registry_office) <= 100),
  trade_registry_no text check (length(trade_registry_no) <= 30),
  kep_address text check (kep_address ~ '^[^@[:space:]]+@[^@[:space:]]+$' and length(kep_address) <= 254),
  phone text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (email ~ '^[^@[:space:]]+@[^@[:space:]]+$' and length(email) <= 254),
  address text check (length(address) <= 300),
  province text check (length(province) <= 40),
  district text check (length(district) <= 60),
  postal_code text check (postal_code ~ '^[0-9]{5}$'),
  sgk_workplace_no text check (sgk_workplace_no ~ '^[0-9]{26}$'),
  nace_code text check (nace_code ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{2}$'),
  hazard_class text check (hazard_class in ('low', 'medium', 'high')),
  updated_at timestamptz not null default now(),
  constraint tenant_profiles_logo_path check (
    logo_path ~ ('^' || tenant_id::text || '/[0-9a-f-]{36}\.(webp|png)$'))
);

create table public.tenant_old_slugs (
  slug text primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  retired_at timestamptz not null default now(),
  redirects_until timestamptz not null default now() + interval '1 year'
);
create index tenant_old_slugs_tenant on public.tenant_old_slugs (tenant_id);

alter table public.tenant_profiles enable row level security;
alter table public.tenant_old_slugs enable row level security;
revoke all on public.tenant_profiles, public.tenant_old_slugs from anon, authenticated;
grant all on public.tenant_profiles, public.tenant_old_slugs to service_role;
grant select on public.tenant_profiles, public.tenant_old_slugs to authenticated;
grant update (logo_path, about, sector, founded_year, website, legal_name, company_type, tax_office, tax_no, mersis_no,
  trade_registry_office, trade_registry_no, kep_address, phone, email, address, province, district, postal_code,
  sgk_workplace_no, nace_code, hazard_class) on public.tenant_profiles to authenticated;
create policy tenant_profiles_read on public.tenant_profiles for select to authenticated
  using ((select private.hq_has_permission('hq.tenants.view')) or private.has_permission(tenant_id, 'panel.access'));
create policy tenant_profiles_edit on public.tenant_profiles for update to authenticated
  using (private.has_permission(tenant_id, 'settings.edit'))
  with check (private.has_permission(tenant_id, 'settings.edit'));
create policy tenant_old_slugs_read on public.tenant_old_slugs for select to authenticated
  using ((select private.hq_has_permission('hq.tenants.view')) or private.has_permission(tenant_id, 'panel.access'));

-- Every firm has a row: made with the firm, sector copied from the signup form when it arrives.
create function private.create_tenant_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.tenant_profiles (tenant_id) values (new.id);
  return null;
end
$$;
create trigger create_tenant_profile after insert on public.tenants
  for each row execute function private.create_tenant_profile();
create function private.copy_signup_sector()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tenant_profiles set sector = new.sector where tenant_id = new.tenant_id and sector is null;
  return null;
end
$$;
create trigger copy_signup_sector after insert on public.tenant_signups
  for each row execute function private.copy_signup_sector();
insert into public.tenant_profiles (tenant_id, sector)
select t.id, s.sector from public.tenants t left join public.tenant_signups s on s.tenant_id = t.id
where t.status <> 'anonymized';

create trigger audit_tenant_profiles after insert or update or delete on public.tenant_profiles
  for each row execute function private.write_audit_log_redacted();

create function private.touch_tenant_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;
create trigger touch_tenant_profile before update on public.tenant_profiles
  for each row execute function private.touch_tenant_profile();

-- Open panels reload the name, the logo and the address at once.
create function private.notify_tenant_logo_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('table', 'tenant_profiles'), 'changed', 'tenant:' || new.tenant_id || ':access', true);
  return null;
end
$$;
create trigger notify_tenant_logo_change after update of logo_path on public.tenant_profiles
  for each row when (old.logo_path is distinct from new.logo_path) execute function private.notify_tenant_logo_change();
create trigger notify_tenant_identity_change after update of name, slug on public.tenants
  for each row when (old.name is distinct from new.name or old.slug is distinct from new.slug)
  execute function private.notify_tenant_status_change();

-- A firm's old address stays its own until the redirect ends. The lock closes the gap between two transactions:
-- one giving an address up, one taking it.
create function private.guard_tenant_slug()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('tenant_slug:' || s, 0))
  from unnest(case when tg_op = 'UPDATE' then array[old.slug, new.slug] else array[new.slug] end) s order by s;
  if exists (select 1 from public.tenant_old_slugs o
    where o.slug = new.slug and o.tenant_id <> new.id and o.redirects_until > now()) then
    raise exception 'slug is held by another tenant' using errcode = '23505';
  end if;
  return new;
end
$$;
create trigger guard_tenant_slug_insert before insert on public.tenants
  for each row execute function private.guard_tenant_slug();
create trigger guard_tenant_slug_update before update of slug on public.tenants
  for each row when (old.slug is distinct from new.slug) execute function private.guard_tenant_slug();

create or replace function public.signup_conflicts(p_slug text, p_phone text, p_email_domain text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when exists (select 1 from public.tenants where slug = p_slug)
      or exists (select 1 from public.tenant_old_slugs where slug = p_slug and redirects_until > now()) then 'slug' end,
    case when exists (select 1 from public.tenant_signups where owner_phone = p_phone) then 'phone' end,
    case when exists (select 1 from public.tenant_signups
                      where email_domain = p_email_domain and not is_personal_email) then 'email_domain' end
  ], null)
$$;

create function private.tenant_slug_available(p_tenant_id uuid, p_slug text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())
      and t.status in ('trial', 'active')) then
    raise exception 'owner required' using errcode = '42501';
  end if;
  return not exists (select 1 from public.tenants t where t.slug = p_slug)
    and not exists (select 1 from public.tenant_old_slugs o
      where o.slug = p_slug and o.tenant_id <> p_tenant_id and o.redirects_until > now());
end
$$;

create function private.change_tenant_slug(p_tenant_id uuid, p_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.tenants;
begin
  select * into t from public.tenants where id = p_tenant_id for update;
  if t.id is null or t.owner_user_id is distinct from (select auth.uid()) or t.status not in ('trial', 'active') then
    raise exception 'owner required' using errcode = '42501';
  end if;
  if p_slug is null or p_slug = t.slug then
    raise exception 'Yeni adres eskisiyle aynı' using errcode = '22023';
  end if;
  if (select count(*) from public.tenant_old_slugs o
      where o.tenant_id = t.id and o.slug <> p_slug and o.redirects_until > now()) >= 3 then
    raise exception 'Aynı anda en çok 3 eski adres yönlendirilir. Birinin süresi dolunca adresi yeniden değiştirebilirsiniz'
      using errcode = '22023';
  end if;
  update public.tenants set slug = p_slug where id = t.id;
  delete from public.tenant_old_slugs where slug = p_slug;
  insert into public.tenant_old_slugs (slug, tenant_id) values (t.slug, t.id)
  on conflict (slug) do update set tenant_id = excluded.tenant_id, retired_at = excluded.retired_at,
    redirects_until = excluded.redirects_until;
end
$$;

-- The current address behind an old one, only for people who may open that panel.
create function private.moved_panel(p_slug text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select t.slug from public.tenant_old_slugs o join public.tenants t on t.id = o.tenant_id
  where o.slug = p_slug and o.redirects_until > now() and private.has_permission(t.id, 'panel.access')
$$;

create function public.tenant_slug_available(p_tenant_id uuid, p_slug text)
returns boolean language sql stable security invoker set search_path = ''
as $$ select private.tenant_slug_available(p_tenant_id, p_slug) $$;
create function public.change_tenant_slug(p_tenant_id uuid, p_slug text)
returns void language sql security invoker set search_path = ''
as $$ select private.change_tenant_slug(p_tenant_id, p_slug) $$;
create function public.moved_panel(p_slug text)
returns text language sql stable security invoker set search_path = ''
as $$ select private.moved_panel(p_slug) $$;

-- The data copy carries the profile. RLS applies here: the owner reads the row, also while the firm is locked.
create or replace function public.export_tenant_data(p_tenant_id uuid, p_sensitive boolean default false)
returns jsonb
language sql
set search_path = ''
set statement_timeout = '120s'
as $$
  select private.export_tenant_data(p_tenant_id, p_sensitive) || jsonb_build_object('tenant_profile',
    (select jsonb_agg(to_jsonb(p) - 'tenant_id' - 'logo_path') from public.tenant_profiles p
      where p.tenant_id = p_tenant_id))
$$;

-- Setup list: the profile is a step.
create or replace function private.setup_state(p_tenant_id uuid)
returns table (step text, done boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select * from (values
    ('profile', exists (select 1 from public.tenant_profiles p
      where p.tenant_id = p_tenant_id and p.legal_name is not null)),
    ('organization', exists (select 1 from public.organizations o where o.tenant_id = p_tenant_id)),
    -- Signup creates "Firma Sahibi"; a second role means the firm made its own.
    ('roles', (select count(*) from public.roles r where r.tenant_id = p_tenant_id) > 1),
    ('employees', exists (
      select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
      where e.tenant_id = p_tenant_id and e.user_id is distinct from t.owner_user_id)),
    ('legal_texts', exists (
      select 1 from public.tenant_legal_texts l
      where l.tenant_id = p_tenant_id and l.kind = 'privacy_notice')),
    ('policies', exists (
      select 1 from public.policy_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published'))
  ) s (step, done)
$$;
create or replace function private.hq_setup_progress()
returns table (tenant_id uuid, done int, total int, hidden_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return query
  select t.id, (select count(*) filter (where s.done) from private.setup_state(t.id) s)::int, 6,
    t.setup_hidden_at
  from public.tenants t;
end
$$;

-- Logo files: "<tenant id>/<random id>.webp"
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', false, 1048576, array['image/webp', 'image/png']);
create policy "members and hq read logos" on storage.objects for select to authenticated
  using (bucket_id = 'logos' and (private.avatar_tenant(name) in (select private.user_tenant_ids())
    or (select private.hq_has_permission('hq.tenants.view'))));
create policy "settings.edit uploads logos" on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and private.has_permission(private.avatar_tenant(name), 'settings.edit'));
create policy "settings.edit removes logos" on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and private.has_permission(private.avatar_tenant(name), 'settings.edit'));

create or replace function public.anonymized_tenant_files()
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.bucket_id, o.name
  from public.tenants t
  join storage.objects o on split_part(o.name, '/', 1) = t.id::text
  where t.status = 'anonymized' and o.bucket_id in ('avatars', 'documents', 'library', 'logos', 'request-files')
  order by o.bucket_id, o.name
  limit 1000
$$;

revoke all on function private.create_tenant_profile(), private.copy_signup_sector(), private.touch_tenant_profile(),
  private.notify_tenant_logo_change(), private.guard_tenant_slug(), private.tenant_slug_available(uuid, text),
  private.change_tenant_slug(uuid, text), private.moved_panel(text), public.tenant_slug_available(uuid, text),
  public.change_tenant_slug(uuid, text), public.moved_panel(text) from public, anon, authenticated;
grant execute on function private.tenant_slug_available(uuid, text), private.change_tenant_slug(uuid, text),
  private.moved_panel(text), public.tenant_slug_available(uuid, text), public.change_tenant_slug(uuid, text),
  public.moved_panel(text) to authenticated;
