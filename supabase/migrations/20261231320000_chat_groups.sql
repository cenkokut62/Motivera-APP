-- Group management and mentions by id (user request 2026-12-27).
-- * A group has a description, a photo, several admins and three permissions: who writes, who changes its details,
--   who adds people. Existing groups behave as before: everybody writes, admins change and add.
-- * The last admin cannot step down; when they leave, the oldest member who still has panel access takes over.
-- * The photo lives in "chat-files" beside the messages' files; the file job leaves it alone while it is in use.
-- * A mention carries user ids. The "@Name" match stays for panels still on the previous version.

alter table private.chat_conversations
  add column about text check (length(about) between 1 and 500),
  add column photo_path text,
  add column send_admins_only boolean not null default false,
  add column info_admins_only boolean not null default true,
  add column add_admins_only boolean not null default true;
create index chat_conversations_photo on private.chat_conversations (photo_path) where photo_path is not null;

alter table private.chat_messages add column mentions uuid[];
alter table private.chat_messages drop constraint chat_messages_event_check;
alter table private.chat_messages add constraint chat_messages_event_check check (event in (
  'created', 'renamed', 'added', 'removed', 'left', 'about', 'photo', 'admin', 'unadmin', 'settings'));

------------------------------------------------------------------------------
-- Who may do what in a group
------------------------------------------------------------------------------
-- Locks the group. p_what: 'admin' needs a manager; 'info' and 'add' only while the group keeps them to admins.
-- A direct conversation has no group operations at all.
create function private.group_chat(p_conversation_id uuid, p_what text)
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
  if c.direct_key is not null
      or ((p_what = 'admin' or (p_what = 'info' and c.info_admins_only) or (p_what = 'add' and c.add_admins_only))
        and not private.chat_manageable(c.id, me.user_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return c;
end
$$;

create or replace function private.chat_rename(p_conversation_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'info');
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

create or replace function private.chat_add(p_conversation_id uuid, p_users uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'add');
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

create or replace function private.chat_remove(p_conversation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  c private.chat_conversations;
  v_heir uuid;
begin
  if p_user_id = me.user_id then
    select * into c from private.chat_conversations where id = me.conversation_id for update;
    if c.direct_key is not null then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  else
    c := private.group_chat(p_conversation_id, 'admin');
  end if;
  if not exists (select 1 from private.chat_members m where m.conversation_id = c.id and m.user_id = p_user_id) then
    return;
  end if;
  perform private.chat_emit(c.id, 'change');
  delete from private.chat_members where conversation_id = c.id and user_id = p_user_id;
  if not exists (select 1 from private.chat_members m where m.conversation_id = c.id) then
    delete from private.chat_conversations where id = c.id;
    return;
  end if;
  if p_user_id = me.user_id then
    perform private.chat_note(c.id, 'left');
  else
    perform private.chat_note(c.id, 'removed', p_user_id);
  end if;
  if not exists (select 1 from private.chat_members m where m.conversation_id = c.id and m.is_manager
      and m.user_id in (select private.chat_users(c.tenant_id))) then
    select m.user_id into v_heir from private.chat_members m
    where m.conversation_id = c.id and m.user_id in (select private.chat_users(c.tenant_id))
    order by m.joined_at, m.user_id limit 1;
    if v_heir is not null then
      update private.chat_members set is_manager = true where conversation_id = c.id and user_id = v_heir;
      perform private.chat_note(c.id, 'admin', v_heir);
    end if;
  end if;
end
$$;

create function private.chat_set_admin(p_conversation_id uuid, p_user_id uuid, p_admin boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'admin');
  v_is boolean;
begin
  select m.is_manager into v_is from private.chat_members m
  where m.conversation_id = c.id and m.user_id = p_user_id;
  if v_is is null or p_admin is null or v_is = p_admin then
    return;
  end if;
  if p_admin and p_user_id not in (select private.chat_users(c.tenant_id)) then
    raise exception 'Panel erişimi olan kişiler seçin' using errcode = '22023';
  end if;
  if not p_admin and not exists (select 1 from private.chat_members m
      where m.conversation_id = c.id and m.is_manager and m.user_id <> p_user_id
        and m.user_id in (select private.chat_users(c.tenant_id))) then
    raise exception 'Grupta en az bir yönetici kalmalı' using errcode = '22023';
  end if;
  update private.chat_members set is_manager = p_admin where conversation_id = c.id and user_id = p_user_id;
  perform private.chat_note(c.id, case when p_admin then 'admin' else 'unadmin' end, p_user_id);
  perform private.chat_emit(c.id, 'change');
end
$$;

create function private.chat_set_about(p_conversation_id uuid, p_about text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'info');
  v_about text := nullif(btrim(coalesce(p_about, ''), E' \t\r\n'), '');
begin
  if length(v_about) > 500 then
    raise exception 'Açıklama en çok 500 karakter olabilir' using errcode = '22023';
  end if;
  if v_about is not distinct from c.about then
    return;
  end if;
  update private.chat_conversations set about = v_about where id = c.id;
  perform private.chat_note(c.id, 'about');
  perform private.chat_emit(c.id, 'change');
end
$$;

-- p_path null removes the photo. The replaced file belongs to nobody then, and the file job deletes it.
create function private.chat_set_photo(p_conversation_id uuid, p_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'info');
begin
  if p_path is not distinct from c.photo_path then
    return;
  end if;
  if p_path is not null and not exists (select 1 from storage.objects o
      where o.bucket_id = 'chat-files' and o.name = p_path and o.name like c.tenant_id || '/' || c.id || '/%'
        and o.owner_id = (select auth.uid())::text
        and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')) then
    raise exception 'Fotoğraf bulunamadı, yeniden ekleyin' using errcode = '22023';
  end if;
  update private.chat_conversations set photo_path = p_path where id = c.id;
  perform private.chat_note(c.id, 'photo');
  perform private.chat_emit(c.id, 'change');
end
$$;

-- null keeps a setting as it is.
create function private.chat_set_rules(p_conversation_id uuid, p_send_admins boolean, p_info_admins boolean,
  p_add_admins boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'admin');
begin
  if coalesce(p_send_admins, c.send_admins_only) = c.send_admins_only
      and coalesce(p_info_admins, c.info_admins_only) = c.info_admins_only
      and coalesce(p_add_admins, c.add_admins_only) = c.add_admins_only then
    return;
  end if;
  update private.chat_conversations set send_admins_only = coalesce(p_send_admins, send_admins_only),
    info_admins_only = coalesce(p_info_admins, info_admins_only),
    add_admins_only = coalesce(p_add_admins, add_admins_only)
  where id = c.id;
  perform private.chat_note(c.id, 'settings');
  perform private.chat_emit(c.id, 'change');
end
$$;

-- For everybody, unlike leaving. The messages' files go with the file job.
create function private.chat_delete_group(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c private.chat_conversations := private.group_chat(p_conversation_id, 'admin');
begin
  perform private.chat_emit(c.id, 'change');
  delete from private.chat_conversations where id = c.id;
end
$$;

------------------------------------------------------------------------------
-- The list
------------------------------------------------------------------------------
drop function public.chat_list(uuid);
drop function private.chat_list(uuid);
create function private.chat_list(p_tenant_id uuid)
returns table (id uuid, title text, direct boolean, last_message_at timestamptz, last jsonb, unread integer,
  muted boolean, manageable boolean, members jsonb, about text, photo_path text, send_admins_only boolean,
  info_admins_only boolean, add_admins_only boolean)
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
        'avatar_path', e.avatar_path, 'detail', concat_ws(' · ', coalesce(e.title, p.name), d.name),
        'manager', m.is_manager, 'active', m.user_id = any (v_users),
        'last_read_at', m.last_read_at) order by e.first_name, e.last_name, m.user_id)
      from private.chat_members m
      left join public.employees e on e.tenant_id = m.tenant_id and e.user_id = m.user_id
      left join public.positions p on p.id = e.position_id
      left join public.departments d on d.id = p.department_id
      where m.conversation_id = c.id),
    c.about, c.photo_path, c.send_admins_only, c.info_admins_only, c.add_admins_only
  from private.chat_members me
  join private.chat_conversations c on c.id = me.conversation_id
  where me.user_id = v_me and me.tenant_id = p_tenant_id
    -- A direct conversation without a message shows up only for the person who opened it.
    and (c.direct_key is null or c.last_message_at is not null or c.created_by = v_me)
  order by 4 desc;
end
$$;
create function public.chat_list(p_tenant_id uuid)
returns table (id uuid, title text, direct boolean, last_message_at timestamptz, last jsonb, unread integer,
  muted boolean, manageable boolean, members jsonb, about text, photo_path text, send_admins_only boolean,
  info_admins_only boolean, add_admins_only boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_list(p_tenant_id) $$;

------------------------------------------------------------------------------
-- Sending: admins-only groups and mentions
------------------------------------------------------------------------------
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

-- One signature only: two would make the call without p_mentions ambiguous.
drop function public.chat_send(uuid, uuid, text, uuid, jsonb);
drop function private.chat_send(uuid, uuid, text, uuid, jsonb);
create function private.chat_send(p_conversation_id uuid, p_id uuid, p_body text, p_reply_to uuid, p_files jsonb,
  p_mentions uuid[])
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
  insert into private.chat_messages (id, tenant_id, conversation_id, author_id, body, reply_to, mentions)
  values (p_id, c.tenant_id, c.id, me.user_id, v_body,
    (select r.id from private.chat_messages r where r.id = p_reply_to and r.conversation_id = c.id
      and r.created_at >= me.joined_at and r.event is null),
    case when p_mentions is not null then array(select m.user_id from private.chat_members m
      where m.conversation_id = c.id and m.user_id = any (p_mentions)) end);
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
  p_files jsonb default '[]', p_mentions uuid[] default null)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_send(p_conversation_id, p_id, p_body, p_reply_to, p_files, p_mentions) $$;

-- Ids when the panel sent them, otherwise "@Ad Soyad" as before. Muted conversations stay silent.
select pg_temp.patch('private.chat_tell_mentions()',
  $a$and position(lower('@' || private.chat_name(new.tenant_id, m.user_id)) in lower(new.body)) > 0;$a$,
  $b$and case when new.mentions is null
      then position(lower('@' || private.chat_name(new.tenant_id, m.user_id)) in lower(new.body)) > 0
      else m.user_id = any (new.mentions) end;$b$);
drop trigger chat_tell_mentions on private.chat_messages;
create trigger chat_tell_mentions after insert on private.chat_messages
  for each row when (new.event is null and (cardinality(new.mentions) > 0 or new.mentions is null and new.body like '%@%'))
  execute function private.chat_tell_mentions();

-- A deleted message keeps no content, the mentioned ids included.
select pg_temp.patch('private.chat_delete(uuid)', 'set body = null,', 'set body = null, mentions = null,');

------------------------------------------------------------------------------
-- Group photos in "chat-files"
------------------------------------------------------------------------------
-- Every member sees the photo, also someone who joined after it was set.
create function private.chat_photo_readable(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.chat_conversations c
    join private.chat_members m on m.conversation_id = c.id and m.user_id = (select auth.uid())
    where c.photo_path = p_name and m.user_id in (select private.chat_users(m.tenant_id)))
$$;
create policy "chat members read group photos" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and private.chat_photo_readable(name));

-- A photo in use has no message, so the file job must not take it. An anonymised firm's photos still go.
select pg_temp.patch('public.anonymized_tenant_files()',
  $a$and not exists (select 1 from private.chat_files f where f.path = o.name)$a$,
  $b$and not exists (select 1 from private.chat_files f where f.path = o.name)
      and not exists (select 1 from private.chat_conversations c join public.tenants t on t.id = c.tenant_id
        where c.photo_path = o.name and t.status <> 'anonymized')$b$);

------------------------------------------------------------------------------
-- API
------------------------------------------------------------------------------
create function public.chat_set_admin(p_conversation_id uuid, p_user_id uuid, p_admin boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_set_admin(p_conversation_id, p_user_id, p_admin) $$;
create function public.chat_set_about(p_conversation_id uuid, p_about text)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_set_about(p_conversation_id, p_about) $$;
create function public.chat_set_photo(p_conversation_id uuid, p_path text default null)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_set_photo(p_conversation_id, p_path) $$;
create function public.chat_set_rules(p_conversation_id uuid, p_send_admins boolean default null,
  p_info_admins boolean default null, p_add_admins boolean default null)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_set_rules(p_conversation_id, p_send_admins, p_info_admins, p_add_admins) $$;
create function public.chat_delete_group(p_conversation_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_delete_group(p_conversation_id) $$;

revoke all on function private.group_chat(uuid, text), private.chat_set_admin(uuid, uuid, boolean),
  public.chat_set_admin(uuid, uuid, boolean), private.chat_set_about(uuid, text), public.chat_set_about(uuid, text),
  private.chat_set_photo(uuid, text), public.chat_set_photo(uuid, text),
  private.chat_set_rules(uuid, boolean, boolean, boolean), public.chat_set_rules(uuid, boolean, boolean, boolean),
  private.chat_delete_group(uuid), public.chat_delete_group(uuid), private.chat_list(uuid), public.chat_list(uuid),
  private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]), public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]),
  private.chat_photo_readable(text) from public, anon, authenticated;
grant execute on function private.chat_set_admin(uuid, uuid, boolean), public.chat_set_admin(uuid, uuid, boolean),
  private.chat_set_about(uuid, text), public.chat_set_about(uuid, text),
  private.chat_set_photo(uuid, text), public.chat_set_photo(uuid, text),
  private.chat_set_rules(uuid, boolean, boolean, boolean), public.chat_set_rules(uuid, boolean, boolean, boolean),
  private.chat_delete_group(uuid), public.chat_delete_group(uuid), private.chat_list(uuid), public.chat_list(uuid),
  private.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]), public.chat_send(uuid, uuid, text, uuid, jsonb, uuid[]),
  private.chat_photo_readable(text) to authenticated;
-- managed_chat has no caller left.
drop function private.managed_chat(uuid);
