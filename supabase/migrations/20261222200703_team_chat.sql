-- Team chat (user request 2026-12-22): direct and group conversations between the panel users of one firm.
-- * Only the people in a conversation read it. The firm owner, audit.view and HQ have no way in: the tables live in
--   "private", carry no audit trigger (the log would show who talks to whom) and are not part of the data copy.
-- * Everybody taking part needs panel.access in a trial or active firm; losing it closes the conversations at once.
-- * Someone added to a group sees it from that moment on. Joining, leaving and renaming are shown in the conversation.
-- * Groups are managed by their maker. When no manager with panel access is left, any member may manage.
-- * Retention is the firm's choice (tenants.chat_retention_months, null = kept); a nightly job deletes older messages.
--   Files without a message are removed by the hourly file job of the BFF.
-- * Open panels hear of changes on a topic of their own; the broadcast carries ids only, never text or names.

alter table public.tenants add column chat_retention_months smallint
  check (chat_retention_months in (1, 3, 6, 12, 24, 36, 60));
grant update (chat_retention_months) on public.tenants to authenticated;

create table private.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  title text check (length(title) between 1 and 80),
  -- Direct conversations: both user ids in order, so two people have one conversation. null: a group.
  direct_key text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  last_message_at timestamptz,
  unique (tenant_id, direct_key),
  check ((title is null) <> (direct_key is null))
);
create index chat_conversations_created_by on private.chat_conversations (created_by);

