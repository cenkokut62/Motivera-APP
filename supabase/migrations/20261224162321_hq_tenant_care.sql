-- HQ follows its customers (doc §18): who looks after a firm, tags, internal notes, follow-up tasks, one timeline.
-- * Read with hq.tenants.view, written with the new hq.tenants.care. The firm never sees any of it: the tables are
--   private and nothing is written to the firm's audit log.
-- * Notes are free text and may name people: everything goes when the firm is anonymized (hq_anonymize_tenant
--   empties every table with a tenant_id).

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.tenants.care', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.tenants.care' from public.hq_roles r where r.name = 'Yönetici';

-- Leaving the HQ team frees the firms and tasks of the person.
create table private.tenant_care (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  owner_id uuid references public.hq_staff (user_id) on delete set null,
  tags text[] not null default '{}' check (cardinality(tags) <= 10)
);
create index tenant_care_owner on private.tenant_care (owner_id);

create table private.tenant_notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 2000),
  pinned boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz
);
create index tenant_notes_tenant on private.tenant_notes (tenant_id, created_at desc);
create index tenant_notes_author on private.tenant_notes (author_id);

create table private.tenant_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 200),
  due_on date not null,
  assignee_id uuid references public.hq_staff (user_id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  done_at timestamptz,
  done_by uuid references auth.users (id) on delete set null
);
create index tenant_tasks_tenant on private.tenant_tasks (tenant_id, due_on);
create index tenant_tasks_open on private.tenant_tasks (assignee_id, due_on) where done_at is null;
create index tenant_tasks_created_by on private.tenant_tasks (created_by);
create index tenant_tasks_done_by on private.tenant_tasks (done_by);

alter table private.tenant_care enable row level security;
alter table private.tenant_notes enable row level security;
alter table private.tenant_tasks enable row level security;

-- Raises unless the person may write about this firm.
create function private.require_tenant_care(p_tenant_id uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.care') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.care required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.status <> 'anonymized') then
    raise exception 'tenant not found' using errcode = 'P0002';
  end if;
end
$$;

-- People of the team who may open firms: they can look after one or get a task.
create function private.care_staff()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select distinct ra.user_id from public.hq_role_assignments ra
  join public.hq_role_permissions rp on rp.role_id = ra.role_id
  where rp.permission_key = 'hq.tenants.view'
$$;

create function private.hq_tenant_care(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
      from (select x.id, private.support_hq_name(x.id) as name from private.care_staff() x (id)) s),
    'known_tags', (select coalesce(jsonb_agg(distinct g.tag), '[]')
      from private.tenant_care c cross join lateral unnest(c.tags) g (tag)),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'pinned', n.pinned,
        'author_id', n.author_id, 'author', private.support_hq_name(n.author_id),
        'created_at', n.created_at, 'edited_at', n.edited_at) order by n.pinned desc, n.created_at desc), '[]')
      from private.tenant_notes n where n.tenant_id = p_tenant_id),
    -- Open ones by date, then the last ten finished.
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'title', k.title, 'due_on', k.due_on,
        'assignee_id', k.assignee_id, 'assignee', private.support_hq_name(k.assignee_id),
        'done_at', k.done_at, 'done_by', private.support_hq_name(k.done_by))
        order by k.done_at desc nulls first, k.due_on, k.created_at), '[]')
      from (select * from private.tenant_tasks o where o.tenant_id = p_tenant_id and o.done_at is null
        union all (select * from private.tenant_tasks d where d.tenant_id = p_tenant_id and d.done_at is not null
          order by d.done_at desc limit 10)) k),
    'support', case when private.support_hq(false) then (
      select jsonb_build_object('total', count(*),
        'open', count(*) filter (where t.status in ('open', 'waiting')),
        'rating', round(avg(t.rating), 1),
        -- Median seconds to the first answer, as in hq_support_report.
        'answer', round(percentile_cont(0.5) within group (order by extract(epoch from a.at - t.created_at))),
        'tickets', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from (
          select i.id, i.number, i.subject, i.status, i.rating, i.last_message_at from private.support_tickets i
          where i.tenant_id = p_tenant_id
          order by i.status in ('open', 'waiting') desc, i.last_message_at desc limit 10) r))
      from private.support_tickets t
      cross join lateral (select min(m.created_at) as at from private.support_messages m
        where m.ticket_id = t.id and m.hq and not m.internal and m.event is null) a
      where t.tenant_id = p_tenant_id) end);
