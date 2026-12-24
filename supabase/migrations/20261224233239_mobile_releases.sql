-- HQ "Mobil uygulama" fills itself (doc §13): builds and store submissions from EAS, remote updates from the publish
-- command, and how often each version asks for its config.
-- * A finished build never changes latest_version: HQ marks a version as live in the store.
-- * The minimum is raised only to a version that is live, and only with a store address to send people to.
-- * Counters are daily totals; no person, device or IP.

create table private.mobile_releases (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('build', 'submit', 'update')),
  platform text not null check (platform in ('ios', 'android')),
  -- Empty for updates, and for a submission whose build is not known.
  version text check (version ~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$'),
  build_number text check (length(build_number) <= 40),
  runtime_version text check (length(runtime_version) <= 128),
  channel text check (length(channel) <= 100),
  profile text check (length(profile) <= 100),
  -- EAS "internal": installed from a link, never in a store.
  distribution text check (length(distribution) <= 40),
  status text not null check (status in ('finished', 'errored', 'canceled')),
  commit text check (commit ~ '^[0-9a-f]{7,64}$'),
  message text check (length(message) <= 500),
  -- EAS build, submission or update group id. One update group may cover both platforms.
  external_id text not null check (length(external_id) between 1 and 100),
  -- What ties a submission to its build: the file of either one, and the build's id on the submission.
  archive_url text check (length(archive_url) <= 2000),
  build_external_id text check (length(build_external_id) <= 100),
  created_at timestamptz not null default now(),
  store_live_at timestamptz,
  unique (external_id, platform),
  check (store_live_at is null or (version is not null and kind <> 'update' and status = 'finished'))
);
create index on private.mobile_releases (platform, created_at desc);
alter table private.mobile_releases enable row level security;
revoke all on private.mobile_releases from public, anon, authenticated, service_role;

-- version and update_id also hold 'unknown' (all values we did not publish, in one row); update_id '' = not sent.
create table private.mobile_config_daily (
  day date not null,
  platform text not null check (platform in ('ios', 'android')),
  version text not null,
  update_id text not null,
  requests bigint not null check (requests > 0),
  primary key (day, platform, version, update_id)
);
alter table private.mobile_config_daily enable row level security;
revoke all on private.mobile_config_daily from public, anon, authenticated, service_role;

alter table public.mobile_app_versions
  add column note text check (length(btrim(note)) between 1 and 200);
-- Changes go through the functions below, which keep the rules.
revoke update on public.mobile_app_versions from authenticated;
revoke update (min_version, latest_version, store_url) on public.mobile_app_versions from authenticated;
drop policy "hq.mobile.manage changes mobile versions" on public.mobile_app_versions;

create trigger audit_mobile_app_versions after update on public.mobile_app_versions
  for each row execute function private.write_audit_log();
create trigger audit_mobile_releases after update of store_live_at on private.mobile_releases
  for each row execute function private.write_audit_log();

