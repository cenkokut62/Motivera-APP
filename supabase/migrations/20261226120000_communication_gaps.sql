-- Doc §9, §18 gaps: a file on an announcement, reactions and mentions in chat, help articles written by HQ.

------------------------------------------------------------------------------------------ announcement file
alter table public.announcements
  add column file_path text,
  add column file_name text check (length(file_name) <= 200);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('announcement-files', 'announcement-files', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

-- Path: tenant/announcement/name. Managers write and read; a recipient reads what was sent to them.
create function private.announcement_file_access(p_name text, p_write boolean)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.announcements a
    where a.id::text = split_part(p_name, '/', 2) and a.tenant_id::text = split_part(p_name, '/', 1)
      and (private.has_permission(a.tenant_id, 'announcements.manage')
        or (not p_write and a.status = 'published' and exists (select 1 from public.announcement_recipients r
          where r.announcement_id = a.id and private.is_my_employee(r.employee_id)))))
$$;
revoke all on function private.announcement_file_access(text, boolean) from public, anon;
grant execute on function private.announcement_file_access(text, boolean) to authenticated;
create policy "announcement managers upload files" on storage.objects for insert to authenticated
  with check (bucket_id = 'announcement-files' and private.announcement_file_access(name, true));
create policy "announcement readers open files" on storage.objects for select to authenticated
  using (bucket_id = 'announcement-files' and private.announcement_file_access(name, false));

create function private.set_announcement_file(p_id uuid, p_path text, p_name text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v public.announcements;
begin
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status <> 'draft' then
    raise exception 'Yalnızca taslak duyurunun dosyası değiştirilebilir' using errcode = '22023';
  end if;
  if p_path is not null and (p_path not like v.tenant_id || '/' || v.id || '/%'
    or not exists (select 1 from storage.objects o where o.bucket_id = 'announcement-files' and o.name = p_path)) then
    raise exception 'Dosya bulunamadı, yeniden ekleyin' using errcode = '22023';
  end if;
  update public.announcements set file_path = p_path,
    file_name = case when p_path is not null then left(coalesce(nullif(btrim(p_name), ''), 'dosya'), 200) end
  where id = p_id;
end
$$;
create function public.set_announcement_file(p_id uuid, p_path text, p_name text) returns void
language sql security invoker set search_path = '' as $$ select private.set_announcement_file(p_id, p_path, p_name) $$;

create function private.announcement_file(p_id uuid)
returns table (path text, name text)
language sql stable security definer set search_path = ''
as $$
  select a.file_path, a.file_name from public.announcements a
  where a.id = p_id and a.file_path is not null and private.announcement_file_access(a.file_path, false)
$$;
create function public.announcement_file(p_id uuid) returns table (path text, name text)
language sql stable security invoker set search_path = '' as $$ select * from private.announcement_file(p_id) $$;

----------------------------------------------------------------------------------------- reactions, mentions
create table private.chat_reactions (
  message_id uuid not null references private.chat_messages (id) on delete cascade,
  user_id uuid not null,
  reaction text not null check (reaction in ('done', 'seen', 'party')),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, reaction)
);
alter table private.chat_reactions enable row level security;
revoke all on private.chat_reactions from public, anon, authenticated;

