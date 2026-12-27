-- Chat: scheduled messages, pinned and marked-unread conversations, search filters; a shared document can be read
-- inside the chat.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

-- What the in-chat reader needs, under the same conditions as before.
select pg_temp.patch('private.chat_card_info(uuid,text,uuid)',
  $a$'acked', k.acked_at is not null)
    into v_info
    from public.company_documents d$a$,
  $b$'acked', k.acked_at is not null, 'description', d.description, 'note', v.note, 'valid_until', d.valid_until,
      'version', d.current_version, 'file_path', v.file_path, 'file_name', v.file_name, 'updated_at', v.created_at)
    into v_info
    from public.company_documents d$b$);

-- Pinned conversations and "unread from here". last_read_at is left alone: others read receipts come from it.
alter table private.chat_members add column pinned boolean not null default false, add column unread_from timestamptz;

do $$
declare
  v text := pg_get_functiondef('private.chat_list(uuid)'::regprocedure);
  o text[] := array['add_admins_only boolean)', 'x.created_at > me.last_read_at',
    'c.send_admins_only, c.info_admins_only, c.add_admins_only'];
  n text[] := array['add_admins_only boolean, pinned boolean)', 'x.created_at > least(me.last_read_at, me.unread_from)',
    'c.send_admins_only, c.info_admins_only, c.add_admins_only, me.pinned'];
begin
  for i in 1 .. cardinality(o) loop
    if position(o[i] in v) = 0 then raise exception 'chat_list text not found: %', o[i]; end if;
    v := replace(v, o[i], n[i]);
  end loop;
  drop function public.chat_list(uuid);
  drop function private.chat_list(uuid);
  execute v;
