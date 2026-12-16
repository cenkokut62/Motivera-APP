-- Personnel privacy notice and special-data consent text (PR 2.4e, doc §17).
-- The firm is the data controller, so the texts are the firm's: HR publishes versions from a
-- Motivera template; the employee accepts the latest privacy notice on first mobile sign-in.

create table public.tenant_legal_texts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  kind text not null check (kind in ('privacy_notice', 'special_consent')),
  version int not null check (version > 0),
  body text not null check (length(btrim(body)) between 50 and 50000),
  published_at timestamptz not null default now(),
  published_by uuid,
  unique (tenant_id, kind, version)
);
alter table public.tenant_legal_texts enable row level security;
revoke all on public.tenant_legal_texts from anon, authenticated;
grant select on public.tenant_legal_texts to authenticated;

-- Published versions never change: new text, new version (insert through publish_legal_text only).
create policy tenant_legal_texts_select on public.tenant_legal_texts for select to authenticated
using (private.has_permission(tenant_id, 'settings.edit')
  or exists (select 1 from public.employees e
    where e.tenant_id = tenant_legal_texts.tenant_id and e.user_id = (select auth.uid())
      and e.status <> 'left'));

create function public.publish_legal_text(p_tenant_id uuid, p_kind text, p_body text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_version int;
begin
  if not private.has_permission(p_tenant_id, 'settings.edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_tenant_id::text || p_kind));
  select coalesce(max(version), 0) + 1 into v_version from public.tenant_legal_texts
  where tenant_id = p_tenant_id and kind = p_kind;
  insert into public.tenant_legal_texts (tenant_id, kind, version, body, published_by)
  values (p_tenant_id, p_kind, v_version, btrim(p_body), (select auth.uid()));
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'insert', 'tenant_legal_texts', p_kind,
    jsonb_build_object('version', v_version));
  return v_version;
end
$$;

-- Acceptance of a privacy notice version: one live row per employee; an older version's row
-- is closed (withdrawn_at) and stays as history.
alter table public.employee_consents drop constraint employee_consents_kind_check;
alter table public.employee_consents
  add constraint employee_consents_kind_check check (kind in ('special_data', 'privacy_notice'));

create function public.accept_privacy_notice(p_tenant_id uuid, p_version int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp uuid := (select e.id from public.employees e
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left');
begin
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_version is distinct from (select max(version) from public.tenant_legal_texts
      where tenant_id = p_tenant_id and kind = 'privacy_notice') then
    raise exception 'Aydınlatma metninin güncel sürümü onaylanmalı.' using errcode = '22023';
  end if;
  if exists (select 1 from public.employee_consents where employee_id = v_emp
      and kind = 'privacy_notice' and withdrawn_at is null and version = p_version::text) then
    return;
  end if;
  update public.employee_consents set withdrawn_at = now(), withdrawn_by = (select auth.uid())
  where employee_id = v_emp and kind = 'privacy_notice' and withdrawn_at is null;
  insert into public.employee_consents (tenant_id, employee_id, kind, version, source, given_at, recorded_by)
  values (p_tenant_id, v_emp, 'privacy_notice', p_version::text, 'mobile', now(), (select auth.uid()));
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'insert', 'employee_consents', v_emp::text,
    jsonb_build_object('kind', 'privacy_notice', 'version', p_version));
end
$$;

revoke all on function public.publish_legal_text(uuid, text, text), public.accept_privacy_notice(uuid, int)
  from public, anon;
grant execute on function public.publish_legal_text(uuid, text, text), public.accept_privacy_notice(uuid, int)
  to authenticated;