create function private.chat_react(p_message_id uuid, p_reaction text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  m private.chat_messages;
  me private.chat_members;
begin
  select * into m from private.chat_messages where id = p_message_id;
  if m.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  me := private.my_chat(m.conversation_id);
  if m.created_at < me.joined_at or m.event is not null or m.deleted_at is not null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from private.chat_reactions where message_id = m.id and user_id = me.user_id and reaction = p_reaction;
  if not found then
    insert into private.chat_reactions (message_id, user_id, reaction) values (m.id, me.user_id, p_reaction);
  end if;
  perform private.chat_emit(m.conversation_id, 'change');
end
$$;
create function public.chat_react(p_message_id uuid, p_reaction text) returns void
language sql security invoker set search_path = '' as $$ select private.chat_react(p_message_id, p_reaction) $$;

create function private.chat_reactions_of(p_conversation_id uuid, p_since timestamptz)
returns table (message_id uuid, reaction text, count int, mine boolean, names text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  return query
  select r.message_id, r.reaction, count(*)::int, bool_or(r.user_id = me.user_id),
    string_agg(private.chat_name(me.tenant_id, r.user_id), ', ' order by r.created_at)
  from private.chat_reactions r
  join private.chat_messages x on x.id = r.message_id
  where x.conversation_id = me.conversation_id and x.created_at >= greatest(me.joined_at, p_since)
    and x.deleted_at is null
  group by r.message_id, r.reaction;
end
$$;
create function public.chat_reactions_of(p_conversation_id uuid, p_since timestamptz)
returns table (message_id uuid, reaction text, count int, mine boolean, names text)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_reactions_of(p_conversation_id, p_since) $$;

-- "@Ad Soyad" of a member tells that person, unless they muted the conversation.
create function private.chat_tell_mentions()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select new.tenant_id, e.id, 'chat_mention',
    jsonb_build_object('conversation', new.conversation_id, 'from', private.chat_name(new.tenant_id, new.author_id))
  from private.chat_members m
  join public.employees e on e.tenant_id = new.tenant_id and e.user_id = m.user_id and e.status <> 'left'
  where m.conversation_id = new.conversation_id and m.user_id <> new.author_id and not m.muted
    and position(lower('@' || private.chat_name(new.tenant_id, m.user_id)) in lower(new.body)) > 0;
  return null;
end
$$;
create trigger chat_tell_mentions after insert on private.chat_messages
  for each row when (new.event is null and new.body like '%@%') execute function private.chat_tell_mentions();

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;
-- The new bucket counts in the firm's storage like the others.
select pg_temp.patch('private.tenant_storage_bytes(uuid)', $a$'avatars', 'chat-files',$a$, $b$'announcement-files', 'avatars', 'chat-files',$b$);
-- Its files go with an anonymised firm, and a replaced one goes after a day.
select pg_temp.patch('public.anonymized_tenant_files()', $a$'logos', 'request-files')
    union all$a$, $b$'logos', 'request-files', 'announcement-files')
    union all
    select o.bucket_id, o.name from storage.objects o
    where o.bucket_id = 'announcement-files' and o.created_at < now() - interval '1 day'
      and not exists (select 1 from public.announcements a where a.file_path = o.name)
    union all$b$);
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention'));

------------------------------------------------------------------------------------------------ help articles
create table public.help_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 150),
  body text not null check (length(btrim(body)) between 1 and 8000),
  created_at timestamptz not null default now()
);
alter table public.help_articles enable row level security;
revoke all on public.help_articles from anon, authenticated;
grant all on public.help_articles to service_role;
grant select, insert, update, delete on public.help_articles to authenticated;
-- Product help, the same for every firm and free of firm data: anyone signed in reads it.
create policy help_articles_read on public.help_articles for select to authenticated using (true);
create policy help_articles_add on public.help_articles for insert to authenticated
  with check (private.hq_has_permission('hq.support.manage'));
create policy help_articles_change on public.help_articles for update to authenticated
  using (private.hq_has_permission('hq.support.manage'))
  with check (private.hq_has_permission('hq.support.manage'));
create policy help_articles_remove on public.help_articles for delete to authenticated
  using (private.hq_has_permission('hq.support.manage'));

revoke all on function private.set_announcement_file(uuid, text, text), public.set_announcement_file(uuid, text, text),
  private.announcement_file(uuid), public.announcement_file(uuid), private.chat_react(uuid, text),
  public.chat_react(uuid, text), private.chat_reactions_of(uuid, timestamptz), public.chat_reactions_of(uuid, timestamptz),
  private.chat_tell_mentions() from public, anon, authenticated;
grant execute on function private.set_announcement_file(uuid, text, text), public.set_announcement_file(uuid, text, text),
  private.announcement_file(uuid), public.announcement_file(uuid), private.chat_react(uuid, text),
  public.chat_react(uuid, text), private.chat_reactions_of(uuid, timestamptz), public.chat_reactions_of(uuid, timestamptz)
  to authenticated;