end $$;
create function public.chat_list(p_tenant_id uuid)
returns table (id uuid, title text, direct boolean, last_message_at timestamptz, last jsonb, unread integer,
  muted boolean, manageable boolean, members jsonb, about text, photo_path text, send_admins_only boolean,
  info_admins_only boolean, add_admins_only boolean, pinned boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_list(p_tenant_id) $$;

select pg_temp.patch('private.chat_mark_read(uuid,timestamptz)', $a$update private.chat_members set last_read_at$a$,
  $b$update private.chat_members set unread_from = null
  where conversation_id = me.conversation_id and user_id = me.user_id and unread_from is not null;
  if found then
    perform private.chat_emit(me.conversation_id, 'read', jsonb_build_object('user', me.user_id, 'at', me.last_read_at));
  end if;
  update private.chat_members set last_read_at$b$);

create function private.chat_mark_unread(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
begin
  if x.thread_id is not null or x.author_id = (select auth.uid()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update private.chat_members set unread_from = x.created_at - interval '1 microsecond'
  where conversation_id = x.conversation_id and user_id = (select auth.uid());
end
$$;

create function private.chat_pin_chat(p_conversation_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  update private.chat_members set pinned = coalesce(p_on, false)
  where conversation_id = me.conversation_id and user_id = me.user_id;
end
$$;

-- Search with who, since when and "has a file". One function: the old two-argument call still resolves to it.
drop function public.chat_search(uuid, text);
drop function private.chat_search(uuid, text);
create function private.chat_search(p_tenant_id uuid, p_query text, p_author uuid default null,
  p_since timestamptz default null, p_files boolean default false)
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
  v_filtered boolean := p_author is not null or p_since is not null or coalesce(p_files, false);
begin
  if length(v_q) > 100 or (length(v_q) < 2 and not v_filtered) then
    return;
  end if;
  return query
  select x.id, x.conversation_id, private.chat_name(x.tenant_id, x.author_id),
    -- A message of files only reads as their names.
    coalesce(nullif(x.body, ''), (select string_agg(f.file_name, ', ') from private.chat_files f where f.message_id = x.id)),
    x.created_at
  from private.chat_members m
  join private.chat_messages x on x.conversation_id = m.conversation_id and x.created_at >= m.joined_at
    and private.chat_in_reach(x.thread_id, m.joined_at)
  where m.user_id = v_me and m.tenant_id = p_tenant_id and x.event is null and x.deleted_at is null
    and (v_q = '' or strpos(lower(x.body collate "tr-x-icu"), v_q) > 0 or exists (select 1 from private.chat_files f
      where f.message_id = x.id and strpos(lower(f.file_name collate "tr-x-icu"), v_q) > 0))
    and (p_author is null or x.author_id = p_author)
    and (p_since is null or x.created_at >= p_since)
    and (not coalesce(p_files, false) or exists (select 1 from private.chat_files f where f.message_id = x.id))
  order by x.created_at desc limit 50;
end
$$;
create function public.chat_search(p_tenant_id uuid, p_query text, p_author uuid default null,
  p_since timestamptz default null, p_files boolean default false)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_search(p_tenant_id, p_query, p_author, p_since, p_files) $$;

-- Scheduled messages: text only (an unsent file would be swept up as an orphan).
create table private.chat_scheduled (
  id uuid primary key,
  conversation_id uuid not null references private.chat_conversations (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  mentions uuid[] not null default '{}',
  important boolean not null default false,
  send_at timestamptz not null,
  failed text
);
create index chat_scheduled_due on private.chat_scheduled (send_at) where failed is null;
create index chat_scheduled_owner on private.chat_scheduled (tenant_id, user_id);
create index chat_scheduled_conversation on private.chat_scheduled (conversation_id);
create index chat_scheduled_user on private.chat_scheduled (user_id);
alter table private.chat_scheduled enable row level security;
revoke all on private.chat_scheduled from public, anon, authenticated;

create function private.chat_schedule(p_conversation_id uuid, p_id uuid, p_body text, p_send_at timestamptz,
  p_mentions uuid[], p_important boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if exists (select 1 from private.chat_scheduled s where s.id = p_id and s.user_id = me.user_id) then
    return;
  end if;
  if length(v_body) not between 1 and 4000 then
    raise exception 'Mesaj 1 ile 4000 karakter arasında olmalı' using errcode = '22023';
  end if;
  if p_send_at is null or p_send_at <= now() or p_send_at > now() + interval '1 year' then
    raise exception 'Gelecekte, en çok bir yıl sonrasında bir zaman seçin' using errcode = '22023';
  end if;
  if (select count(*) from private.chat_scheduled s where s.tenant_id = me.tenant_id and s.user_id = me.user_id) >= 50 then
    raise exception 'En çok 50 mesaj zamanlayabilirsiniz' using errcode = '22023';
  end if;
  if exists (select 1 from private.chat_conversations c where c.id = me.conversation_id and c.send_admins_only)
      and not private.chat_manageable(me.conversation_id, me.user_id) then
    raise exception 'Bu grupta yalnızca yöneticiler yazabilir' using errcode = '22023';
  end if;
  insert into private.chat_scheduled (id, conversation_id, tenant_id, user_id, body, mentions, important, send_at)
  values (p_id, me.conversation_id, me.tenant_id, me.user_id, v_body, coalesce(p_mentions, '{}'),
    coalesce(p_important, false), p_send_at);
end
$$;

create function private.chat_scheduled_of(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, body text, send_at timestamptz, failed text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
begin
  return query select s.id, s.conversation_id, s.body, s.send_at, s.failed from private.chat_scheduled s
  where s.tenant_id = p_tenant_id and s.user_id = v_me order by s.send_at;
end
$$;

-- false: there was nothing left to cancel (already sent).
create function private.chat_unschedule(p_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with gone as (delete from private.chat_scheduled where id = p_id and user_id = (select auth.uid()) returning 1)
  select exists (select 1 from gone)
$$;

-- Sends as the writer, so every rule of chat_send is checked again at that moment. The second factor was passed
-- when the message was scheduled.
create function private.run_chat_scheduled(p_now timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s private.chat_scheduled;
  v_claims text := current_setting('request.jwt.claims', true);
  v_count integer := 0;
begin
  -- A failed message is kept a month for its writer to see.
  delete from private.chat_scheduled where failed is not null and send_at < p_now - interval '30 days';
  for s in select * from private.chat_scheduled
    where send_at <= p_now and failed is null order by send_at limit 200 for update skip locked
  loop
    begin
      perform set_config('request.jwt.claims',
        jsonb_build_object('sub', s.user_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
      perform private.chat_send(s.conversation_id, s.id, s.body, null, '[]'::jsonb, s.mentions, s.important, false, null);
      delete from private.chat_scheduled where id = s.id;
      v_count := v_count + 1;
    exception when others then
      update private.chat_scheduled
      set failed = case sqlstate when '22023' then sqlerrm when '42501' then 'Sohbete erişiminiz yok'
        else 'Mesaj gönderilemedi' end
      where id = s.id;
    end;
  end loop;
  perform set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_count;
end
$$;
select cron.schedule('chat-scheduled', '* * * * *', 'select private.run_chat_scheduled()');

select pg_temp.patch('private.chat_remove(uuid,uuid)',
  'delete from private.chat_members where conversation_id = c.id and user_id = p_user_id;',
  'delete from private.chat_members where conversation_id = c.id and user_id = p_user_id;
  delete from private.chat_scheduled where conversation_id = c.id and user_id = p_user_id;');

create function public.chat_mark_unread(p_message_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_mark_unread(p_message_id) $$;
create function public.chat_pin_chat(p_conversation_id uuid, p_on boolean)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_pin_chat(p_conversation_id, p_on) $$;
create function public.chat_schedule(p_conversation_id uuid, p_id uuid, p_body text, p_send_at timestamptz,
  p_mentions uuid[] default '{}', p_important boolean default false)
returns void language sql security invoker set search_path = ''
as $$ select private.chat_schedule(p_conversation_id, p_id, p_body, p_send_at, p_mentions, p_important) $$;
create function public.chat_scheduled_of(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, body text, send_at timestamptz, failed text)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_scheduled_of(p_tenant_id) $$;
create function public.chat_unschedule(p_id uuid)
returns boolean language sql security invoker set search_path = ''
as $$ select private.chat_unschedule(p_id) $$;

revoke all on function private.run_chat_scheduled(timestamptz),
  private.chat_list(uuid), public.chat_list(uuid),
  private.chat_search(uuid, text, uuid, timestamptz, boolean), public.chat_search(uuid, text, uuid, timestamptz, boolean),
  private.chat_mark_unread(uuid), public.chat_mark_unread(uuid),
  private.chat_pin_chat(uuid, boolean), public.chat_pin_chat(uuid, boolean),
  private.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean),
  public.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean),
  private.chat_scheduled_of(uuid), public.chat_scheduled_of(uuid),
  private.chat_unschedule(uuid), public.chat_unschedule(uuid) from public, anon, authenticated;
grant execute on function private.chat_list(uuid), public.chat_list(uuid),
  private.chat_search(uuid, text, uuid, timestamptz, boolean), public.chat_search(uuid, text, uuid, timestamptz, boolean),
  private.chat_mark_unread(uuid), public.chat_mark_unread(uuid),
  private.chat_pin_chat(uuid, boolean), public.chat_pin_chat(uuid, boolean),
  private.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean),
  public.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean),
  private.chat_scheduled_of(uuid), public.chat_scheduled_of(uuid),
  private.chat_unschedule(uuid), public.chat_unschedule(uuid) to authenticated;
