-- Chat: reply threads. A reply lives in its thread only; reply_to stays the quote.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

-- Retention deletes the first message with its replies; they must not spill into the conversation.
alter table private.chat_messages add column thread_id uuid references private.chat_messages (id) on delete cascade;
create index chat_messages_thread on private.chat_messages (thread_id, created_at) where thread_id is not null;

create table private.chat_thread_reads (
  root_id uuid not null references private.chat_messages (id) on delete cascade,
  user_id uuid not null,
  read_at timestamptz not null,
  primary key (root_id, user_id)
);
alter table private.chat_thread_reads enable row level security;
revoke all on private.chat_thread_reads from public, anon, authenticated;

create index chat_messages_thread_conversation on private.chat_messages (conversation_id, created_at)
  where thread_id is not null;

------------------------------------------------------------------------------
create function private.chat_in_reach(p_thread uuid, p_joined timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_thread is null or exists (select 1 from private.chat_messages r
    where r.id = p_thread and r.created_at >= p_joined)
$$;

-- Who hears of replies: the author of the first message, who replied, who was mentioned.
create function private.chat_follows(p_root uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.chat_messages x
    where (x.id = p_root or x.thread_id = p_root) and (x.author_id = p_user or p_user = any (x.mentions)))
$$;

-- A reply somebody has not seen: in a thread they follow and were there for, after they last looked at it.
create function private.chat_unseen_reply(p_root uuid, p_at timestamptz, p_user uuid, p_joined timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_at > coalesce((select r.read_at from private.chat_thread_reads r
      where r.root_id = p_root and r.user_id = p_user), p_joined)
    and exists (select 1 from private.chat_messages x where x.id = p_root and x.created_at >= p_joined)
    and private.chat_follows(p_root, p_user)
$$;

create function private.chat_see_thread(p_root uuid, p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.chat_thread_reads (root_id, user_id, read_at) values (p_root, p_user, clock_timestamp())
  on conflict (root_id, user_id) do update set read_at = excluded.read_at
$$;

------------------------------------------------------------------------------
drop function public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean);
drop function private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean);
create function private.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid, p_files jsonb,
  p_mentions uuid[], p_important boolean, p_forwarded boolean, p_thread uuid)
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
  v_followers uuid[];
begin
  -- The lock keeps messages in the order they become visible; unread counting relies on it.
  select * into c from private.chat_conversations where id = me.conversation_id for update;
  if exists (select 1 from private.chat_messages x
      where x.id = p_id and x.conversation_id = c.id and x.author_id = me.user_id) then
    return;
  end if;
  if c.send_admins_only and not private.chat_manageable(c.id, me.user_id) then
    raise exception 'Bu grupta yalnızca yöneticiler yazabilir' using errcode = '22023';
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
  if p_thread is not null and not exists (select 1 from private.chat_messages r where r.id = p_thread
      and r.conversation_id = c.id and r.created_at >= me.joined_at and r.event is null and r.thread_id is null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.chat_messages (id, tenant_id, conversation_id, author_id, body, reply_to, mentions, important,
    forwarded, thread_id)
  values (p_id, c.tenant_id, c.id, me.user_id, v_body,
    (select r.id from private.chat_messages r where r.id = p_reply_to and r.conversation_id = c.id
      and r.created_at >= me.joined_at and r.event is null
      and (r.thread_id is not distinct from p_thread or r.id = p_thread)),
    -- In a thread only those who can open it are mentioned, and never by the text alone.
    case when p_mentions is not null or p_thread is not null then array(select m.user_id from private.chat_members m
      where m.conversation_id = c.id and m.user_id = any (coalesce(p_mentions, '{}'))
        and (p_thread is null or m.joined_at <= (select r.created_at from private.chat_messages r
          where r.id = p_thread))) end,
    coalesce(p_important, false) and p_thread is null, coalesce(p_forwarded, false), p_thread);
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
  -- A reply does not move the conversation up for people who do not follow the thread.
  if p_thread is null then
    update private.chat_conversations set last_message_at = clock_timestamp() where id = c.id;
  end if;
  if p_thread is not null then
    -- Writing in a thread means having read it.
    perform private.chat_see_thread(p_thread, me.user_id);
    -- Tabs ring a reply only for the people who follow the thread.
    v_followers := array(select m.user_id from private.chat_members m
      where m.conversation_id = c.id and private.chat_follows(p_thread, m.user_id));
  end if;
  perform private.chat_emit(c.id, 'message', jsonb_strip_nulls(jsonb_build_object('message', p_id, 'user', me.user_id,
    'thread', p_thread, 'followers', to_jsonb(v_followers))));
end
$$;

create function public.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid default null,
  p_files jsonb default '[]', p_mentions uuid[] default null, p_important boolean default false,
  p_forwarded boolean default false, p_thread uuid default null)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_send(p_conversation_id, p_id, p_body, p_reply_to, p_files, p_mentions, p_important,
  p_forwarded, p_thread) $$;

