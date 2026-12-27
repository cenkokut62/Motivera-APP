-- Chat: a message can share a request, a document or an announcement. Only kind and id are stored; what a card
-- shows is worked out for each reader with the same rules as the record's own page. Also personal quick replies.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create table private.chat_cards (
  message_id uuid primary key references private.chat_messages (id) on delete cascade,
  kind text not null check (kind in ('request', 'document', 'announcement')),
  ref_id uuid not null
);
create table private.chat_quick_replies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index chat_quick_replies_owner on private.chat_quick_replies (tenant_id, user_id);
create index chat_quick_replies_user on private.chat_quick_replies (user_id);
alter table private.chat_cards enable row level security;
alter table private.chat_quick_replies enable row level security;
revoke all on private.chat_cards, private.chat_quick_replies from public, anon, authenticated;

-- What the caller may see of a record, or null. Each kind asks the function its own page uses.
create function private.chat_card_info(p_tenant_id uuid, p_kind text, p_ref uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_info jsonb;
begin
  if p_kind = 'request' then
    v_me := private.request_party(p_ref);
    select jsonb_build_object('title', f.name, 'person', nullif(btrim(s.first_name || ' ' || s.last_name), ''),
      'status', r.status, 'outcome', r.outcome, 'date', r.started_at, 'mine', r.subject_employee_id = v_me,
      'values', (select jsonb_agg(jsonb_build_object('key', q.f ->> 'key', 'type', q.f ->> 'type',
          'value', r.context -> 'input' -> (q.f ->> 'key')) order by q.n)
        from jsonb_array_elements(coalesce(v.definition -> 'form' -> 'fields', '[]')) with ordinality q(f, n)
        where q.f ->> 'type' in ('money', 'date_range') and r.context -> 'input' ? (q.f ->> 'key')),
      'approval_id', (select a.id from public.flow_approvals a
        where a.run_id = r.id and a.approver_employee_id = v_me and a.status = 'pending' limit 1))
    into v_info
    from public.flow_runs r
    join public.flow_versions v on v.id = r.flow_version_id
    join public.flows f on f.id = v.flow_id
    left join public.employees s on s.id = r.subject_employee_id
    where r.id = p_ref and r.tenant_id = p_tenant_id;
  elsif p_kind = 'document' then
    -- The conditions of my_documents, for one record: that list stops at 500.
    select jsonb_build_object('title', d.title, 'category', d.category, 'requires_ack', d.requires_ack,
      'acked', k.acked_at is not null)
    into v_info
    from public.company_documents d
    join public.document_versions v on v.document_id = d.id and v.version = d.current_version
    left join public.employees e on e.tenant_id = d.tenant_id and e.user_id = (select auth.uid())
    left join public.document_acks k on k.document_id = d.id and k.version = d.current_version
      and k.employee_id = e.id
    where d.id = p_ref and d.tenant_id = p_tenant_id and private.is_active_member_of(p_tenant_id)
      and private.tenant_has_feature(p_tenant_id, 'documents') and d.status = 'active'
      and (d.audience = 'all' or private.document_targets_employee(d.id, e.id));
  elsif p_kind = 'announcement' then
    -- announcement_reader is the announcement page's own rule; my_announcements stops at 100.
    select jsonb_build_object('title', a.title, 'date', a.published_at, 'requires_ack', a.require_ack,
      'acked', r.acked_at is not null)
    into v_info
    from public.announcements a
    cross join lateral (select private.announcement_reader(a.id) as employee_id) me
    left join public.announcement_recipients r on r.announcement_id = a.id and r.employee_id = me.employee_id
    where a.id = p_ref and a.tenant_id = p_tenant_id and me.employee_id is not null;
  end if;
  return v_info;
exception when insufficient_privilege then
  return null;
end
$$;

-- The message goes through chat_send. Its text is the sender's note, never anything read from the record.
create function private.chat_card_send(p_conversation_id uuid, p_id uuid, p_kind text, p_ref uuid, p_note text,
  p_thread uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
  v_note text := nullif(btrim(coalesce(p_note, ''), E' \t\r\n'), '');
begin
  if exists (select 1 from private.chat_messages x where x.id = p_id) then
    if not exists (select 1 from private.chat_cards k join private.chat_messages x on x.id = k.message_id
        where k.message_id = p_id and x.author_id = me.user_id) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return;
  end if;
  if private.chat_card_info(me.tenant_id, p_kind, p_ref) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform private.chat_send(p_conversation_id, p_id, coalesce(v_note,
    case p_kind when 'request' then 'Bir talep paylaştı' when 'document' then 'Bir evrak paylaştı'
      else 'Bir duyuru paylaştı' end), null, '[]'::jsonb, '{}'::uuid[], false, false, p_thread);
  insert into private.chat_cards (message_id, kind, ref_id) values (p_id, p_kind, p_ref) on conflict do nothing;
end
$$;

-- A reader without access learns only that something of that kind was shared.
create function private.chat_cards_of(p_conversation_id uuid)
returns table (message_id uuid, kind text, ref_id uuid, info jsonb)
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
  select k.message_id, k.kind, case when i.info is not null then k.ref_id end, i.info
  from private.chat_cards k
  join private.chat_messages x on x.id = k.message_id
  cross join lateral (select private.chat_card_info(me.tenant_id, k.kind, k.ref_id) as info) i
  where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at
    and private.chat_in_reach(x.thread_id, me.joined_at) and x.deleted_at is null;
end
$$;

create function private.chat_quick_replies_of(p_tenant_id uuid)
returns table (id uuid, body text)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
begin
  return query select r.id, r.body from private.chat_quick_replies r
  where r.tenant_id = p_tenant_id and r.user_id = v_me order by r.created_at;
end
$$;

create function private.chat_quick_reply_add(p_tenant_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
begin
  if length(v_body) not between 1 and 1000 then
    raise exception 'Hazır yanıt 1 ile 1000 karakter arasında olmalı' using errcode = '22023';
  end if;
  if (select count(*) from private.chat_quick_replies r where r.tenant_id = p_tenant_id and r.user_id = v_me) >= 50 then
    raise exception 'En çok 50 hazır yanıt kaydedebilirsiniz' using errcode = '22023';
  end if;
  insert into private.chat_quick_replies (tenant_id, user_id, body) values (p_tenant_id, v_me, v_body);
end
$$;

create function private.chat_quick_reply_delete(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.chat_quick_replies where id = p_id and user_id = (select auth.uid())
$$;

select pg_temp.patch('private.chat_delete(uuid)', 'delete from private.chat_polls where message_id = x.id;',
  'delete from private.chat_polls where message_id = x.id;
  delete from private.chat_cards where message_id = x.id;');

create function public.chat_card_send(p_conversation_id uuid, p_id uuid, p_kind text, p_ref uuid,
  p_note text default null, p_thread uuid default null)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_card_send(p_conversation_id, p_id, p_kind, p_ref, p_note, p_thread) $$;
create function public.chat_cards_of(p_conversation_id uuid)
returns table (message_id uuid, kind text, ref_id uuid, info jsonb)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_cards_of(p_conversation_id) $$;
create function public.chat_quick_replies_of(p_tenant_id uuid)
returns table (id uuid, body text)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_quick_replies_of(p_tenant_id) $$;
create function public.chat_quick_reply_add(p_tenant_id uuid, p_body text)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_quick_reply_add(p_tenant_id, p_body) $$;
create function public.chat_quick_reply_delete(p_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_quick_reply_delete(p_id) $$;

-- chat_card_info has no public wrapper: it is only reached through the two functions above it.
revoke all on function private.chat_card_info(uuid, text, uuid),
  private.chat_card_send(uuid, uuid, text, uuid, text, uuid), public.chat_card_send(uuid, uuid, text, uuid, text, uuid),
  private.chat_cards_of(uuid), public.chat_cards_of(uuid),
  private.chat_quick_replies_of(uuid), public.chat_quick_replies_of(uuid),
  private.chat_quick_reply_add(uuid, text), public.chat_quick_reply_add(uuid, text),
  private.chat_quick_reply_delete(uuid), public.chat_quick_reply_delete(uuid) from public, anon, authenticated;
grant execute on function private.chat_card_send(uuid, uuid, text, uuid, text, uuid),
  public.chat_card_send(uuid, uuid, text, uuid, text, uuid), private.chat_cards_of(uuid), public.chat_cards_of(uuid),
  private.chat_quick_replies_of(uuid), public.chat_quick_replies_of(uuid),
  private.chat_quick_reply_add(uuid, text), public.chat_quick_reply_add(uuid, text),
  private.chat_quick_reply_delete(uuid), public.chat_quick_reply_delete(uuid) to authenticated;
