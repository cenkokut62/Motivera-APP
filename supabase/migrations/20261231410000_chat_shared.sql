-- Chat: the files and links of a conversation, and each member's personnel record for the card.

do $$
declare
  v text := pg_get_functiondef('private.chat_list(uuid)'::regprocedure);
  o text := $o$jsonb_build_object('user_id', m.user_id,$o$;
begin
  if position(o in v) = 0 then raise exception 'chat_list text not found'; end if;
  execute replace(v, o, $n$jsonb_build_object('user_id', m.user_id, 'employee_id', e.id,$n$);
end $$;

-- Under the same conditions as reading the messages: joined since, not deleted.
create function private.chat_files_of(p_conversation_id uuid)
returns table (message_id uuid, thread_id uuid, path text, name text, mime text, size bigint, author_name text, created_at timestamptz)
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
  select x.id, x.thread_id, f.path, f.file_name, f.mime, f.size, private.chat_name(x.tenant_id, x.author_id), x.created_at
  from private.chat_messages x
  join private.chat_files f on f.message_id = x.id
  where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at
    and private.chat_in_reach(x.thread_id, me.joined_at) and x.event is null and x.deleted_at is null
  order by x.created_at desc, f.file_name limit 100;
end
$$;

-- The panel takes the addresses out of the text itself.
create function private.chat_links_of(p_conversation_id uuid)
returns table (message_id uuid, thread_id uuid, body text, author_name text, created_at timestamptz)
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
  select x.id, x.thread_id, x.body, private.chat_name(x.tenant_id, x.author_id), x.created_at
  from private.chat_messages x
  where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at
    and private.chat_in_reach(x.thread_id, me.joined_at) and x.event is null and x.deleted_at is null
    and x.body ~ 'https?://'
  order by x.created_at desc limit 100;
end
$$;

create function public.chat_files_of(p_conversation_id uuid)
returns table (message_id uuid, thread_id uuid, path text, name text, mime text, size bigint, author_name text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_files_of(p_conversation_id) $$;
create function public.chat_links_of(p_conversation_id uuid)
returns table (message_id uuid, thread_id uuid, body text, author_name text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_links_of(p_conversation_id) $$;

revoke all on function private.chat_files_of(uuid), public.chat_files_of(uuid),
  private.chat_links_of(uuid), public.chat_links_of(uuid) from public, anon, authenticated;
grant execute on function private.chat_files_of(uuid), public.chat_files_of(uuid),
  private.chat_links_of(uuid), public.chat_links_of(uuid) to authenticated;