end
$$;

-- What happened with the firm, newest first; tickets only for who may read them.
create function private.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_support boolean := private.support_hq(false);
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'by', x.by, 'text', x.text,
      'from', x.f, 'to', x.t, 'until', x.until, 'ref', x.ref) order by x.at desc), '[]')
    from (
      select * from (
        select 'created' as kind, t.created_at as at, null::text as by, null::text as text,
          null::text as f, null::text as t, null::timestamptz as until, null::uuid as ref
          from public.tenants t where t.id = p_tenant_id
        union all
        select e.event, e.created_at, private.support_hq_name(e.actor_user_id), e.reason,
          e.from_status::text, e.to_status::text, e.trial_ends_at, null
          from public.tenant_lifecycle_events e where e.tenant_id = p_tenant_id
        union all
        select 'visit', s.started_at, s.user_name, s.reason, null, null, null, null
          from private.support_sessions s where s.tenant_id = p_tenant_id
        union all
        select 'note', n.created_at, private.support_hq_name(n.author_id), n.body, null, null, null, null
          from private.tenant_notes n where n.tenant_id = p_tenant_id
        union all
        select 'task', k.done_at, private.support_hq_name(k.done_by), k.title, null, null, null, null
          from private.tenant_tasks k where k.tenant_id = p_tenant_id and k.done_at is not null
        union all
        select 'ticket', i.created_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id
        union all
        select 'solved', i.resolved_at, null, i.subject, null, null, null, i.id
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id and i.resolved_at is not null
      ) a order by a.at desc limit 200
    ) x);
end
$$;

