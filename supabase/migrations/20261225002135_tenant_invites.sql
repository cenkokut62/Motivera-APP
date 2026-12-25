-- HQ opens a firm by inviting its owner (doc §18, decision 2026-12-25). The firm and its 14-day trial start when the
-- owner accepts; until then only the invite exists.
-- * Whoever holds the token gets an account with a confirmed address. It is made in the BFF and leaves only by e-mail;
--   no function open to clients takes or returns it, or its hash.
-- * An open invite keeps its panel address: signup and address changes see it as taken.

create table private.tenant_invites (
  id uuid primary key default gen_random_uuid(),
  company_name text not null check (length(btrim(company_name)) between 2 and 200),
  slug text not null unique,
  owner_name text not null check (length(btrim(owner_name)) between 2 and 100),
  owner_email text not null unique check (owner_email = lower(btrim(owner_email))),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index tenant_invites_created_by on private.tenant_invites (created_by);
alter table private.tenant_invites enable row level security;
revoke all on private.tenant_invites from public, anon, authenticated, service_role;

create function private.slug_invited(p_slug text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.tenant_invites i where i.slug = p_slug and i.expires_at > now())
$$;

create or replace function private.guard_tenant_slug()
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
  if private.slug_invited(new.slug) then
    raise exception 'slug is held by an invite' using errcode = '23505';
  end if;
  return new;
end
$$;

create or replace function public.signup_conflicts(p_slug text, p_phone text, p_email_domain text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select array_remove(array[
    case when exists (select 1 from public.tenants where slug = p_slug)
      or exists (select 1 from public.tenant_old_slugs where slug = p_slug and redirects_until > now())
      or private.slug_invited(p_slug) then 'slug' end,
    case when exists (select 1 from public.tenant_signups where owner_phone = p_phone) then 'phone' end,
    case when exists (select 1 from public.tenant_signups
                      where email_domain = p_email_domain and not is_personal_email) then 'email_domain' end
  ], null)
$$;

create or replace function private.tenant_slug_available(p_tenant_id uuid, p_slug text)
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
      where o.slug = p_slug and o.tenant_id <> p_tenant_id and o.redirects_until > now())
    and not private.slug_invited(p_slug);
end
$$;

-- The audit row carries no name, address or hash: an invite leaves nothing behind once it is gone.
create function private.log_tenant_invite(p_actor uuid, p_action text, p_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (null, p_actor, p_action, 'tenant_invites', p_id::text)
$$;

------------------------------------------------------------------------------
-- BFF only (service_role). It has checked hq.tenants.manage of the actor.
------------------------------------------------------------------------------

-- {id} or {error: 'slug' | 'invited'}.
create function public.create_tenant_invite(p_actor uuid, p_company_name text, p_slug text, p_owner_name text,
  p_owner_email text, p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  -- The lock of guard_tenant_slug: a signup and an invite cannot take one address together.
  perform pg_advisory_xact_lock(hashtextextended('tenant_slug:' || p_slug, 0));
  delete from private.tenant_invites i
  where i.expires_at <= now() and (i.slug = p_slug or i.owner_email = lower(btrim(p_owner_email)));
  if 'slug' = any (public.signup_conflicts(p_slug, '', '')) then
    return jsonb_build_object('error', 'slug');
  end if;
  insert into private.tenant_invites (company_name, slug, owner_name, owner_email, token_hash, created_by)
  values (btrim(p_company_name), p_slug, btrim(p_owner_name), lower(btrim(p_owner_email)), p_token_hash, p_actor)
  on conflict (owner_email) do nothing
  returning id into v_id;
  if v_id is null then
    return jsonb_build_object('error', 'invited');
  end if;
  perform private.log_tenant_invite(p_actor, 'insert', v_id);
  return jsonb_build_object('id', v_id);
end
$$;

-- A new link for another 7 days; the old one stops working. {company_name, owner_name, owner_email}, {error: 'slug'}
-- when the address went to someone else after the invite ran out, or null when the invite is gone.
create function public.renew_tenant_invite(p_actor uuid, p_id uuid, p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  i private.tenant_invites;
begin
  select * into i from private.tenant_invites where id = p_id for update;
  if i.id is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tenant_slug:' || i.slug, 0));
  if i.expires_at <= now() and 'slug' = any (public.signup_conflicts(i.slug, '', '')) then
    return jsonb_build_object('error', 'slug');
  end if;
  update private.tenant_invites set token_hash = p_token_hash, expires_at = now() + interval '7 days' where id = p_id;
  perform private.log_tenant_invite(p_actor, 'update', p_id);
  return jsonb_build_object('company_name', i.company_name, 'owner_name', i.owner_name, 'owner_email', i.owner_email);
end
$$;

-- What the invite page shows. No row: wrong, used, cancelled or expired.
create function public.tenant_invite(p_token_hash text)
returns table (company_name text, slug text, owner_name text, owner_email text, has_account boolean, has_phone boolean)
language sql stable security definer set search_path = ''
as $$
  select i.company_name, i.slug, i.owner_name, i.owner_email, u.id is not null, coalesce(u.phone, '') <> ''
  from private.tenant_invites i
  left join auth.users u on lower(u.email) = i.owner_email and not u.is_sso_user
  where i.token_hash = p_token_hash and i.expires_at > now()
$$;

-- Opens the firm and returns its address. Any failure leaves the invite as it was.
create function public.accept_tenant_invite(p_token_hash text, p_user_id uuid, p_phone text, p_email_domain text,
  p_is_personal_email boolean, p_employee_range text, p_sector text, p_title text, p_terms_version text,
  p_marketing_consent boolean)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  i private.tenant_invites;
  v_phone text;
begin
  select * into i from private.tenant_invites where token_hash = p_token_hash and expires_at > now() for update;
  if i.id is null then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  -- An account that has a number keeps it: its owner signs in with it.
  select coalesce('+' || nullif(u.phone, ''), p_phone) into v_phone
  from auth.users u where u.id = p_user_id and lower(u.email) = i.owner_email;
  if not found then
    raise exception 'the invite is for another address' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tenant_slug:' || i.slug, 0));
  -- First, so that guard_tenant_slug lets the address go to this firm.
  delete from private.tenant_invites where id = i.id;
  perform public.create_tenant_signup(p_user_id, i.company_name, i.slug, v_phone, p_email_domain, p_is_personal_email,
    p_employee_range, p_sector, p_title, null, p_terms_version, p_marketing_consent);
  return i.slug;
end
$$;

------------------------------------------------------------------------------
-- HQ screen
------------------------------------------------------------------------------
create function private.hq_tenant_invites()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'company_name', i.company_name, 'slug', i.slug,
      'owner_name', i.owner_name, 'owner_email', i.owner_email, 'created_at', i.created_at, 'expires_at', i.expires_at,
      'by', private.support_hq_name(i.created_by)) order by i.created_at desc), '[]')
    from private.tenant_invites i);
