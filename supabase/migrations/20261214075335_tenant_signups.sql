-- Signup record per tenant (decision doc §14.1, §14.4, §17): form answers, consent versions and the
-- trial-abuse keys (owner phone, corporate e-mail domain). Written only by the BFF (service_role).
-- Enum-like answers (sector, title, ...) are validated by the shared zod schema at the BFF boundary.

create table public.tenant_signups (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  owner_phone text not null check (owner_phone ~ '^\+905[0-9]{9}$'),
  email_domain text not null check (email_domain = lower(email_domain) and length(email_domain) between 3 and 253),
  is_personal_email boolean not null,
  employee_range text not null,
  sector text not null,
  title text not null,
  referral_source text,
  terms_version text not null,
  terms_accepted_at timestamptz not null,
  marketing_consent boolean not null,
  marketing_consent_at timestamptz,
  created_at timestamptz not null default now(),
  check (marketing_consent = (marketing_consent_at is not null))
);

-- §14.4: one trial per phone number and per corporate e-mail domain (personal domains are only flagged).
create unique index tenant_signups_owner_phone_key on public.tenant_signups (owner_phone);
create unique index tenant_signups_email_domain_key on public.tenant_signups (email_domain)
  where not is_personal_email;

alter table public.tenant_signups enable row level security;
grant all on public.tenant_signups to service_role;
grant select on public.tenant_signups to authenticated;

-- Only HQ (with 2FA) reads signup records; tenants never see them. No audit trigger: the row holds a phone number.
create policy "hq read signups"
  on public.tenant_signups for select to authenticated
  using ((select private.is_hq()));

-- Which signup fields are already taken: 'slug', 'phone', 'email_domain'. BFF pre-check for friendly errors;
-- the unique constraints above still decide under concurrency.
create function public.signup_conflicts(p_slug text, p_phone text, p_email_domain text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when exists (select 1 from public.tenants where slug = p_slug) then 'slug' end,
    case when exists (select 1 from public.tenant_signups where owner_phone = p_phone) then 'phone' end,
    case when exists (select 1 from public.tenant_signups
                      where email_domain = p_email_domain and not is_personal_email) then 'email_domain' end
  ], null)
$$;

-- Signup in one transaction: tenant + owner membership + starter roles + signup record.
create function public.create_tenant_signup(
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

  return new_tenant_id;
end
$$;

revoke all on function public.signup_conflicts(text, text, text),
  public.create_tenant_signup(uuid, text, text, text, text, boolean, text, text, text, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.signup_conflicts(text, text, text),
  public.create_tenant_signup(uuid, text, text, text, text, boolean, text, text, text, text, text, boolean)
  to service_role;