create function private.hq_set_tenant_care(p_tenant_id uuid, p_owner_id uuid, p_tags text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tags text[];
begin
  perform private.require_tenant_care(p_tenant_id);
  if p_owner_id is not null and p_owner_id not in (select private.care_staff())
    and not exists (select 1 from private.tenant_care c where c.tenant_id = p_tenant_id and c.owner_id = p_owner_id) then
    raise exception 'owner may not see firms' using errcode = '22023';
  end if;
  -- Trimmed, each once whatever its case, in the order given.
  select coalesce(array_agg(g.tag order by g.pos), '{}') into v_tags from (
    select distinct on (lower(y.tag)) y.tag, y.pos from (
      select regexp_replace(btrim(x.tag), '\s+', ' ', 'g') as tag, x.pos
      from unnest(p_tags) with ordinality x (tag, pos)) y
    where y.tag <> '' order by lower(y.tag), y.pos) g;
  if cardinality(v_tags) > 10 or exists (select 1 from unnest(v_tags) g (tag) where length(g.tag) > 30) then
    raise exception 'invalid tags' using errcode = '22023';
  end if;
  insert into private.tenant_care (tenant_id, owner_id, tags) values (p_tenant_id, p_owner_id, v_tags)
  on conflict (tenant_id) do update set owner_id = excluded.owner_id, tags = excluded.tags;
end
$$;

-- p_id null: a new note. The text is changed by its author only; anybody with the permission may pin.
create function private.hq_save_tenant_note(p_tenant_id uuid, p_id uuid, p_body text, p_pinned boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n private.tenant_notes;
begin
  perform private.require_tenant_care(p_tenant_id);
  if p_id is null then
    insert into private.tenant_notes (tenant_id, author_id, body, pinned)
    values (p_tenant_id, (select auth.uid()), btrim(p_body), coalesce(p_pinned, false));
    return;
  end if;
  select * into n from private.tenant_notes x where x.id = p_id and x.tenant_id = p_tenant_id for update;
  if n.id is null then
    raise exception 'note not found' using errcode = 'P0002';
  end if;
  if n.body <> btrim(p_body) and n.author_id is distinct from (select auth.uid()) then
    raise exception 'only the author may change a note' using errcode = '42501';
  end if;
  update private.tenant_notes set body = btrim(p_body), pinned = coalesce(p_pinned, false),
    edited_at = case when n.body <> btrim(p_body) then now() else edited_at end
  where id = p_id;
end
$$;

-- The author, or who may change the firm's status. HQ's own log keeps that it happened, not the text.
create function private.hq_delete_tenant_note(p_tenant_id uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_tenant_care(p_tenant_id);
  delete from private.tenant_notes n where n.id = p_id and n.tenant_id = p_tenant_id
    and (n.author_id = (select auth.uid()) or private.hq_has_permission('hq.tenants.manage'));
  if not found then
    raise exception 'note not found or not yours' using errcode = '42501';
  end if;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id)
  values (null, (select auth.uid()), 'delete', 'tenant_notes', p_id::text);
end
$$;

create function private.hq_save_tenant_task(p_tenant_id uuid, p_id uuid, p_title text, p_due_on date, p_assignee_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_tenant_care(p_tenant_id);
  if p_assignee_id is not null and p_assignee_id not in (select private.care_staff()) then
    raise exception 'assignee may not see firms' using errcode = '22023';
  end if;
  if p_id is null then
    insert into private.tenant_tasks (tenant_id, title, due_on, assignee_id, created_by)
    values (p_tenant_id, btrim(p_title), p_due_on, p_assignee_id, (select auth.uid()));
    return;
  end if;
  update private.tenant_tasks set title = btrim(p_title), due_on = p_due_on, assignee_id = p_assignee_id
  where id = p_id and tenant_id = p_tenant_id and done_at is null;
  if not found then
    raise exception 'open task not found' using errcode = 'P0002';
  end if;
end
$$;

create function private.hq_finish_tenant_task(p_tenant_id uuid, p_id uuid, p_done boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_tenant_care(p_tenant_id);
  update private.tenant_tasks set done_at = case when p_done then coalesce(done_at, now()) end,
    done_by = case when p_done then coalesce(done_by, (select auth.uid())) end
  where id = p_id and tenant_id = p_tenant_id;
  if not found then
    raise exception 'task not found' using errcode = 'P0002';
  end if;
end
$$;

create function private.hq_delete_tenant_task(p_tenant_id uuid, p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_tenant_care(p_tenant_id);
  delete from private.tenant_tasks where id = p_id and tenant_id = p_tenant_id;
end
$$;

-- For the start page: the person's open tasks due within a week, late ones first.
create function private.hq_my_tenant_tasks()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.due_on, x.title), '[]') from (
      select k.id, k.tenant_id, t.name as tenant_name, k.title, k.due_on
      from private.tenant_tasks k join public.tenants t on t.id = k.tenant_id
      where k.assignee_id = (select auth.uid()) and k.done_at is null
        and k.due_on <= (now() at time zone 'Europe/Istanbul')::date + 7
      order by k.due_on, k.title limit 20) x);
end
$$;

-- Unchanged but for the person who looks after the firm and the tags.
create or replace function private.hq_tenants(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_support boolean := private.hq_has_permission('hq.support.view') or private.hq_has_permission('hq.support.manage');
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id, 'name', t.name, 'slug', t.slug, 'status', t.status,
      'trial_ends_at', t.trial_ends_at, 'created_at', t.created_at,
      'owner_name', coalesce(nullif(o.full_name, ''), o.email), 'owner_email', o.email,
      'email_domain', g.email_domain, 'personal_email', coalesce(g.is_personal_email, false),
      'employee_range', g.employee_range,
      -- The firm keeps its sector current in the profile; the signup answer is the fallback.
      'sector', coalesce(f.sector, g.sector), 'logo_path', f.logo_path,
      'members', (select count(*) from public.tenant_members m where m.tenant_id = t.id),
      'employees', (select count(*) from public.employees e where e.tenant_id = t.id and e.status <> 'left'),
      'setup_done', st.done, 'setup_total', st.total, 'setup_hidden', t.setup_hidden_at is not null,
      'plan_id', p.id, 'plan', p.name, 'subscription', s.status,
      -- As hq_overview counts it: today's package price, a year as twelve months.
      'monthly', case when s.status in ('active', 'past_due') then
        round(s.seats * case s.billing_interval when 'year' then p.yearly_price / 12.0 else p.monthly_price end) end,
      'last_activity_at', h.v -> 'last_activity_at', 'health', h.v -> 'level', 'health_reasons', h.v -> 'reasons',
      'care_owner_id', c.owner_id, 'care_owner', private.support_hq_name(c.owner_id), 'tags', coalesce(to_jsonb(c.tags), '[]'),
      'open_tickets', case when v_support then (select count(*) from private.support_tickets k
        where k.tenant_id = t.id and k.status in ('open', 'waiting')) end
    ) order by t.created_at desc), '[]')
    from public.tenants t
    left join public.user_profiles o on o.user_id = t.owner_user_id
    left join public.tenant_signups g on g.tenant_id = t.id
    left join public.tenant_profiles f on f.tenant_id = t.id
    left join public.tenant_subscriptions s on s.tenant_id = t.id
    left join public.plans p on p.id = s.plan_id
    left join private.tenant_care c on c.tenant_id = t.id
    cross join lateral (select count(*) filter (where x.done) as done, count(*) as total
      from private.setup_state(t.id) x) st
    cross join lateral (select private.tenant_health(t.id) as v) h
    where p_tenant_id is null or t.id = p_tenant_id);
