-- Supported mobile app versions (doc §2, §13; PR 2.4f). HQ sets the minimum and latest version
-- per platform; the app asks the BFF (GET /v1/mobile/config) on start and blocks below the minimum.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.mobile.manage', 'mobile');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.mobile.manage' from public.hq_roles r where r.name = 'Yönetici';

create table public.mobile_app_versions (
  platform text primary key check (platform in ('ios', 'android')),
  min_version text not null check (min_version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$'),
  latest_version text not null check (latest_version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$'),
  store_url text check (store_url ~ '^https://'),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  check (string_to_array(min_version, '.')::int[] <= string_to_array(latest_version, '.')::int[])
);
-- 0.0.0: nothing is forced until HQ sets a version.
insert into public.mobile_app_versions (platform, min_version, latest_version) values
  ('ios', '0.0.0', '0.0.0'), ('android', '0.0.0', '0.0.0');

alter table public.mobile_app_versions enable row level security;
revoke all on public.mobile_app_versions from anon, authenticated;
grant select, update (min_version, latest_version, store_url) on public.mobile_app_versions
  to authenticated;
grant select on public.mobile_app_versions to service_role;

create policy "hq.mobile.manage reads mobile versions" on public.mobile_app_versions
  for select to authenticated using ((select private.hq_has_permission('hq.mobile.manage')));
create policy "hq.mobile.manage changes mobile versions" on public.mobile_app_versions
  for update to authenticated using ((select private.hq_has_permission('hq.mobile.manage')))
  with check ((select private.hq_has_permission('hq.mobile.manage')));

create function private.stamp_mobile_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end
$$;
create trigger stamp_mobile_version before update on public.mobile_app_versions
  for each row execute function private.stamp_mobile_version();
