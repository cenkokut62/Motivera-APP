-- Announcements from HQ to firms: what is new, improvements, maintenance (doc §18, decisions 2026-12-25).
-- * Everybody who may open the panel of the firm sees them under "Yenilikler"; an important one also stands as a strip
--   on every page until its day. Nothing goes to the mobile app.
-- * Who read what is kept per person, only to stop showing it as new; HQ sees a number, never names.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.announcements.manage', 'announcements');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.announcements.manage' from public.hq_roles r where r.name = 'Yönetici';

create table private.system_announcements (
  id uuid primary key,
  kind text not null check (kind in ('feature', 'improvement', 'maintenance', 'notice')),
  title text not null check (length(btrim(title)) between 1 and 120),
  body text not null check (length(btrim(body)) between 1 and 4000),
  -- Set: the strip shows until then.
  important_until timestamptz,
  -- null: every firm, also later ones.
  tenant_ids uuid[] check (cardinality(tenant_ids) > 0),
  -- null: draft.
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table private.system_announcements enable row level security;
create trigger audit_system_announcements after insert or update or delete on private.system_announcements
  for each row execute function private.write_audit_log();

create table private.system_announcement_reads (
  announcement_id uuid not null references private.system_announcements (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);
create index system_announcement_reads_user on private.system_announcement_reads (user_id);
alter table private.system_announcement_reads enable row level security;

-- Open panels of the firms load their news again (on the topic of access changes, see panel_members).
create function private.tell_announced_firms()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform realtime.send(jsonb_build_object('table', 'system_announcements'), 'changed', 'tenant:' || t.id || ':access', true)
  from public.tenants t
  where t.status <> 'anonymized' and (
    (tg_op <> 'INSERT' and old.published_at is not null and (old.tenant_ids is null or t.id = any (old.tenant_ids)))
    or (tg_op <> 'DELETE' and new.published_at is not null and (new.tenant_ids is null or t.id = any (new.tenant_ids))));
  return null;
end
$$;
create trigger tell_announced_firms after insert or update or delete on private.system_announcements
  for each row execute function private.tell_announced_firms();

create function private.check_hq_announcer()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.announcements.manage') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.announcements.manage and hq.tenants.view required' using errcode = '42501';
  end if;
end
$$;

create function private.hq_system_announcements()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.check_hq_announcer();
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'title', a.title, 'body', a.body,
      'important_until', a.important_until, 'published_at', a.published_at, 'created_at', a.created_at,
      'by', private.support_hq_name(a.created_by),
      -- null means every firm, so chosen ones that are all gone must stay an empty list.
      'firms', case when a.tenant_ids is not null then (
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by t.name), '[]')
        from public.tenants t where t.id = any (a.tenant_ids) and t.status <> 'anonymized') end,
      'readers', (select count(*) from private.system_announcement_reads r where r.announcement_id = a.id))
    order by a.published_at desc nulls first, a.created_at desc), '[]')
    from private.system_announcements a);
end
$$;

-- p_id: made by the browser for a new one, so a retry does not write it twice. Once published it stays published.
create function private.hq_save_system_announcement(p_id uuid, p_kind text, p_title text, p_body text,
  p_important_until timestamptz, p_tenant_ids uuid[], p_publish boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_firms uuid[] := (select array_agg(distinct x) from unnest(p_tenant_ids) x);
begin
  perform private.check_hq_announcer();
  if p_tenant_ids is not null and (v_firms is null or cardinality(v_firms) <>
    (select count(*) from public.tenants t where t.id = any (v_firms) and t.status <> 'anonymized')) then
    raise exception 'unknown firm' using errcode = '22023';
  end if;
  insert into private.system_announcements as a (id, kind, title, body, important_until, tenant_ids, published_at)
  values (p_id, p_kind, btrim(p_title), btrim(p_body), p_important_until, v_firms, case when p_publish then now() end)
  on conflict (id) do update set kind = excluded.kind, title = excluded.title, body = excluded.body,
    important_until = excluded.important_until, tenant_ids = excluded.tenant_ids,
    published_at = coalesce(a.published_at, excluded.published_at);
end
$$;

create function private.hq_delete_system_announcement(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.check_hq_announcer();
  delete from private.system_announcements where id = p_id;
end
$$;

create function private.system_news(p_tenant_id uuid)
returns table (id uuid, kind text, title text, body text, published_at timestamptz, important boolean, seen boolean)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.has_permission(p_tenant_id, 'panel.access') then
    raise exception 'panel.access required' using errcode = '42501';
  end if;
  return query
  select a.id, a.kind, a.title, a.body, a.published_at, coalesce(a.important_until > now(), false),
    -- What came before the firm is history, unless it still matters.
    exists (select 1 from private.system_announcement_reads r where r.announcement_id = a.id and r.user_id = (select auth.uid()))
      or (a.published_at < t.created_at and coalesce(a.important_until <= now(), true))
  from private.system_announcements a
  join public.tenants t on t.id = p_tenant_id
  where a.published_at is not null and (a.tenant_ids is null or p_tenant_id = any (a.tenant_ids))
  order by a.published_at desc
  limit 50;
end
$$;

create function private.read_system_news(p_tenant_id uuid, p_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  -- HQ staff looking at the panel of a firm are not its readers.
  if private.support_session_id(p_tenant_id) is not null then
    return;
  end if;
  insert into private.system_announcement_reads (announcement_id, user_id)
  select n.id, (select auth.uid()) from private.system_news(p_tenant_id) n where n.id = any (p_ids)
  on conflict do nothing;
end
$$;

create function public.hq_system_announcements() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_system_announcements() $$;
create function public.hq_save_system_announcement(p_id uuid, p_kind text, p_title text, p_body text,
  p_important_until timestamptz, p_tenant_ids uuid[], p_publish boolean) returns void
language sql security invoker set search_path = '' as $$
  select private.hq_save_system_announcement(p_id, p_kind, p_title, p_body, p_important_until, p_tenant_ids, p_publish)
$$;
create function public.hq_delete_system_announcement(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_delete_system_announcement(p_id) $$;
create function public.system_news(p_tenant_id uuid)
returns table (id uuid, kind text, title text, body text, published_at timestamptz, important boolean, seen boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.system_news(p_tenant_id) $$;
create function public.read_system_news(p_tenant_id uuid, p_ids uuid[]) returns void
language sql security invoker set search_path = '' as $$ select private.read_system_news(p_tenant_id, p_ids) $$;

revoke all on function private.tell_announced_firms(), private.check_hq_announcer() from public, anon, authenticated;
revoke all on function private.hq_system_announcements(), public.hq_system_announcements(),
  private.hq_save_system_announcement(uuid, text, text, text, timestamptz, uuid[], boolean),
  public.hq_save_system_announcement(uuid, text, text, text, timestamptz, uuid[], boolean),
  private.hq_delete_system_announcement(uuid), public.hq_delete_system_announcement(uuid),
  private.system_news(uuid), public.system_news(uuid),
  private.read_system_news(uuid, uuid[]), public.read_system_news(uuid, uuid[]) from public, anon;
grant execute on function private.hq_system_announcements(), public.hq_system_announcements(),
  private.hq_save_system_announcement(uuid, text, text, text, timestamptz, uuid[], boolean),
  public.hq_save_system_announcement(uuid, text, text, text, timestamptz, uuid[], boolean),
  private.hq_delete_system_announcement(uuid), public.hq_delete_system_announcement(uuid),
  private.system_news(uuid), public.system_news(uuid),
  private.read_system_news(uuid, uuid[]), public.read_system_news(uuid, uuid[]) to authenticated;
