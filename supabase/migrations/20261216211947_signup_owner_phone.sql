-- Signup writes the owner's phone to the auth account inside create_tenant_signup (2026-12-16).
-- PR #70 did it with the Auth admin API (updateUserById) right after signUp, which deleted the
-- e-mail confirmation token: every confirmation link failed with "One-time token not found".
-- A direct update, as set_login_phone does, leaves the token alone. A phone already used by another
-- account fails the whole signup with 23505, which the BFF answers as a conflict.

create or replace function public.create_tenant_signup(p_owner_user_id uuid, p_company_name text, p_slug text,
  p_owner_phone text, p_email_domain text, p_is_personal_email boolean, p_employee_range text, p_sector text,
  p_title text, p_referral_source text, p_terms_version text, p_marketing_consent boolean)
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
  -- The owner signs in on mobile with this number and the signup password, like any card.
  update auth.users set phone = ltrim(p_owner_phone, '+'), phone_confirmed_at = coalesce(phone_confirmed_at, now())
  where id = p_owner_user_id;
  return new_tenant_id;
end
$$;