end
$$;

create function public.hq_tenant_care(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_care(p_tenant_id) $$;
create function public.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_timeline(p_tenant_id) $$;
create function public.hq_my_tenant_tasks()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_my_tenant_tasks() $$;
create function public.hq_set_tenant_care(p_tenant_id uuid, p_owner_id uuid, p_tags text[])
returns void language sql security invoker set search_path = ''
as $$ select private.hq_set_tenant_care(p_tenant_id, p_owner_id, p_tags) $$;
create function public.hq_save_tenant_note(p_tenant_id uuid, p_id uuid, p_body text, p_pinned boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_save_tenant_note(p_tenant_id, p_id, p_body, p_pinned) $$;
create function public.hq_delete_tenant_note(p_tenant_id uuid, p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_delete_tenant_note(p_tenant_id, p_id) $$;
create function public.hq_save_tenant_task(p_tenant_id uuid, p_id uuid, p_title text, p_due_on date, p_assignee_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_save_tenant_task(p_tenant_id, p_id, p_title, p_due_on, p_assignee_id) $$;
create function public.hq_finish_tenant_task(p_tenant_id uuid, p_id uuid, p_done boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_finish_tenant_task(p_tenant_id, p_id, p_done) $$;
create function public.hq_delete_tenant_task(p_tenant_id uuid, p_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_delete_tenant_task(p_tenant_id, p_id) $$;

revoke all on function private.require_tenant_care(uuid), private.care_staff(),
  private.hq_tenant_care(uuid),
  public.hq_tenant_care(uuid),
  private.hq_tenant_timeline(uuid),
  public.hq_tenant_timeline(uuid),
  private.hq_my_tenant_tasks(),
  public.hq_my_tenant_tasks(),
  private.hq_set_tenant_care(uuid, uuid, text[]),
  public.hq_set_tenant_care(uuid, uuid, text[]),
  private.hq_save_tenant_note(uuid, uuid, text, boolean),
  public.hq_save_tenant_note(uuid, uuid, text, boolean),
  private.hq_delete_tenant_note(uuid, uuid),
  public.hq_delete_tenant_note(uuid, uuid),
  private.hq_save_tenant_task(uuid, uuid, text, date, uuid),
  public.hq_save_tenant_task(uuid, uuid, text, date, uuid),
  private.hq_finish_tenant_task(uuid, uuid, boolean),
  public.hq_finish_tenant_task(uuid, uuid, boolean),
  private.hq_delete_tenant_task(uuid, uuid),
  public.hq_delete_tenant_task(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  private.hq_tenant_care(uuid),
  public.hq_tenant_care(uuid),
  private.hq_tenant_timeline(uuid),
  public.hq_tenant_timeline(uuid),
  private.hq_my_tenant_tasks(),
  public.hq_my_tenant_tasks(),
  private.hq_set_tenant_care(uuid, uuid, text[]),
  public.hq_set_tenant_care(uuid, uuid, text[]),
  private.hq_save_tenant_note(uuid, uuid, text, boolean),
  public.hq_save_tenant_note(uuid, uuid, text, boolean),
  private.hq_delete_tenant_note(uuid, uuid),
  public.hq_delete_tenant_note(uuid, uuid),
  private.hq_save_tenant_task(uuid, uuid, text, date, uuid),
  public.hq_save_tenant_task(uuid, uuid, text, date, uuid),
  private.hq_finish_tenant_task(uuid, uuid, boolean),
  public.hq_finish_tenant_task(uuid, uuid, boolean),
  private.hq_delete_tenant_task(uuid, uuid),
  public.hq_delete_tenant_task(uuid, uuid)
  to authenticated;