-- The thread a message belongs to, null for one in the conversation itself. For jumping to a search hit.
create function private.chat_root(p_message_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  x private.chat_messages;
  me private.chat_members;
begin
  select * into x from private.chat_messages where id = p_message_id;
  if x.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  me := private.my_chat(x.conversation_id);
  if x.created_at < me.joined_at or not private.chat_in_reach(x.thread_id, me.joined_at) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return x.thread_id;
end
$$;

-- The first message and its replies, oldest first, in the shape of chat_messages_of.
-- shortcut: the last 200 replies; page like the conversation when a thread gets longer.
create function private.chat_thread_of(p_root uuid)
returns table (id uuid, author_id uuid, author_name text, body text, event text, event_name text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, reply jsonb, files jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me private.chat_members;
  v_conversation uuid;
begin
  select conversation_id into v_conversation from private.chat_messages where id = p_root and thread_id is null;
  if v_conversation is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  me := private.my_chat(v_conversation);
  if not exists (select 1 from private.chat_messages r where r.id = p_root and r.created_at >= me.joined_at
      and r.event is null) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select x.id, x.author_id, private.chat_name(me.tenant_id, x.author_id), x.body, x.event, null::text,
    x.created_at, x.edited_at, x.deleted_at is not null,
    (select jsonb_build_object('id', r.id, 'author', private.chat_name(me.tenant_id, r.author_id),
        'body', left(r.body, 140), 'deleted', r.deleted_at is not null)
      from private.chat_messages r where r.id = x.reply_to and r.created_at >= me.joined_at),
    (select jsonb_agg(jsonb_build_object('path', f.path, 'name', f.file_name, 'mime', f.mime, 'size', f.size)
        order by f.path)
      from private.chat_files f where f.message_id = x.id)
  from private.chat_messages x
  where x.id = p_root or x.id in (select y.id from private.chat_messages y where y.thread_id = p_root
    order by y.created_at desc limit 200)
  order by x.created_at;
end
$$;

create function private.chat_threads_of(p_conversation_id uuid, p_since timestamptz)
returns table (root_id uuid, replies integer, unread integer)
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
  select x.thread_id, count(*)::int,
    count(*) filter (where x.author_id is distinct from me.user_id
      and private.chat_unseen_reply(x.thread_id, x.created_at, me.user_id, me.joined_at))::int
  from private.chat_messages x
  join private.chat_messages r on r.id = x.thread_id and r.created_at >= me.joined_at
  where x.conversation_id = me.conversation_id and x.thread_id is not null and x.deleted_at is null
  group by x.thread_id, r.created_at
  -- Also an older thread with something unread, or nobody could open it from the loaded messages.
  having r.created_at >= p_since or count(*) filter (where x.author_id is distinct from me.user_id
    and private.chat_unseen_reply(x.thread_id, x.created_at, me.user_id, me.joined_at)) > 0
  order by r.created_at;
end
$$;

create function private.chat_thread_read(p_root uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conversation uuid;
  me private.chat_members;
begin
  select conversation_id into v_conversation from private.chat_messages where id = p_root and thread_id is null;
  if v_conversation is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  me := private.my_chat(v_conversation);
  perform private.chat_see_thread(p_root, me.user_id);
  perform private.chat_emit(v_conversation, 'read', jsonb_build_object('user', me.user_id));
end
$$;

-- The conversation itself shows no replies; the unread number counts the followed ones.
select pg_temp.patch('private.chat_messages_of(uuid,timestamptz,integer)',
  'where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at',
  'where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at and x.thread_id is null');
select pg_temp.patch('private.chat_list(uuid)',
  'where x.conversation_id = c.id and x.created_at >= me.joined_at and x.event is null',
  'where x.conversation_id = c.id and x.created_at >= me.joined_at and x.event is null and x.thread_id is null');
-- Two branches: the conversation's own messages keep their index range on last_read_at.
-- shortcut: the reply branch looks at every reply of the conversation; keep a per-thread last reply time if it shows.
select pg_temp.patch('private.chat_list(uuid)',
  'where x.conversation_id = c.id and x.created_at > me.last_read_at and x.created_at >= me.joined_at',
  'where x.thread_id is null and x.conversation_id = c.id and x.created_at > me.last_read_at
        and x.created_at >= me.joined_at');
select pg_temp.patch('private.chat_list(uuid)', 'x.deleted_at is null limit 100) n)',
  'x.deleted_at is null
      union all select 1 from private.chat_messages y
      where y.conversation_id = c.id and y.thread_id is not null and y.created_at >= me.joined_at
        and y.author_id is distinct from v_me and y.event is null and y.deleted_at is null
        and private.chat_unseen_reply(y.thread_id, y.created_at, v_me, me.joined_at)
      limit 100) n)');
-- A reply from before somebody joined is out of their reach, wherever messages are read.
select pg_temp.patch('private.chat_search(uuid,text)',
  $a$x.created_at >= m.joined_at$a$,
  $b$x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)$b$);
select pg_temp.patch('private.chat_mentions(uuid)',
  $a$x.created_at >= m.joined_at$a$,
  $b$x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)$b$);
select pg_temp.patch('private.chat_saved(uuid)',
  $a$x.created_at >= m.joined_at$a$,
  $b$x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)$b$);
