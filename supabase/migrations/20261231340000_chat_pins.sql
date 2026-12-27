-- Chat: pinned and saved messages, forwarding, and important messages that ask for "Okudum".

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table private.chat_messages
  add column important boolean not null default false,
  add column forwarded boolean not null default false,
  add column pinned_at timestamptz,
  add column pinned_by uuid;
create index chat_messages_pinned on private.chat_messages (conversation_id, pinned_at) where pinned_at is not null;

create table private.chat_saves (
  message_id uuid not null references private.chat_messages (id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
create index chat_saves_user on private.chat_saves (user_id, created_at desc);
create table private.chat_acks (
  message_id uuid not null references private.chat_messages (id) on delete cascade,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);
alter table private.chat_saves enable row level security;
alter table private.chat_acks enable row level security;
revoke all on private.chat_saves, private.chat_acks from public, anon, authenticated;

------------------------------------------------------------------------------
drop function public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]);
drop function private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]);
create function private.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid, p_files jsonb,
  p_mentions uuid[], p_important boolean, p_forwarded boolean)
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
  insert into private.chat_messages (id, tenant_id, conversation_id, author_id, body, reply_to, mentions, important,
    forwarded)
  values (p_id, c.tenant_id, c.id, me.user_id, v_body,
    (select r.id from private.chat_messages r where r.id = p_reply_to and r.conversation_id = c.id
      and r.created_at >= me.joined_at and r.event is null),
    case when p_mentions is not null then array(select m.user_id from private.chat_members m
      where m.conversation_id = c.id and m.user_id = any (p_mentions)) end,
    coalesce(p_important, false), coalesce(p_forwarded, false));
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

create function public.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid default null,
  p_files jsonb default '[]', p_mentions uuid[] default null, p_important boolean default false,
  p_forwarded boolean default false)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_send(p_conversation_id, p_id, p_body, p_reply_to, p_files, p_mentions, p_important,
  p_forwarded) $$;

-- A message the caller can act on: theirs to see, not an event line, not deleted.
create function private.chat_seen_message(p_message_id uuid)
returns private.chat_messages
language plpgsql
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
  if x.created_at < me.joined_at or x.event is not null or x.deleted_at is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return x;
end
$$;

