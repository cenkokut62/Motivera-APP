-- Support tickets (user request 2026-12-22): a firm writes to the Motivera team and both sides talk live.
-- * Everybody with panel.access opens tickets and follows their own; the firm owner sees all of the firm's.
--   has_permission lets the owner in while the firm is locked, when support is needed most.
-- * The Motivera side needs hq.support.view (read) or hq.support.manage (answer, assign), always with 2FA.
-- * p_hq says which side the caller acts for, so somebody who is both never sees internal notes in the panel.
-- * Internal notes, assignment and priority changes never reach the firm: not in lists, events, files or counts.
-- * The firm sees "Motivera Destek", not the names or ids of the team (as in audit_people).
-- * Tables live in "private"; the functions below are the only way in. Realtime events carry ids only.
-- * E-mails go to the person assigned and, for an answer nobody read within five minutes, once until they read it.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.support.view', 'support'),
  ('hq.support.manage', 'support');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, k from public.hq_roles r, unnest(array['hq.support.view', 'hq.support.manage']) k where r.name = 'Yönetici';

create table private.support_tickets (
  id uuid primary key,
  number bigint generated always as identity (start with 1001) unique,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  opened_by uuid references auth.users (id) on delete set null,
  subject text not null check (length(subject) between 3 and 150),
  category text not null check (category in ('question', 'problem', 'billing', 'request')),
  priority text not null check (priority in ('low', 'normal', 'high', 'urgent')),
  -- open: waits for Motivera. waiting: waits for the firm. A message from the firm reopens a resolved ticket.
  status text not null default 'open' check (status in ('open', 'waiting', 'resolved', 'closed')),
  assignee_id uuid references auth.users (id) on delete set null,
  assigned_at timestamptz,
  -- Since when the firm waits for an answer; null while it does not.
  waiting_since timestamptz default clock_timestamp(),
  rating smallint check (rating between 1 and 5),
  created_at timestamptz not null default clock_timestamp(),
  last_message_at timestamptz not null default clock_timestamp()
);
create index support_tickets_tenant on private.support_tickets (tenant_id, last_message_at desc);
create index support_tickets_opened_by on private.support_tickets (opened_by);
create index support_tickets_assignee on private.support_tickets (assignee_id);