end
$$;

create function private.hq_cancel_tenant_invite(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  delete from private.tenant_invites where id = p_id;
  if found then
    perform private.log_tenant_invite((select auth.uid()), 'delete', p_id);
  end if;
end
$$;

create function public.hq_tenant_invites()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_invites() $$;
create function public.hq_cancel_tenant_invite(p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_cancel_tenant_invite(p_id) $$;

revoke all on function private.slug_invited(text), private.log_tenant_invite(uuid, text, uuid),
  private.hq_tenant_invites(), private.hq_cancel_tenant_invite(uuid), public.hq_tenant_invites(),
  public.hq_cancel_tenant_invite(uuid),
  public.create_tenant_invite(uuid, text, text, text, text, text), public.renew_tenant_invite(uuid, uuid, text),
  public.tenant_invite(text),
  public.accept_tenant_invite(text, uuid, text, text, boolean, text, text, text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function private.hq_tenant_invites(), private.hq_cancel_tenant_invite(uuid),
  public.hq_tenant_invites(), public.hq_cancel_tenant_invite(uuid) to authenticated;
grant execute on function public.create_tenant_invite(uuid, text, text, text, text, text),
  public.renew_tenant_invite(uuid, uuid, text), public.tenant_invite(text),
  public.accept_tenant_invite(text, uuid, text, text, boolean, text, text, text, text, boolean) to service_role;

-- An invite nobody accepted is of no use a month after it ran out (doc §17).
select cron.schedule('expired-tenant-invites', '27 3 * * *',
  $$delete from private.tenant_invites where expires_at < now() - interval '30 days'$$);