select pg_temp.patch('private.chat_file_readable(text)',
  $a$x.created_at >= m.joined_at$a$,
  $b$x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)$b$);
select pg_temp.patch('private.chat_pins(uuid)',
  $a$x.created_at >= me.joined_at$a$,
  $b$x.created_at >= me.joined_at and private.chat_in_reach(x.thread_id, me.joined_at)$b$);
select pg_temp.patch('private.chat_marks_of(uuid,timestamptz)',
  $a$x.created_at >= greatest(me.joined_at, p_since)$a$,
  $b$x.created_at >= greatest(me.joined_at, p_since) and private.chat_in_reach(x.thread_id, me.joined_at)$b$);
select pg_temp.patch('private.chat_reactions_of(uuid,timestamptz)',
  $a$x.created_at >= greatest(me.joined_at, p_since)$a$,
  $b$x.created_at >= greatest(me.joined_at, p_since) and private.chat_in_reach(x.thread_id, me.joined_at)$b$);
select pg_temp.patch('private.chat_seen_message(uuid)',
  $a$x.created_at < me.joined_at or$a$,
  $b$x.created_at < me.joined_at or not private.chat_in_reach(x.thread_id, me.joined_at) or$b$);
select pg_temp.patch('private.chat_react(uuid,text)',
  $a$m.created_at < me.joined_at or$a$,
  $b$m.created_at < me.joined_at or not private.chat_in_reach(m.thread_id, me.joined_at) or$b$);
select pg_temp.patch('private.run_chat_unread(timestamptz)',
  'and x.event is null and x.deleted_at is null and x.created_at > m.last_read_at',
  'and x.event is null and x.deleted_at is null
        and case when x.thread_id is null then x.created_at > m.last_read_at
          else private.chat_unseen_reply(x.thread_id, x.created_at, m.user_id, m.joined_at) end');

create function public.chat_root(p_message_id uuid)
returns uuid
language sql stable security invoker set search_path = ''
as $$ select private.chat_root(p_message_id) $$;
create function public.chat_thread_of(p_root uuid)
returns table (id uuid, author_id uuid, author_name text, body text, event text, event_name text,
  created_at timestamptz, edited_at timestamptz, deleted boolean, reply jsonb, files jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_thread_of(p_root) $$;
create function public.chat_threads_of(p_conversation_id uuid, p_since timestamptz)
returns table (root_id uuid, replies integer, unread integer)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_threads_of(p_conversation_id, p_since) $$;
create function public.chat_thread_read(p_root uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_thread_read(p_root) $$;

revoke all on function private.chat_in_reach(uuid, timestamptz), private.chat_follows(uuid, uuid), private.chat_see_thread(uuid, uuid),
  private.chat_unseen_reply(uuid, timestamptz, uuid, timestamptz),
  private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean, uuid),
  public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean, uuid),
  private.chat_root(uuid), public.chat_root(uuid),
  private.chat_thread_of(uuid), public.chat_thread_of(uuid),
  private.chat_threads_of(uuid, timestamptz), public.chat_threads_of(uuid, timestamptz),
  private.chat_thread_read(uuid), public.chat_thread_read(uuid) from public, anon, authenticated;
grant execute on function private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean, uuid),
  public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean, uuid),
  private.chat_root(uuid), public.chat_root(uuid),
  private.chat_thread_of(uuid), public.chat_thread_of(uuid),
  private.chat_threads_of(uuid, timestamptz), public.chat_threads_of(uuid, timestamptz),
  private.chat_thread_read(uuid), public.chat_thread_read(uuid) to authenticated;
