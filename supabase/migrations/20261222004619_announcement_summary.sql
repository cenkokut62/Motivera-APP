-- my_announcements returns a short plain-text summary (first 140 characters of the body, Markdown marks removed),
-- so a list can show a preview without opening (open_announcement marks the announcement read).

drop function public.my_announcements(uuid);
drop function private.my_announcements(uuid);

create function private.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz,
  acked_at timestamptz, summary text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.title, a.published_at, a.require_ack, a.kind, r.read_at, r.acked_at,
    left(btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      a.body, '\[([^\]]*)\]\([^)]*\)', '\1', 'g'),
      '(^|\n)\s*(#{1,6}|>|-{3,}|[-*]|[0-9]+\.)\s*', '\1', 'g'),
      '(\*\*|~~|\*)', '', 'g'),
      '\s+', ' ', 'g')), 140) as summary
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id
  where r.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  order by a.published_at desc
  limit 100
$$;

create function public.my_announcements(p_tenant_id uuid)
returns table (id uuid, title text, published_at timestamptz, require_ack boolean, kind text, read_at timestamptz,
  acked_at timestamptz, summary text)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_announcements(p_tenant_id) $$;

revoke all on function private.my_announcements(uuid), public.my_announcements(uuid) from public, anon, authenticated;
grant execute on function private.my_announcements(uuid), public.my_announcements(uuid) to authenticated;
