-- Chat: scheduled messages carry files and a quote and can be edited; a mention names its message.

create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then raise exception 'text not found in %', p_fn; end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch('private.chat_tell_mentions()', $o$jsonb_build_object('conversation', new.conversation_id,$o$,
  $n$jsonb_build_object('conversation', new.conversation_id, 'message', new.id,$n$);

alter table private.chat_scheduled
  add column reply_to uuid,
  add column files jsonb not null default '[]',
  drop constraint chat_scheduled_body_check,
  alter column body drop not null,
  add constraint chat_scheduled_body_check
    check (length(body) between 1 and 4000 or (body is null and jsonb_array_length(files) > 0));

-- A file that waits to be sent has no message yet, so the file job must not take it. An anonymised firm's still go.
select pg_temp.patch('public.anonymized_tenant_files()',
  $o$and not exists (select 1 from private.chat_files f where f.path = o.name)$o$,
  $n$and not exists (select 1 from private.chat_files f where f.path = o.name)
      and not exists (select 1 from private.chat_scheduled s join public.tenants t on t.id = s.tenant_id
        where t.status <> 'anonymized' and s.files @> jsonb_build_array(jsonb_build_object('path', o.name)))$n$);

-- Dropped and made again: a second signature would make the old six-argument call ambiguous.
drop function public.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean);
drop function private.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean);
create function private.chat_schedule(p_conversation_id uuid, p_id uuid, p_body text, p_send_at timestamptz,
  p_mentions uuid[], p_important boolean, p_reply_to uuid, p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  v_body text := nullif(btrim(coalesce(p_body, ''), E' \t\r\n'), '');
  v_files jsonb := coalesce(p_files, '[]');
begin
  if exists (select 1 from private.chat_scheduled s where s.id = p_id and s.user_id = me.user_id) then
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
  -- Own uploads to this conversation only; chat_send checks them again when the time comes.
  if exists (select 1 from jsonb_array_elements(v_files) f where not exists (select 1 from storage.objects o
      where o.bucket_id = 'chat-files' and o.name = f ->> 'path'
        and o.name like me.tenant_id || '/' || me.conversation_id || '/%' and o.owner_id = me.user_id::text)) then
    raise exception 'Dosya bulunamadı, yeniden ekleyin' using errcode = '22023';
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
  insert into private.chat_scheduled (id, conversation_id, tenant_id, user_id, body, mentions, important, send_at,
    reply_to, files)
  values (p_id, me.conversation_id, me.tenant_id, me.user_id, v_body, coalesce(p_mentions, '{}'),
    coalesce(p_important, false), p_send_at,
    (select r.id from private.chat_messages r where r.id = p_reply_to and r.conversation_id = me.conversation_id
      and r.created_at >= me.joined_at and r.event is null and r.thread_id is null),
    coalesce((select jsonb_agg(jsonb_build_object('path', f ->> 'path', 'name', f ->> 'name'))
      from jsonb_array_elements(v_files) f), '[]'));
end
$$;

-- false: there was nothing left to change (already sent).
create function private.chat_reschedule(p_id uuid, p_body text, p_send_at timestamptz, p_mentions uuid[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  s private.chat_scheduled;
  me private.chat_members;
  v_body text := nullif(btrim(coalesce(p_body, ''), E' \t\r\n'), '');
begin
  select * into s from private.chat_scheduled where id = p_id and user_id = (select auth.uid()) for update;
  if s.id is null then
    return false;
  end if;
  me := private.my_chat(s.conversation_id);
  if v_body is null and jsonb_array_length(s.files) = 0 then
    raise exception 'Boş mesaj gönderilemez' using errcode = '22023';
  end if;
  if length(v_body) > 4000 then
    raise exception 'Mesaj en çok 4000 karakter olabilir' using errcode = '22023';
  end if;
  if p_send_at is null or p_send_at <= now() or p_send_at > now() + interval '1 year' then
    raise exception 'Gelecekte, en çok bir yıl sonrasında bir zaman seçin' using errcode = '22023';
  end if;
  if exists (select 1 from private.chat_conversations c where c.id = me.conversation_id and c.send_admins_only)
      and not private.chat_manageable(me.conversation_id, me.user_id) then
    raise exception 'Bu grupta yalnızca yöneticiler yazabilir' using errcode = '22023';
  end if;
  -- As when first written, the panel says who is meant; chat_send keeps members only.
  update private.chat_scheduled set body = v_body, send_at = p_send_at, failed = null,
    mentions = coalesce(p_mentions, '{}')
  where id = s.id;
  return true;
end
$$;

drop function public.chat_scheduled_of(uuid);
drop function private.chat_scheduled_of(uuid);
create function private.chat_scheduled_of(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, body text, send_at timestamptz, failed text, files jsonb, reply_to uuid, mentions uuid[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
begin
  -- Empty rather than null: tabs still open on the older panel cut the text.
  return query select s.id, s.conversation_id, coalesce(s.body, ''), s.send_at, s.failed, s.files, s.reply_to, s.mentions
  from private.chat_scheduled s where s.tenant_id = p_tenant_id and s.user_id = v_me order by s.send_at;
end
$$;

select pg_temp.patch('private.run_chat_scheduled(timestamptz)',
  $o$s.id, s.body, null, '[]'::jsonb,$o$, $n$s.id, s.body, s.reply_to, s.files,$n$);

create function public.chat_schedule(p_conversation_id uuid, p_id uuid, p_body text, p_send_at timestamptz,
  p_mentions uuid[] default '{}', p_important boolean default false, p_reply_to uuid default null,
  p_files jsonb default '[]')
returns void language sql security invoker set search_path = ''
as $$ select private.chat_schedule(p_conversation_id, p_id, p_body, p_send_at, p_mentions, p_important, p_reply_to,
  p_files) $$;
create function public.chat_reschedule(p_id uuid, p_body text, p_send_at timestamptz, p_mentions uuid[] default '{}')
returns boolean language sql security invoker set search_path = ''
as $$ select private.chat_reschedule(p_id, p_body, p_send_at, p_mentions) $$;
create function public.chat_scheduled_of(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, body text, send_at timestamptz, failed text, files jsonb, reply_to uuid, mentions uuid[])
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_scheduled_of(p_tenant_id) $$;

revoke all on function
  private.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean, uuid, jsonb),
  public.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean, uuid, jsonb),
  private.chat_reschedule(uuid, text, timestamptz, uuid[]), public.chat_reschedule(uuid, text, timestamptz, uuid[]),
  private.chat_scheduled_of(uuid), public.chat_scheduled_of(uuid) from public, anon, authenticated;
grant execute on function
  private.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean, uuid, jsonb),
  public.chat_schedule(uuid, uuid, text, timestamptz, uuid[], boolean, uuid, jsonb),
  private.chat_reschedule(uuid, text, timestamptz, uuid[]), public.chat_reschedule(uuid, text, timestamptz, uuid[]),
  private.chat_scheduled_of(uuid), public.chat_scheduled_of(uuid) to authenticated;