------------------------------------------------------------------------------
-- For the BFF
------------------------------------------------------------------------------
-- True when the row is new; the same delivery twice keeps the first one.
create function public.record_mobile_release(p jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  r private.mobile_releases;
begin
  insert into private.mobile_releases (kind, platform, version, build_number, runtime_version, channel, profile,
    distribution, status, commit, message, external_id, archive_url, build_external_id, created_at)
  values (p ->> 'kind', p ->> 'platform', p ->> 'version', p ->> 'build_number', p ->> 'runtime_version', p ->> 'channel',
    p ->> 'profile', p ->> 'distribution', p ->> 'status', p ->> 'commit', p ->> 'message', p ->> 'external_id',
    p ->> 'archive_url', p ->> 'build_external_id', coalesce((p ->> 'created_at')::timestamptz, now()))
  on conflict (external_id, platform) do nothing
  returning * into r;
  if r.id is null then
    return false;
  end if;
  -- Either one can arrive first.
  if r.kind in ('build', 'submit') then
    update private.mobile_releases s set version = b.version, build_number = b.build_number, profile = b.profile,
      channel = b.channel, runtime_version = b.runtime_version, distribution = b.distribution, commit = b.commit
    from private.mobile_releases b
    where s.kind = 'submit' and s.version is null and b.kind = 'build' and b.platform = s.platform
      and r.id in (s.id, b.id)
      and (b.external_id = s.build_external_id or b.archive_url = s.archive_url);
  end if;
  return true;
end
$$;

-- p_rows: [{day, platform, version, update, n}], collected by the BFF for about a minute.
create function public.count_mobile_requests(p_rows jsonb)
returns void
language sql security definer set search_path = ''
as $$
  insert into private.mobile_config_daily as d (day, platform, version, update_id, requests)
  select x.day, x.platform,
    case when exists (select 1 from private.mobile_releases r where r.platform = x.platform and r.version = x.version)
      or exists (select 1 from public.mobile_app_versions v
        where v.platform = x.platform and x.version in (v.min_version, v.latest_version))
      then x.version else 'unknown' end as version,
    case when x.update in ('', 'embedded')
      or exists (select 1 from private.mobile_releases r
        where r.platform = x.platform and r.kind = 'update' and r.external_id = x.update)
      then x.update else 'unknown' end as update_id,
    sum(x.n)
  from jsonb_to_recordset(p_rows) as x (day date, platform text, version text, update text, n bigint)
  group by 1, 2, 3, 4
  order by 1, 2, 3, 4
  on conflict (day, platform, version, update_id) do update set requests = d.requests + excluded.requests
$$;

------------------------------------------------------------------------------
-- For HQ
------------------------------------------------------------------------------
create function private.require_mobile_manage()
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.mobile.manage') then
    raise exception 'hq.mobile.manage required' using errcode = '42501';
  end if;
end
$$;

-- Versions the minimum can be set to, newest first: live in the store, or the one HQ typed as the store version.
create function private.mobile_live_versions(p_platform text)
returns text[]
language sql stable set search_path = ''
as $$
  select coalesce(array_agg(x.v order by string_to_array(x.v, '.')::int[] desc), '{}') from (
    select r.version as v from private.mobile_releases r where r.platform = p_platform and r.store_live_at is not null
    union
    select a.latest_version from public.mobile_app_versions a where a.platform = p_platform and a.latest_version <> '0.0.0'
  ) x
$$;

create function private.hq_mobile()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  -- Seven days with today, in Istanbul.
  v_from date := (now() at time zone 'Europe/Istanbul')::date - 6;
begin
  perform private.require_mobile_manage();
  return (select jsonb_agg(jsonb_build_object(
    'platform', a.platform, 'min', a.min_version, 'latest', a.latest_version, 'store_url', a.store_url, 'note', a.note,
    'updated_at', a.updated_at, 'updated_by', private.support_hq_name(a.updated_by),
    'live_versions', private.mobile_live_versions(a.platform),
    'last_update', (select to_jsonb(u) from (
      select r.created_at, r.message, r.channel from private.mobile_releases r
      -- What people with the store app got; preview updates are only in the list.
      where r.platform = a.platform and r.kind = 'update' and r.status = 'finished' and r.channel = 'production'
      order by r.created_at desc limit 1) u),
    'releases', (select coalesce(jsonb_agg(to_jsonb(l) order by l.created_at desc), '[]') from (
      select r.id, r.kind, r.version, r.build_number, r.channel, r.profile, r.distribution, r.status, r.commit, r.message,
        r.created_at, r.store_live_at
      from private.mobile_releases r where r.platform = a.platform order by r.created_at desc limit 100) l),
    'requests', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
      select d.version, d.update_id as update, sum(d.requests) as n,
        (select r.created_at from private.mobile_releases r
          where r.platform = a.platform and r.kind = 'update' and r.external_id = d.update_id) as update_at
      from private.mobile_config_daily d where d.platform = a.platform and d.day >= v_from
      group by d.version, d.update_id) q)
  ) order by a.platform desc) from public.mobile_app_versions a);
end
$$;