create table private.support_messages (
  id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  ticket_id uuid not null references private.support_tickets (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  -- Written by the Motivera team.
  hq boolean not null,
  internal boolean not null default false,
  body text check (length(body) <= 4000),
  -- A line about the ticket instead of a message; body holds the new status or priority.
  event text check (event in ('status', 'priority', 'assigned')),
  event_user uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  check (hq or not internal)
);
create index support_messages_ticket on private.support_messages (ticket_id, created_at desc);
create index support_messages_tenant on private.support_messages (tenant_id);
create index support_messages_author on private.support_messages (author_id);
create index support_messages_event_user on private.support_messages (event_user) where event_user is not null;

create table private.support_files (
  path text primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  message_id uuid not null references private.support_messages (id) on delete cascade,
  file_name text not null check (length(file_name) between 1 and 200),
  mime text not null,
  size bigint not null
);
create index support_files_message on private.support_files (message_id);
create index support_files_tenant on private.support_files (tenant_id);

create table private.support_reads (
  ticket_id uuid not null references private.support_tickets (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  hq boolean not null,
  last_read_at timestamptz not null,
  primary key (ticket_id, user_id, hq)
);
create index support_reads_user on private.support_reads (user_id);
create index support_reads_tenant on private.support_reads (tenant_id);

alter table private.support_tickets enable row level security;
alter table private.support_messages enable row level security;
alter table private.support_files enable row level security;
alter table private.support_reads enable row level security;
revoke all on private.support_tickets, private.support_messages, private.support_files, private.support_reads
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- Who may do what
------------------------------------------------------------------------------
create function private.support_hq(p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.hq_has_permission('hq.support.manage')
    or (not p_write and private.hq_has_permission('hq.support.view'))
$$;

create function private.support_firm(p_tenant_id uuid, p_opened_by uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_permission(p_tenant_id, 'panel.access')
    and ((select auth.uid()) is not distinct from p_opened_by
      or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())))
$$;

-- The ticket, when the caller may read it (or write to it) on the side they act for.
create function private.my_ticket(p_ticket_id uuid, p_hq boolean, p_write boolean)
returns private.support_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets;
begin
  if p_write then
    -- The lock keeps messages in the order they become visible; unread counting relies on it.
    select * into t from private.support_tickets where id = p_ticket_id for update;
  else
    select * into t from private.support_tickets where id = p_ticket_id;
  end if;
  if t.id is null or not coalesce(case when p_hq then private.support_hq(p_write)
      else private.support_firm(t.tenant_id, t.opened_by) end, false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return t;
end
$$;

-- The team members who answer tickets. Not hq_has_permission: that is about the caller, here often a firm's user.
create function private.support_staff()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct ra.user_id from public.hq_role_assignments ra
  join public.hq_role_permissions rp on rp.role_id = ra.role_id
  where rp.permission_key = 'hq.support.manage'
$$;

create function private.support_hq_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(btrim(p.full_name), ''), p.email) from public.user_profiles p where p.user_id = p_user_id
$$;

------------------------------------------------------------------------------
-- Events and e-mail
------------------------------------------------------------------------------
-- p_firm: the firm hears of it too. Their copy says which side acted, never which person of the team.
create function private.support_emit(t private.support_tickets, p_type text, p_hq boolean, p_firm boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event jsonb := jsonb_build_object('type', p_type, 'ticket', t.id, 'hq', p_hq);
begin
  perform realtime.send(v_event || jsonb_build_object('user', (select auth.uid())), 'support', 'hq:support', true);
  if p_firm then
    perform realtime.send(v_event || case when p_hq then '{}' else jsonb_build_object('user', (select auth.uid())) end,
      'support', 'tenant:' || t.tenant_id || ':support:' || u, true)
    from (select t.opened_by as u union select x.owner_user_id from public.tenants x where x.id = t.tenant_id) p
    where u is not null;
  end if;
end
$$;

create function private.can_join_support_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_topic = 'hq:support' then private.support_hq(false)
    else exists (select 1 from private.user_tenant_ids() x
      where p_topic = 'tenant:' || x || ':support:' || (select auth.uid())
        and private.has_permission(x, 'panel.access')) end
$$;
create policy "people receive their own support events"
  on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_join_support_topic((select realtime.topic())));

-- support_assigned goes out at once. The others wait five minutes, are dropped when the person reads the ticket
-- (support_mark_read) and are not repeated until then.
create function private.support_mail(t private.support_tickets, p_user uuid, p_template text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data, next_attempt_at)
  select t.tenant_id, 'support:' || gen_random_uuid(), 'email', p_template, jsonb_build_object('user_id', p_user),
    jsonb_build_object('ticket_id', t.id, 'number', t.number, 'tenant_name', x.name),
    now() + case when p_template = 'support_assigned' then interval '0' else interval '5 minutes' end
  from public.tenants x
  where x.id = t.tenant_id and p_user is not null and (p_template = 'support_assigned' or not exists (
    select 1 from private.outbox o
    where o.tenant_id = t.tenant_id and o.template like 'support\_%' and o.data ->> 'ticket_id' = t.id::text
      and o.recipient ->> 'user_id' = p_user::text and (o.template = 'support_reply') = (p_template = 'support_reply')
      and o.created_at > coalesce((select r.last_read_at from private.support_reads r
        where r.ticket_id = t.id and r.user_id = p_user and r.hq = (p_template <> 'support_reply')), '-infinity')))
$$;

create function private.support_note(t private.support_tickets, p_hq boolean, p_internal boolean, p_event text,
  p_body text default null, p_user uuid default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.support_messages (id, tenant_id, ticket_id, author_id, hq, internal, event, body, event_user)
  values (gen_random_uuid(), t.tenant_id, t.id, (select auth.uid()), p_hq, p_internal, p_event, p_body, p_user)
$$;

-- To the person with the fewest tickets waiting for Motivera; on a tie, whoever got one longest ago. Nobody holds the
-- permission: the ticket stays unassigned in the list of the team.
create function private.support_auto_assign(t private.support_tickets)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  -- Two tickets at once must not both go to the same person.
  perform pg_advisory_xact_lock(hashtextextended('support-assign', 0));
  select s into v_user from private.support_staff() s
  order by (select count(*) from private.support_tickets x where x.assignee_id = s and x.status = 'open' and x.id <> t.id),
    (select max(x.assigned_at) from private.support_tickets x where x.assignee_id = s) nulls first, s
  limit 1;
  update private.support_tickets set assignee_id = v_user,
    assigned_at = case when v_user is not null then clock_timestamp() end where id = t.id;
  if v_user is not null then
    insert into private.support_messages (id, tenant_id, ticket_id, hq, internal, event, event_user)
    values (gen_random_uuid(), t.tenant_id, t.id, true, true, 'assigned', v_user);
    perform private.support_mail(t, v_user, 'support_assigned');
  end if;
end
$$;

------------------------------------------------------------------------------
-- Reading
------------------------------------------------------------------------------
-- p_tenant_id: that firm's tickets for its own user. null: every firm's, for the Motivera team.
create function private.support_list(p_tenant_id uuid)
returns table (id uuid, number bigint, tenant_id uuid, tenant_name text, tenant_status text, subject text, category text,
  priority text, status text, mine boolean, opener_name text, assignee_id uuid, assignee_name text,
  waiting_since timestamptz, rating smallint, created_at timestamptz, last_message_at timestamptz, last jsonb,
  unread integer, read_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := (select auth.uid());
  v_hq boolean := p_tenant_id is null;
  v_owner boolean;
begin
  if not (case when v_hq then private.support_hq(false) else private.has_permission(p_tenant_id, 'panel.access') end) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_owner := exists (select 1 from public.tenants x where x.id = p_tenant_id and x.owner_user_id = v_me);
  return query
  with picked as (
    select t.* from private.support_tickets t
    where v_hq or (t.tenant_id = p_tenant_id and (v_owner or t.opened_by = v_me))
    -- shortcut: the 500 newest, unfinished ones first; page when the team gets near that.
    order by (t.status in ('open', 'waiting')) desc, t.last_message_at desc limit 500
  )
  select t.id, t.number, t.tenant_id, x.name, case when v_hq then x.status::text end, t.subject, t.category, t.priority,
    t.status, t.opened_by is not distinct from v_me and not v_hq,
    (select e.first_name || ' ' || e.last_name from public.employees e
      where e.tenant_id = t.tenant_id and e.user_id = t.opened_by limit 1),
    a.id, case when v_hq then private.support_hq_name(a.id) end,
    case when v_hq then t.waiting_since end, t.rating, t.created_at, t.last_message_at,
    (select jsonb_build_object('hq', m.hq, 'body', left(m.body, 140),
        'files', (select count(*) from private.support_files f where f.message_id = m.id))
      from private.support_messages m
      where m.ticket_id = t.id and m.event is null and not m.internal order by m.created_at desc limit 1),
    -- Counted up to 100, the screens show "99+".
    (select count(*)::int from (select 1 from private.support_messages m
      where m.ticket_id = t.id and m.event is null and not m.internal and m.hq <> v_hq and m.created_at > coalesce(
        (select r.last_read_at from private.support_reads r
          where r.ticket_id = t.id and r.user_id = v_me and r.hq = v_hq), '-infinity') limit 100) n),
    (select max(r.last_read_at) from private.support_reads r where r.ticket_id = t.id and r.hq <> v_hq)
  from picked t
  join public.tenants x on x.id = t.tenant_id
  -- Somebody who may no longer answer counts as nobody.
  left join lateral (select t.assignee_id as id where v_hq and t.assignee_id in (select private.support_staff())) a on true
  order by t.last_message_at desc;
end
$$;

-- Newest first. p_before: older messages than that moment.
create function private.support_messages_of(p_ticket_id uuid, p_hq boolean, p_before timestamptz, p_limit integer)
returns table (id uuid, mine boolean, hq boolean, author_name text, internal boolean, body text, event text,
  event_name text, created_at timestamptz, files jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, p_hq, false);
begin
  return query
  select m.id, m.author_id is not distinct from (select auth.uid()) and m.hq = p_hq, m.hq,
    case when not m.hq then (select e.first_name || ' ' || e.last_name from public.employees e
        where e.tenant_id = m.tenant_id and e.user_id = m.author_id limit 1)
      when p_hq then private.support_hq_name(m.author_id) end,
    m.internal, m.body, m.event, case when p_hq then private.support_hq_name(m.event_user) end, m.created_at,
    (select jsonb_agg(jsonb_build_object('path', f.path, 'name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.path)
      from private.support_files f where f.message_id = m.id)
  from private.support_messages m
  where m.ticket_id = t.id and (p_hq or not m.internal) and (p_before is null or m.created_at < p_before)
  order by m.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end
$$;

create function private.hq_support_staff()
returns table (user_id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.support_hq(false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query select s, private.support_hq_name(s) from private.support_staff() s order by 2;
end
$$;

------------------------------------------------------------------------------
-- Writing
------------------------------------------------------------------------------
-- p_id comes from the panel, so a repeated request after a lost answer does not open a second ticket.
create function private.support_open(p_id uuid, p_tenant_id uuid, p_category text, p_priority text, p_subject text,
  p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  t private.support_tickets;
begin
  if not private.has_permission(p_tenant_id, 'panel.access') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from private.support_tickets x where x.id = p_id and x.opened_by = v_me) then
    return;
  end if;
  if length(v_subject) not between 3 and 150 then
    raise exception 'Konu 3 ile 150 karakter arasında olmalı' using errcode = '22023';
  end if;
  if length(v_body) not between 1 and 4000 then
    raise exception 'Açıklama 1 ile 4000 karakter arasında olmalı' using errcode = '22023';
  end if;
  if (select count(*) from private.support_tickets x
      where x.tenant_id = p_tenant_id and x.created_at > now() - interval '1 day') >= 50 then
    raise exception 'Bugün çok sayıda destek kaydı açıldı. Açık kayıtlarınızdan yazabilirsiniz.' using errcode = '22023';
  end if;
  insert into private.support_tickets (id, tenant_id, opened_by, subject, category, priority)
  values (p_id, p_tenant_id, v_me, v_subject, p_category, p_priority) returning * into t;
  insert into private.support_messages (id, tenant_id, ticket_id, author_id, hq, body)
  values (gen_random_uuid(), t.tenant_id, t.id, v_me, false, v_body);
  perform private.support_auto_assign(t);
  perform private.support_emit(t, 'message', false, true);
end
$$;

create function private.support_send(p_ticket_id uuid, p_hq boolean, p_id uuid, p_body text, p_internal boolean,
  p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  t private.support_tickets := private.my_ticket(p_ticket_id, p_hq, true);
  v_internal boolean := coalesce(p_internal, false);
  v_body text := nullif(btrim(coalesce(p_body, ''), E' \t\r\n'), '');
  v_files jsonb := coalesce(p_files, '[]');
  v_count integer;
begin
  if exists (select 1 from private.support_messages m
      where m.id = p_id and m.ticket_id = t.id and m.author_id = v_me) then
    return;
  end if;
  if v_internal and not p_hq then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if t.status = 'closed' and not v_internal then
    raise exception 'Bu kayıt kapatıldı, yeni bir destek kaydı açın' using errcode = '22023';
  end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 10 then
    raise exception 'Bir mesaja en çok 10 dosya eklenebilir' using errcode = '22023';
  end if;
  if v_body is null and jsonb_array_length(v_files) = 0 then
    raise exception 'Boş mesaj gönderilemez' using errcode = '22023';
  end if;
  if length(v_body) > 4000 then
    raise exception 'Mesaj en çok 4000 karakter olabilir' using errcode = '22023';
  end if;
  insert into private.support_messages (id, tenant_id, ticket_id, author_id, hq, internal, body)
  values (p_id, t.tenant_id, t.id, v_me, p_hq, v_internal, v_body);
  -- Type and size come from the stored object, only the shown name from the sender.
  insert into private.support_files (path, tenant_id, message_id, file_name, mime, size)
  select o.name, t.tenant_id, p_id, left(coalesce(nullif(btrim(f ->> 'name'), ''), 'dosya'), 200),
    coalesce(o.metadata ->> 'mimetype', 'application/octet-stream'), coalesce((o.metadata ->> 'size')::bigint, 0)
  from jsonb_array_elements(v_files) f
  join storage.objects o on o.bucket_id = 'support-files' and o.name = f ->> 'path'
  where o.name like t.tenant_id || '/' || t.id || '/%' and o.owner_id = v_me::text;
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(v_files) then
    raise exception 'Dosya bulunamadı, yeniden ekleyin' using errcode = '22023';
  end if;
  if v_internal then
    perform private.support_emit(t, 'message', true, false);
    return;
  end if;
  if p_hq then
    update private.support_tickets set last_message_at = clock_timestamp(), waiting_since = null,
      status = case when status = 'open' then 'waiting' else status end,
      -- Whoever answers a ticket that nobody has takes it.
      assigned_at = case when assignee_id in (select private.support_staff()) then assigned_at else clock_timestamp() end,
      assignee_id = case when assignee_id in (select private.support_staff()) then assignee_id else v_me end
    where id = t.id;
    -- The opener; the owner when the opener can no longer get in.
    perform private.support_mail(t, (select case when x.status in ('trial', 'active') and exists (
        select 1 from public.role_assignments ra
        join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'panel.access'
        where ra.tenant_id = t.tenant_id and ra.user_id = t.opened_by and ra.scope_type = 'tenant')
        then t.opened_by else x.owner_user_id end from public.tenants x where x.id = t.tenant_id), 'support_reply');
  else
    if t.status = 'resolved' then
      perform private.support_note(t, false, false, 'status', 'open');
    end if;
    update private.support_tickets set last_message_at = clock_timestamp(), status = 'open',
      waiting_since = coalesce(waiting_since, clock_timestamp()) where id = t.id;
    if t.assignee_id in (select private.support_staff()) then
      perform private.support_mail(t, t.assignee_id, 'support_message');
    else
      perform private.support_auto_assign(t);
    end if;
  end if;
  perform private.support_emit(t, 'message', p_hq, true);
end
$$;

-- The firm says "solved" or opens it again; the team also closes, after which nobody writes to the firm or from it.
create function private.support_set_status(p_ticket_id uuid, p_hq boolean, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, p_hq, true);
begin
  if p_status = t.status then
    return;
  end if;
  if not p_hq and (t.status = 'closed' or p_status not in ('open', 'resolved')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update private.support_tickets set status = p_status,
    waiting_since = case when p_status = 'open' then coalesce(waiting_since, clock_timestamp()) end where id = t.id;
  perform private.support_note(t, p_hq, false, 'status', p_status);
  perform private.support_emit(t, 'change', p_hq, true);
end
$$;

create function private.support_rate(p_ticket_id uuid, p_rating integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, false, true);
begin
  if t.opened_by is distinct from (select auth.uid()) or t.status not in ('resolved', 'closed') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update private.support_tickets set rating = p_rating where id = t.id;
  perform private.support_emit(t, 'change', false, true);
end
$$;

create function private.support_mark_read(p_ticket_id uuid, p_hq boolean, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  t private.support_tickets := private.my_ticket(p_ticket_id, p_hq, false);
  v_at timestamptz := least(p_at, clock_timestamp());
begin
  insert into private.support_reads as r (ticket_id, tenant_id, user_id, hq, last_read_at)
  values (t.id, t.tenant_id, v_me, p_hq, v_at)
  on conflict (ticket_id, user_id, hq) do update set last_read_at = v_at where r.last_read_at < v_at;
  if found then
    -- Only when everything is read: a message that came in the meantime keeps its e-mail.
    delete from private.outbox o
    where o.tenant_id = t.tenant_id and o.status = 'pending' and o.data ->> 'ticket_id' = t.id::text
      and o.template = case when p_hq then 'support_message' else 'support_reply' end
      and o.recipient ->> 'user_id' = v_me::text
      and not exists (select 1 from private.support_messages m where m.ticket_id = t.id and m.hq <> p_hq
        and m.event is null and not m.internal and m.created_at > v_at);
    perform private.support_emit(t, 'read', p_hq, true);
  end if;
end
$$;

create function private.support_typing(p_ticket_id uuid, p_hq boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.support_emit(private.my_ticket(p_ticket_id, p_hq, false), 'typing', p_hq, true);
end
$$;

create function private.hq_support_assign(p_ticket_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, true, true);
begin
  if p_user_id is null or p_user_id not in (select private.support_staff()) then
    raise exception 'Destek yetkisi olan bir kişi seçin' using errcode = '22023';
  end if;
  if p_user_id is not distinct from t.assignee_id then
    return;
  end if;
  update private.support_tickets set assignee_id = p_user_id, assigned_at = clock_timestamp() where id = t.id;
  perform private.support_note(t, true, true, 'assigned', null, p_user_id);
  if p_user_id <> (select auth.uid()) then
    perform private.support_mail(t, p_user_id, 'support_assigned');
  end if;
  perform private.support_emit(t, 'change', true, false);
end
$$;

create function private.hq_support_priority(p_ticket_id uuid, p_priority text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets := private.my_ticket(p_ticket_id, true, true);
begin
  if p_priority = t.priority then
    return;
  end if;
  update private.support_tickets set priority = p_priority where id = t.id;
  perform private.support_note(t, true, true, 'priority', p_priority);
  -- The firm sees the priority of its ticket, not who changed it.
  perform private.support_emit(t, 'change', true, true);
end
$$;

------------------------------------------------------------------------------
-- Files: "<tenant id>/<ticket id>/<random id>.<ext>"
------------------------------------------------------------------------------
create function private.support_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{1,5}$' and exists (
    select 1 from private.support_tickets t
    where t.id::text = split_part(p_name, '/', 2) and t.tenant_id::text = split_part(p_name, '/', 1)
      and (private.support_firm(t.tenant_id, t.opened_by) or private.support_hq(true)))
$$;
create function private.support_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.support_files f
    join private.support_messages m on m.id = f.message_id
    join private.support_tickets t on t.id = m.ticket_id
    where f.path = p_name
      and (private.support_hq(false) or (not m.internal and private.support_firm(t.tenant_id, t.opened_by))))
$$;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
select 'support-files', 'support-files', false, b.file_size_limit, b.allowed_mime_types
from storage.buckets b where b.id = 'chat-files';
create policy "support files are uploaded to a ticket" on storage.objects for insert to authenticated
  with check (bucket_id = 'support-files' and private.support_upload_allowed(name));
create policy "support files are read with the ticket" on storage.objects for select to authenticated
  using (bucket_id = 'support-files' and (private.support_file_readable(name)
    -- The sender's own upload, before the message is sent.
    or (owner_id = (select auth.uid())::text and private.support_upload_allowed(name))));

-- As in 20261222200703, plus support files that belong to no message. Anonymization deletes the tickets, so their
-- files end up here as well.
create or replace function public.anonymized_tenant_files()
returns table (bucket_id text, name text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.bucket_id, x.name from (
    select o.bucket_id, o.name
    from public.tenants t
    join storage.objects o on split_part(o.name, '/', 1) = t.id::text
    where t.status = 'anonymized' and o.bucket_id in ('avatars', 'documents', 'library', 'logos', 'request-files')
    union all
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id = 'chat-files' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from private.chat_files f where f.path = o.name)
    union all
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id = 'support-files' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from private.support_files f where f.path = o.name)
  ) x
  order by x.bucket_id, x.name
  limit 1000
$$;

------------------------------------------------------------------------------
-- As in 20261221183159, plus recipient {"user_id": …} (support) and support mail for locked firms.
------------------------------------------------------------------------------
create or replace function public.claim_outbox(p_limit int default 25)
returns table (id uuid, channel text, template text, data jsonb, attempts int, to_email text, to_phone text,
  to_name text, tenant_slug text, flow_name text, subject_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and (t.status in ('trial', 'active')
      or (o.template like 'support\_%' and t.status in ('locked', 'anonymization_ready')))
    where o.status = 'pending' and o.channel in ('email', 'sms') and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.channel, l.template, l.data, l.attempts,
    case when e.id is not null then coalesce(e.work_email, p.personal_email)
      when su.id is not null then su.email
      when (l.recipient ->> 'tenant_owner')::boolean then u.email
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' like '%@%' then l.recipient #>> '{}' end,
    case when e.id is not null then p.mobile_phone
      when (l.recipient ->> 'tenant_owner')::boolean then op.mobile_phone
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' ~ '^\+[1-9][0-9]{7,14}$' then l.recipient #>> '{}' end,
    case when su.id is not null then split_part((select up.full_name from public.user_profiles up where up.user_id = su.id), ' ', 1)
      else coalesce(e.first_name, oe.first_name) end,
    t.slug, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), '')
  from leased l
  join public.tenants t on t.id = l.tenant_id
  left join public.employees e on e.id = private.try_uuid(l.recipient ->> 'employee_id') and e.tenant_id = l.tenant_id
  left join public.employee_personal p on p.employee_id = e.id
  left join auth.users su on su.id = private.try_uuid(l.recipient ->> 'user_id')
  left join auth.users u on u.id = t.owner_user_id
  left join public.employees oe on oe.user_id = t.owner_user_id and oe.tenant_id = t.id
  left join public.employee_personal op on op.employee_id = oe.id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id;
end
$$;

------------------------------------------------------------------------------
-- API
------------------------------------------------------------------------------
create function public.support_list(p_tenant_id uuid default null)
returns table (id uuid, number bigint, tenant_id uuid, tenant_name text, tenant_status text, subject text, category text,
  priority text, status text, mine boolean, opener_name text, assignee_id uuid, assignee_name text,
  waiting_since timestamptz, rating smallint, created_at timestamptz, last_message_at timestamptz, last jsonb,
  unread integer, read_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.support_list(p_tenant_id) $$;
create function public.support_messages_of(p_ticket_id uuid, p_hq boolean, p_before timestamptz default null,
  p_limit integer default 50)
returns table (id uuid, mine boolean, hq boolean, author_name text, internal boolean, body text, event text,
  event_name text, created_at timestamptz, files jsonb)
language sql security invoker set search_path = ''
as $$ select * from private.support_messages_of(p_ticket_id, p_hq, p_before, p_limit) $$;
create function public.hq_support_staff()
returns table (user_id uuid, name text)
language sql stable security invoker set search_path = ''
as $$ select * from private.hq_support_staff() $$;
create function public.support_open(p_id uuid, p_tenant_id uuid, p_category text, p_priority text, p_subject text,
  p_body text)
returns void language sql security invoker set search_path = ''
as $$ select private.support_open(p_id, p_tenant_id, p_category, p_priority, p_subject, p_body) $$;
create function public.support_send(p_ticket_id uuid, p_hq boolean, p_id uuid, p_body text,
  p_internal boolean default false, p_files jsonb default '[]')
returns void language sql security invoker set search_path = ''
as $$ select private.support_send(p_ticket_id, p_hq, p_id, p_body, p_internal, p_files) $$;
create function public.support_set_status(p_ticket_id uuid, p_hq boolean, p_status text)
returns void language sql security invoker set search_path = ''
as $$ select private.support_set_status(p_ticket_id, p_hq, p_status) $$;
create function public.support_rate(p_ticket_id uuid, p_rating integer)
returns void language sql security invoker set search_path = ''
as $$ select private.support_rate(p_ticket_id, p_rating) $$;
create function public.support_mark_read(p_ticket_id uuid, p_hq boolean, p_at timestamptz)
returns void language sql security invoker set search_path = ''
as $$ select private.support_mark_read(p_ticket_id, p_hq, p_at) $$;
create function public.support_typing(p_ticket_id uuid, p_hq boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.support_typing(p_ticket_id, p_hq) $$;
create function public.hq_support_assign(p_ticket_id uuid, p_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_support_assign(p_ticket_id, p_user_id) $$;
create function public.hq_support_priority(p_ticket_id uuid, p_priority text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_support_priority(p_ticket_id, p_priority) $$;

-- Every function above: signed-in people call the API ones, the helpers stay internal.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and (p.proname like 'support\_%' or p.proname like 'hq\_support\_%'
      or p.proname in ('my_ticket', 'can_join_support_topic')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('my_ticket', 'support_hq', 'support_firm', 'support_staff', 'support_hq_name', 'support_emit',
        'support_mail', 'support_note', 'support_auto_assign') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;