create table private.chat_members (
  conversation_id uuid not null references private.chat_conversations (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_manager boolean not null default false,
  muted boolean not null default false,
  joined_at timestamptz not null default clock_timestamp(),
  last_read_at timestamptz not null default clock_timestamp(),
  primary key (conversation_id, user_id)
);
create index chat_members_user on private.chat_members (user_id, tenant_id);
create index chat_members_tenant on private.chat_members (tenant_id);

create table private.chat_messages (
  id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  conversation_id uuid not null references private.chat_conversations (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  body text check (length(body) <= 4000),
  reply_to uuid references private.chat_messages (id) on delete set null,
  -- A line about the group instead of a message; body holds the new name for "renamed".
  event text check (event in ('created', 'renamed', 'added', 'removed', 'left')),
  event_user uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index chat_messages_conversation on private.chat_messages (conversation_id, created_at desc);
create index chat_messages_age on private.chat_messages (tenant_id, created_at);
create index chat_messages_author on private.chat_messages (author_id);
create index chat_messages_reply on private.chat_messages (reply_to) where reply_to is not null;
create index chat_messages_event_user on private.chat_messages (event_user) where event_user is not null;

create table private.chat_files (
  path text primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  message_id uuid not null references private.chat_messages (id) on delete cascade,
  file_name text not null check (length(file_name) between 1 and 200),
  mime text not null,
  size bigint not null
);
create index chat_files_message on private.chat_files (message_id);
create index chat_files_tenant on private.chat_files (tenant_id);

alter table private.chat_conversations enable row level security;
alter table private.chat_members enable row level security;
alter table private.chat_messages enable row level security;
alter table private.chat_files enable row level security;
revoke all on private.chat_conversations, private.chat_members, private.chat_messages, private.chat_files
  from public, anon, authenticated;

------------------------------------------------------------------------------
-- Who may chat, and in which conversation
------------------------------------------------------------------------------
create function private.chat_users(p_tenant_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.owner_user_id from public.tenants t
  where t.id = p_tenant_id and t.status in ('trial', 'active') and t.owner_user_id is not null
  union
  select ra.user_id from public.role_assignments ra
  join public.role_permissions rp on rp.role_id = ra.role_id and rp.permission_key = 'panel.access'
  join public.tenants t on t.id = ra.tenant_id and t.status in ('trial', 'active')
  where ra.tenant_id = p_tenant_id and ra.scope_type = 'tenant'
$$;

create function private.require_chat_user(p_tenant_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.chat_users(p_tenant_id) u where u = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return (select auth.uid());
end
$$;

-- The caller's own membership; refuses everybody else, the firm owner included.
create function private.my_chat(p_conversation_id uuid)
returns private.chat_members
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m private.chat_members;
begin
  select * into m from private.chat_members
  where conversation_id = p_conversation_id and user_id = (select auth.uid());
  if m.user_id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.require_chat_user(m.tenant_id);
  return m;
end
$$;

create function private.chat_manageable(p_conversation_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.chat_members me
    join private.chat_conversations c on c.id = me.conversation_id and c.direct_key is null
    where me.conversation_id = p_conversation_id and me.user_id = p_user_id
      and (me.is_manager or not exists (
        select 1 from private.chat_members m
        where m.conversation_id = c.id and m.is_manager
          and m.user_id in (select private.chat_users(c.tenant_id)))))
$$;

create function private.chat_name(p_tenant_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select e.first_name || ' ' || e.last_name from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = p_user_id limit 1
$$;

create function private.chat_emit(p_conversation_id uuid, p_event text, p_data jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform realtime.send(p_data || jsonb_build_object('type', p_event, 'conversation', p_conversation_id), 'chat',
    'tenant:' || m.tenant_id || ':chat:' || m.user_id, true)
  from private.chat_members m
  where m.conversation_id = p_conversation_id
    -- Reading and typing would send members x members rows; in larger groups only the person's own tabs hear of it.
    and (p_event not in ('read', 'typing') or m.user_id = (select auth.uid())
      or (select count(*) from private.chat_members n where n.conversation_id = p_conversation_id) <= 20);
end
$$;

create function private.can_join_chat_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.user_tenant_ids() t
    where p_topic = 'tenant:' || t || ':chat:' || (select auth.uid())
      and (select auth.uid()) in (select private.chat_users(t)))
$$;
create policy "people receive their own chat events"
  on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_join_chat_topic((select realtime.topic())));

------------------------------------------------------------------------------
-- Reading
------------------------------------------------------------------------------
create function private.chat_people(p_tenant_id uuid)
returns table (user_id uuid, name text, detail text, avatar_path text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_chat_user(p_tenant_id);
  return query
  select u, e.first_name || ' ' || e.last_name, concat_ws(' · ', coalesce(e.title, p.name), d.name), e.avatar_path
  from private.chat_users(p_tenant_id) u
  left join public.employees e on e.tenant_id = p_tenant_id and e.user_id = u
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  order by 2;
end
$$;

create function private.chat_list(p_tenant_id uuid)
returns table (id uuid, title text, direct boolean, last_message_at timestamptz, last jsonb, unread integer,
  muted boolean, manageable boolean, members jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
  v_users uuid[] := array(select private.chat_users(p_tenant_id));
begin
  return query
  select c.id, c.title, c.direct_key is not null, coalesce(c.last_message_at, c.created_at),
    (select jsonb_build_object('id', x.id, 'mine', x.author_id is not distinct from v_me,
        'author', private.chat_name(c.tenant_id, x.author_id), 'body', left(x.body, 140),
        'deleted', x.deleted_at is not null, 'created_at', x.created_at,
        'files', (select count(*) from private.chat_files f where f.message_id = x.id))
      from private.chat_messages x
      where x.conversation_id = c.id and x.created_at >= me.joined_at and x.event is null
      order by x.created_at desc limit 1),
    -- shortcut: counted up to 100, the panel shows "99+".
    (select count(*)::int from (select 1 from private.chat_messages x
      where x.conversation_id = c.id and x.created_at > me.last_read_at and x.created_at >= me.joined_at
        and x.author_id is distinct from v_me and x.event is null and x.deleted_at is null limit 100) n),
    me.muted, private.chat_manageable(c.id, v_me),
    (select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', e.first_name || ' ' || e.last_name,
        'avatar_path', e.avatar_path, 'manager', m.is_manager, 'active', m.user_id = any (v_users),
        'last_read_at', m.last_read_at) order by e.first_name, e.last_name, m.user_id)
      from private.chat_members m
      left join public.employees e on e.tenant_id = m.tenant_id and e.user_id = m.user_id
      where m.conversation_id = c.id)
  from private.chat_members me
  join private.chat_conversations c on c.id = me.conversation_id
  where me.user_id = v_me and me.tenant_id = p_tenant_id
    -- A direct conversation without a message shows up only for the person who opened it.
    and (c.direct_key is null or c.last_message_at is not null or c.created_by = v_me)
  order by 4 desc;
end
$$;

-- Newest first. p_before: older messages than that moment.
create function private.chat_messages_of(p_conversation_id uuid, p_before timestamptz, p_limit integer)
returns table (id uuid, author_id uuid, author_name text, body text, event text, event_name text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, reply jsonb, files jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  return query
  select x.id, x.author_id, private.chat_name(me.tenant_id, x.author_id), x.body, x.event,
    private.chat_name(me.tenant_id, x.event_user), x.created_at, x.edited_at, x.deleted_at is not null,
    (select jsonb_build_object('id', r.id, 'author', private.chat_name(me.tenant_id, r.author_id),
        'body', left(r.body, 140), 'deleted', r.deleted_at is not null)
      from private.chat_messages r where r.id = x.reply_to and r.created_at >= me.joined_at),
    (select jsonb_agg(jsonb_build_object('path', f.path, 'name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.path)
      from private.chat_files f where f.message_id = x.id)
  from private.chat_messages x
  where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at
    and (p_before is null or x.created_at < p_before)
  order by x.created_at desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end
$$;

-- shortcut: scans the caller's own conversations; add a trigram index when a firm's search gets slow.
create function private.chat_search(p_tenant_id uuid, p_query text)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
  v_q text := lower(btrim(coalesce(p_query, '')) collate "tr-x-icu");
begin
  if length(v_q) not between 2 and 100 then
    return;
  end if;
  return query
  select x.id, x.conversation_id, private.chat_name(x.tenant_id, x.author_id), x.body, x.created_at
  from private.chat_members m
  join private.chat_messages x on x.conversation_id = m.conversation_id and x.created_at >= m.joined_at
  where m.user_id = v_me and m.tenant_id = p_tenant_id and x.event is null
    and strpos(lower(x.body collate "tr-x-icu"), v_q) > 0
  order by x.created_at desc limit 50;
end
$$;

------------------------------------------------------------------------------
-- Writing
------------------------------------------------------------------------------
create function private.chat_note(p_conversation_id uuid, p_event text, p_user uuid default null, p_body text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.chat_messages (id, tenant_id, conversation_id, author_id, event, event_user, body)
  select gen_random_uuid(), c.tenant_id, c.id, (select auth.uid()), p_event, p_user, p_body
  from private.chat_conversations c where c.id = p_conversation_id
$$;

-- One other person and no title: the direct conversation of the two, made on first use. With a title: a new group.
create function private.chat_start(p_tenant_id uuid, p_users uuid[], p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
  v_others uuid[] := array(select distinct u from unnest(p_users) u where u <> v_me);
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_key text;
  v_id uuid;
begin
  if cardinality(v_others) = 0 or cardinality(v_others) > 99
      or exists (select 1 from unnest(v_others) u where u not in (select private.chat_users(p_tenant_id))) then
    raise exception 'Panel erişimi olan 1 ile 99 kişi seçin' using errcode = '22023';
  end if;
  if v_title is null then
    if cardinality(v_others) > 1 then
      raise exception 'Gruba bir ad verin' using errcode = '22023';
    end if;
    v_key := least(v_me::text, v_others[1]::text) || ':' || greatest(v_me::text, v_others[1]::text);
    insert into private.chat_conversations (tenant_id, direct_key, created_by) values (p_tenant_id, v_key, v_me)
    on conflict (tenant_id, direct_key) do nothing returning id into v_id;
    if v_id is null then
      -- Opened by the other person and still empty: show it to the caller as well.
      update private.chat_conversations set created_by = case when last_message_at is null then v_me else created_by end
      where tenant_id = p_tenant_id and direct_key = v_key returning id into v_id;
      return v_id;
    end if;
  else
    if length(v_title) > 80 then
      raise exception 'Grup adı en çok 80 karakter olabilir' using errcode = '22023';
    end if;
    insert into private.chat_conversations (tenant_id, title, created_by) values (p_tenant_id, v_title, v_me)
    returning id into v_id;
  end if;
  insert into private.chat_members (conversation_id, tenant_id, user_id, is_manager)
  select v_id, p_tenant_id, u, u = v_me and v_title is not null from unnest(v_others || v_me) u;
  if v_title is not null then
    perform private.chat_note(v_id, 'created');
    perform private.chat_emit(v_id, 'change');
  end if;
  return v_id;
end
$$;

-- p_id comes from the panel, so a repeated request after a lost answer does not send twice.
create function private.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid, p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  c private.chat_conversations;
  v_body text := nullif(btrim(coalesce(p_body, ''), E' \t\r\n'), '');
  v_files jsonb := coalesce(p_files, '[]');
  v_count integer;
begin
  -- The lock keeps messages in the order they become visible; unread counting relies on it.
  select * into c from private.chat_conversations where id = me.conversation_id for update;
  if exists (select 1 from private.chat_messages x
      where x.id = p_id and x.conversation_id = c.id and x.author_id = me.user_id) then
    return;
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
  if c.direct_key is not null and not exists (select 1 from private.chat_members m
      where m.conversation_id = c.id and m.user_id <> me.user_id
        and m.user_id in (select private.chat_users(c.tenant_id))) then
    raise exception 'Bu kişinin artık panel erişimi yok, mesaj gönderilemez' using errcode = '22023';
  end if;
  insert into private.chat_messages (id, tenant_id, conversation_id, author_id, body, reply_to)
  values (p_id, c.tenant_id, c.id, me.user_id, v_body,
    (select r.id from private.chat_messages r where r.id = p_reply_to and r.conversation_id = c.id
      and r.created_at >= me.joined_at and r.event is null));
  -- Type and size come from the stored object, only the shown name from the sender.
  insert into private.chat_files (path, tenant_id, message_id, file_name, mime, size)
  select o.name, c.tenant_id, p_id, left(coalesce(nullif(btrim(f ->> 'name'), ''), 'dosya'), 200),
    coalesce(o.metadata ->> 'mimetype', 'application/octet-stream'), coalesce((o.metadata ->> 'size')::bigint, 0)
  from jsonb_array_elements(v_files) f
  join storage.objects o on o.bucket_id = 'chat-files' and o.name = f ->> 'path'
  where o.name like c.tenant_id || '/' || c.id || '/%' and o.owner_id = me.user_id::text;
  get diagnostics v_count = row_count;
  if v_count <> jsonb_array_length(v_files) then
    raise exception 'Dosya bulunamadı, yeniden ekleyin' using errcode = '22023';
  end if;
  update private.chat_conversations set last_message_at = clock_timestamp() where id = c.id;
  perform private.chat_emit(c.id, 'message', jsonb_build_object('message', p_id, 'user', me.user_id));
end
$$;

create function private.my_chat_message(p_message_id uuid)
returns private.chat_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages;
begin
  select * into x from private.chat_messages where id = p_message_id for update;
  if x.id is null or x.author_id is distinct from (select auth.uid()) or x.event is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if x.created_at < (private.my_chat(x.conversation_id)).joined_at or x.deleted_at is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return x;
end
$$;

create function private.chat_edit(p_message_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.my_chat_message(p_message_id);
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if length(v_body) not between 1 and 4000 then
    raise exception 'Mesaj 1 ile 4000 karakter arasında olmalı' using errcode = '22023';
  end if;
  update private.chat_messages set body = v_body, edited_at = now() where id = x.id and body is distinct from v_body;
  perform private.chat_emit(x.conversation_id, 'edit', jsonb_build_object('message', x.id));
end
$$;

create function private.chat_delete(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.my_chat_message(p_message_id);
begin
  update private.chat_messages set body = null, edited_at = null, reply_to = null, deleted_at = now() where id = x.id;
  delete from private.chat_files where message_id = x.id;
  perform private.chat_emit(x.conversation_id, 'edit', jsonb_build_object('message', x.id));
end
$$;

-- p_at: the newest message the person has seen.
create function private.chat_mark_read(p_conversation_id uuid, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  update private.chat_members set last_read_at = least(p_at, clock_timestamp())
  where conversation_id = me.conversation_id and user_id = me.user_id
    and last_read_at < least(p_at, clock_timestamp());
  if found then
    perform private.chat_emit(me.conversation_id, 'read', jsonb_build_object('user', me.user_id, 'at', least(p_at, clock_timestamp())));
  end if;
end
$$;

create function private.chat_mute(p_conversation_id uuid, p_muted boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  update private.chat_members set muted = coalesce(p_muted, false)
  where conversation_id = me.conversation_id and user_id = me.user_id;
end
$$;

create function private.chat_typing(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  perform private.chat_emit(me.conversation_id, 'typing', jsonb_build_object('user', me.user_id));
end
$$;

-- Locks the group, so two changes at once cannot both pass a check that only one of them may pass.
create function private.managed_chat(p_conversation_id uuid)
returns private.chat_conversations
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  c private.chat_conversations;
begin
  select * into c from private.chat_conversations where id = me.conversation_id for update;
  if not private.chat_manageable(c.id, me.user_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return c;
end
$$;

create function private.chat_rename(p_conversation_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.managed_chat(p_conversation_id);
  v_title text := btrim(coalesce(p_title, ''));
begin
  if length(v_title) not between 1 and 80 then
    raise exception 'Grup adı 1 ile 80 karakter arasında olmalı' using errcode = '22023';
  end if;
  if v_title = c.title then
    return;
  end if;
  update private.chat_conversations set title = v_title where id = c.id;
  perform private.chat_note(c.id, 'renamed', null, v_title);
  perform private.chat_emit(c.id, 'change');
end
$$;

create function private.chat_add(p_conversation_id uuid, p_users uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.managed_chat(p_conversation_id);
  u uuid;
begin
  if exists (select 1 from unnest(p_users) x where x is null or x not in (select private.chat_users(c.tenant_id))) then
    raise exception 'Panel erişimi olan kişiler seçin' using errcode = '22023';
  end if;
  for u in select distinct x from unnest(p_users) x
    where not exists (select 1 from private.chat_members m where m.conversation_id = c.id and m.user_id = x) loop
    insert into private.chat_members (conversation_id, tenant_id, user_id) values (c.id, c.tenant_id, u);
    perform private.chat_note(c.id, 'added', u);
  end loop;
  if (select count(*) from private.chat_members m where m.conversation_id = c.id) > 100 then
    raise exception 'Bir grupta en çok 100 kişi olabilir' using errcode = '22023';
  end if;
  perform private.chat_emit(c.id, 'change');
end
$$;

-- Leaving is everybody's own right; removing somebody else needs a manager.
create function private.chat_remove(p_conversation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  c private.chat_conversations;
begin
  if p_user_id = me.user_id then
    select * into c from private.chat_conversations where id = me.conversation_id for update;
  else
    c := private.managed_chat(p_conversation_id);
  end if;
  if c.direct_key is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not exists (select 1 from private.chat_members m where m.conversation_id = c.id and m.user_id = p_user_id) then
    return;
  end if;
  perform private.chat_emit(c.id, 'change');
  delete from private.chat_members where conversation_id = c.id and user_id = p_user_id;
  if exists (select 1 from private.chat_members m where m.conversation_id = c.id) then
    if p_user_id = me.user_id then
      perform private.chat_note(c.id, 'left');
    else
      perform private.chat_note(c.id, 'removed', p_user_id);
    end if;
  else
    delete from private.chat_conversations where id = c.id;
  end if;
end
$$;

------------------------------------------------------------------------------
-- Files: "<tenant id>/<conversation id>/<random id>.<ext>"
------------------------------------------------------------------------------
create function private.chat_upload_allowed(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{1,5}$' and exists (
    select 1 from private.chat_members m
    where m.user_id = (select auth.uid()) and p_name like m.tenant_id || '/' || m.conversation_id || '/%'
      and m.user_id in (select private.chat_users(m.tenant_id)))
$$;
create function private.chat_file_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.chat_files f
    join private.chat_messages x on x.id = f.message_id
    join private.chat_members m on m.conversation_id = x.conversation_id and m.user_id = (select auth.uid())
    where f.path = p_name and x.created_at >= m.joined_at and m.user_id in (select private.chat_users(m.tenant_id)))
$$;
-- Panel users see each other's photo in the conversation list, without employees.view.
create function private.chat_avatar_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.employees e
    where e.avatar_path = p_name and e.tenant_id = private.avatar_tenant(p_name)
      and e.user_id in (select private.chat_users(e.tenant_id))
      and (select auth.uid()) in (select private.chat_users(e.tenant_id)))
$$;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
  'image/gif', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation']);
create policy "chat members upload files" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and private.chat_upload_allowed(name));
create policy "chat members read files" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and (private.chat_file_readable(name)
    -- The sender's own upload, before the message is sent.
    or (owner_id = (select auth.uid())::text and private.chat_upload_allowed(name))));
create policy "panel users read each other's avatars" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.chat_avatar_readable(name));

------------------------------------------------------------------------------
-- Retention
------------------------------------------------------------------------------
create function private.chat_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.chat_messages x using public.tenants t
  where t.id = x.tenant_id and t.chat_retention_months is not null
    and x.created_at < now() - make_interval(months => t.chat_retention_months)
$$;
select cron.schedule('chat-cleanup', '40 2 * * *', 'select private.chat_cleanup()');

-- As in 20261222194642, plus chat files that belong to no message: deleted, expired or never sent. The day leaves
-- time for a message still being written.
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
  ) x
  order by x.bucket_id, x.name
  limit 1000
$$;

------------------------------------------------------------------------------
-- API
------------------------------------------------------------------------------
create function public.chat_people(p_tenant_id uuid)
returns table (user_id uuid, name text, detail text, avatar_path text)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_people(p_tenant_id) $$;
create function public.chat_list(p_tenant_id uuid)
returns table (id uuid, title text, direct boolean, last_message_at timestamptz, last jsonb, unread integer,
  muted boolean, manageable boolean, members jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_list(p_tenant_id) $$;
create function public.chat_messages_of(p_conversation_id uuid, p_before timestamptz default null, p_limit integer default 50)
returns table (id uuid, author_id uuid, author_name text, body text, event text, event_name text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, reply jsonb, files jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_messages_of(p_conversation_id, p_before, p_limit) $$;
create function public.chat_search(p_tenant_id uuid, p_query text)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_search(p_tenant_id, p_query) $$;
create function public.chat_start(p_tenant_id uuid, p_users uuid[], p_title text default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.chat_start(p_tenant_id, p_users, p_title) $$;
create function public.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid default null,
  p_files jsonb default '[]')
returns void language sql security invoker set search_path = ''
as $$ select private.chat_send(p_conversation_id, p_id, p_body, p_reply_to, p_files) $$;
create function public.chat_edit(p_message_id uuid, p_body text)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_edit(p_message_id, p_body) $$;
create function public.chat_delete(p_message_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_delete(p_message_id) $$;
create function public.chat_mark_read(p_conversation_id uuid, p_at timestamptz)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_mark_read(p_conversation_id, p_at) $$;
create function public.chat_mute(p_conversation_id uuid, p_muted boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_mute(p_conversation_id, p_muted) $$;
create function public.chat_typing(p_conversation_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_typing(p_conversation_id) $$;
create function public.chat_rename(p_conversation_id uuid, p_title text)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_rename(p_conversation_id, p_title) $$;
create function public.chat_add(p_conversation_id uuid, p_users uuid[])
returns void language sql security invoker set search_path = ''
as $$ select private.chat_add(p_conversation_id, p_users) $$;
create function public.chat_remove(p_conversation_id uuid, p_user_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_remove(p_conversation_id, p_user_id) $$;

-- Every function above: signed-in people call the API ones, the helpers stay internal.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and (p.proname like 'chat\_%'
      or p.proname in ('require_chat_user', 'my_chat', 'my_chat_message', 'managed_chat', 'can_join_chat_topic')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('chat_users', 'require_chat_user', 'my_chat', 'my_chat_message', 'managed_chat',
        'chat_manageable', 'chat_name', 'chat_emit', 'chat_note', 'chat_cleanup') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;