-- "Mağazada yayında": the version people can install now. The note replaces the old one, which was about another version.
create function private.hq_mobile_store_live(p_id uuid, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r private.mobile_releases;
  a public.mobile_app_versions;
begin
  perform private.require_mobile_manage();
  select * into r from private.mobile_releases x where x.id = p_id;
  select * into a from public.mobile_app_versions x where x.platform = r.platform for update;
  if a.platform is null then
    raise exception 'release not found' using errcode = 'P0002';
  end if;
  if r.version is null or r.kind = 'update' or r.status <> 'finished' or r.distribution = 'internal'
    or string_to_array(r.version, '.')::int[] < string_to_array(a.latest_version, '.')::int[] then
    raise exception 'this release cannot be live in the store' using errcode = '22023';
  end if;
  update private.mobile_releases set store_live_at = now() where id = p_id and store_live_at is null;
  update public.mobile_app_versions set latest_version = r.version, note = nullif(btrim(p_note), '')
  where platform = r.platform;
end
$$;

create function private.hq_mobile_min(p_platform text, p_version text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a public.mobile_app_versions;
begin
  perform private.require_mobile_manage();
  select * into a from public.mobile_app_versions x where x.platform = p_platform for update;
  if a.platform is null then
    raise exception 'platform not found' using errcode = 'P0002';
  end if;
  -- 0.0.0 always works: it lets everybody back in.
  if p_version is distinct from '0.0.0' and (a.store_url is null or p_version is null
    or not p_version = any (private.mobile_live_versions(p_platform))) then
    raise exception 'the minimum must be live in the store and the store address set' using errcode = '22023';
  end if;
  update public.mobile_app_versions set min_version = p_version where platform = p_platform;
end
$$;

-- By hand: the store version when no EAS record came, the store address and the note.
create function private.hq_mobile_save(p_platform text, p_latest text, p_store_url text, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  a public.mobile_app_versions;
begin
  perform private.require_mobile_manage();
  select * into a from public.mobile_app_versions x where x.platform = p_platform for update;
  if a.platform is null then
    raise exception 'platform not found' using errcode = 'P0002';
  end if;
  if p_latest !~ '^\d{1,4}\.\d{1,4}\.\d{1,4}$' then
    raise exception 'a version is x.y.z' using errcode = '22023';
  end if;
  if nullif(btrim(p_store_url), '') is null and a.min_version <> '0.0.0' then
    raise exception 'blocked apps need the store address' using errcode = '22023';
  end if;
  update public.mobile_app_versions set latest_version = p_latest, store_url = nullif(btrim(p_store_url), ''),
    note = nullif(btrim(p_note), '') where platform = p_platform;
end
$$;

create function public.hq_mobile() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_mobile() $$;
create function public.hq_mobile_store_live(p_id uuid, p_note text) returns void
language sql security invoker set search_path = '' as $$ select private.hq_mobile_store_live(p_id, p_note) $$;
create function public.hq_mobile_min(p_platform text, p_version text) returns void
language sql security invoker set search_path = '' as $$ select private.hq_mobile_min(p_platform, p_version) $$;
create function public.hq_mobile_save(p_platform text, p_latest text, p_store_url text, p_note text) returns void
language sql security invoker set search_path = '' as $$ select private.hq_mobile_save(p_platform, p_latest, p_store_url, p_note) $$;

revoke all on function public.record_mobile_release(jsonb), public.count_mobile_requests(jsonb),
  private.require_mobile_manage(), private.mobile_live_versions(text),
  private.hq_mobile(), public.hq_mobile(), private.hq_mobile_store_live(uuid, text), public.hq_mobile_store_live(uuid, text),
  private.hq_mobile_min(text, text), public.hq_mobile_min(text, text),
  private.hq_mobile_save(text, text, text, text), public.hq_mobile_save(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_mobile_release(jsonb), public.count_mobile_requests(jsonb) to service_role;
grant execute on function private.hq_mobile(), public.hq_mobile(), private.hq_mobile_store_live(uuid, text),
  public.hq_mobile_store_live(uuid, text), private.hq_mobile_min(text, text), public.hq_mobile_min(text, text),
  private.hq_mobile_save(text, text, text, text), public.hq_mobile_save(text, text, text, text) to authenticated;