-- Whoever may write in the conversation pins; a fourth pin takes the oldest one down.
create function private.chat_pin(p_message_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
  c private.chat_conversations;
begin
  select * into c from private.chat_conversations where id = x.conversation_id for update;
  if c.send_admins_only and not private.chat_manageable(c.id, (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_on then
    update private.chat_messages set pinned_at = clock_timestamp(), pinned_by = (select auth.uid())
    where id = x.id and pinned_at is null;
    update private.chat_messages set pinned_at = null, pinned_by = null
    where id in (select p.id from private.chat_messages p where p.conversation_id = c.id and p.pinned_at is not null
      order by p.pinned_at desc offset 3);
  else
    update private.chat_messages set pinned_at = null, pinned_by = null where id = x.id;
  end if;
  perform private.chat_emit(c.id, 'change');
end
$$;

-- Private to the person: nobody is told.
create function private.chat_save(p_message_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
begin
  if p_on then
    insert into private.chat_saves (message_id, user_id) values (x.id, (select auth.uid())) on conflict do nothing;
  else
    delete from private.chat_saves where message_id = x.id and user_id = (select auth.uid());
  end if;
end
$$;

-- "Okudum": cannot be taken back, and the author does not acknowledge.
create function private.chat_ack(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
begin
  if not x.important or x.author_id is not distinct from (select auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into private.chat_acks (message_id, user_id) values (x.id, (select auth.uid())) on conflict do nothing;
  if found then
    perform private.chat_emit(x.conversation_id, 'ack', jsonb_build_object('message', x.id));
  end if;
end
$$;

-- What is marked on the loaded messages. "Total" is who was there when the message came and still has access.
create function private.chat_marks_of(p_conversation_id uuid, p_since timestamptz)
returns table (message_id uuid, important boolean, forwarded boolean, pinned boolean, saved boolean, acked boolean,
  ack_count integer, ack_total integer, ack_users uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  v_users uuid[] := array(select private.chat_users(me.tenant_id));
begin
  return query
  select x.id, x.important, x.forwarded, x.pinned_at is not null, s.message_id is not null,
    exists (select 1 from private.chat_acks a where a.message_id = x.id and a.user_id = me.user_id),
    n.count, n.total, n.users
  from private.chat_messages x
  left join private.chat_saves s on s.message_id = x.id and s.user_id = me.user_id
  left join lateral (
    select count(a.user_id)::int as count, count(*)::int as total,
      array_agg(a.user_id order by a.created_at) filter (where a.user_id is not null) as users
    from private.chat_members m
    left join private.chat_acks a on a.message_id = x.id and a.user_id = m.user_id
    where x.important and m.conversation_id = x.conversation_id and m.joined_at <= x.created_at
      and m.user_id is distinct from x.author_id and m.user_id = any (v_users)
  ) n on true
  where x.conversation_id = me.conversation_id and x.created_at >= greatest(me.joined_at, p_since)
    and x.deleted_at is null and x.event is null
    and (x.important or x.forwarded or x.pinned_at is not null or s.message_id is not null);
end
$$;

create function private.chat_pins(p_conversation_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz)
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
  select x.id, private.chat_name(me.tenant_id, x.author_id), left(x.body, 140), x.created_at
  from private.chat_messages x
  where x.conversation_id = me.conversation_id and x.pinned_at is not null and x.created_at >= me.joined_at
  order by x.pinned_at desc;
end
$$;

-- Same shape as chat_search.
create function private.chat_saved(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
begin
  return query
  select x.id, x.conversation_id, private.chat_name(x.tenant_id, x.author_id), x.body, x.created_at
  from private.chat_saves s
  join private.chat_messages x on x.id = s.message_id and x.deleted_at is null
  join private.chat_members m on m.conversation_id = x.conversation_id and m.user_id = s.user_id
    and x.created_at >= m.joined_at
  where s.user_id = v_me and x.tenant_id = p_tenant_id
  order by s.created_at desc limit 200;
end
$$;

-- Acknowledgements go out like read marks, to everybody only in groups of up to 20: a large group would otherwise
-- send members x members events.
select pg_temp.patch('private.chat_emit(uuid,text,jsonb)', $a$('read', 'typing')$a$, $b$('read', 'typing', 'ack')$b$);
-- A changed text was not what people acknowledged.
select pg_temp.patch('private.chat_edit(uuid,text)', 'body is distinct from v_body;',
  'body is distinct from v_body;
  if found then
    delete from private.chat_acks where message_id = x.id;
  end if;');
select pg_temp.patch('private.chat_delete(uuid)', 'set body = null,',
  'set important = false, pinned_at = null, pinned_by = null, body = null,');
select pg_temp.patch('private.chat_delete(uuid)', 'delete from private.chat_files where message_id = x.id;',
  'delete from private.chat_files where message_id = x.id;
  delete from private.chat_saves where message_id = x.id;
  delete from private.chat_acks where message_id = x.id;');

create function public.chat_pin(p_message_id uuid, p_on boolean)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_pin(p_message_id, p_on) $$;
create function public.chat_save(p_message_id uuid, p_on boolean)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_save(p_message_id, p_on) $$;
create function public.chat_ack(p_message_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_ack(p_message_id) $$;
create function public.chat_marks_of(p_conversation_id uuid, p_since timestamptz)
returns table (message_id uuid, important boolean, forwarded boolean, pinned boolean, saved boolean, acked boolean,
  ack_count integer, ack_total integer, ack_users uuid[])
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_marks_of(p_conversation_id, p_since) $$;
create function public.chat_pins(p_conversation_id uuid)
returns table (id uuid, author_name text, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_pins(p_conversation_id) $$;
create function public.chat_saved(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_saved(p_tenant_id) $$;

revoke all on function private.chat_seen_message(uuid),
  private.chat_pin(uuid, boolean), public.chat_pin(uuid, boolean),
  private.chat_save(uuid, boolean), public.chat_save(uuid, boolean),
  private.chat_ack(uuid), public.chat_ack(uuid),
  private.chat_marks_of(uuid, timestamptz), public.chat_marks_of(uuid, timestamptz),
  private.chat_pins(uuid), public.chat_pins(uuid),
  private.chat_saved(uuid), public.chat_saved(uuid),
  private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean),
  public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean) from public, anon, authenticated;
grant execute on function private.chat_pin(uuid, boolean), public.chat_pin(uuid, boolean),
  private.chat_save(uuid, boolean), public.chat_save(uuid, boolean),
  private.chat_ack(uuid), public.chat_ack(uuid),
  private.chat_marks_of(uuid, timestamptz), public.chat_marks_of(uuid, timestamptz),
  private.chat_pins(uuid), public.chat_pins(uuid),
  private.chat_saved(uuid), public.chat_saved(uuid),
  private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean),
  public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[], boolean, boolean) to authenticated;
