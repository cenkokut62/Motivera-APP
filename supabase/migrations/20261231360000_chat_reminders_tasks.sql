-- Chat: "remind me" on a message, and tasks made from a message.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create table private.chat_reminders (
  message_id uuid not null references private.chat_messages (id) on delete cascade,
  user_id uuid not null,
  remind_at timestamptz not null,
  primary key (message_id, user_id)
);
create index chat_reminders_due on private.chat_reminders (remind_at);

-- The title is what the creator typed, never a copy of the message. The task outlives its message.
create table private.chat_tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  conversation_id uuid not null references private.chat_conversations (id) on delete cascade,
  message_id uuid references private.chat_messages (id) on delete set null,
  created_by uuid not null,
  assignee_id uuid not null,
  title text not null check (length(title) between 1 and 200),
  due_on date,
  done_at timestamptz,
  done_by uuid,
  created_at timestamptz not null default clock_timestamp()
);
create index chat_tasks_conversation on private.chat_tasks (conversation_id);
create index chat_tasks_message on private.chat_tasks (message_id);
create index chat_tasks_assignee on private.chat_tasks (tenant_id, assignee_id) where done_at is null;
alter table private.chat_reminders enable row level security;
alter table private.chat_tasks enable row level security;
revoke all on private.chat_reminders, private.chat_tasks from public, anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over', 'training_expiring', 'survey_open', 'performance_stage',
  'policy_reminder', 'policy_review', 'request_message', 'survey_reminder', 'chat_reminder', 'chat_task'));

------------------------------------------------------------------------------
-- Reminders
-- null takes the reminder away.
create function private.chat_remind(p_message_id uuid, p_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
begin
  if p_at is null then
    delete from private.chat_reminders where message_id = x.id and user_id = (select auth.uid());
    return;
  end if;
  if p_at <= now() or p_at > now() + interval '1 year' then
    raise exception 'Hatırlatma zamanı gelecekte ve en çok bir yıl sonra olmalı' using errcode = '22023';
  end if;
  insert into private.chat_reminders (message_id, user_id, remind_at) values (x.id, (select auth.uid()), p_at)
  on conflict (message_id, user_id) do update set remind_at = excluded.remind_at;
end
$$;

create function private.chat_reminders_of(p_conversation_id uuid)
returns table (message_id uuid, remind_at timestamptz)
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
  select r.message_id, r.remind_at from private.chat_reminders r
  join private.chat_messages x on x.id = r.message_id
  where x.conversation_id = me.conversation_id and r.user_id = me.user_id;
end
$$;

-- Whoever left, lost access or cannot see the message any more is not told; the reminder goes either way.
create function private.run_chat_reminders(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  with due as (
    delete from private.chat_reminders where remind_at <= p_now returning message_id, user_id
  )
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select x.tenant_id, e.id, 'chat_reminder', jsonb_build_object('conversation', x.conversation_id, 'message', x.id)
  from due d
  join private.chat_messages x on x.id = d.message_id and x.deleted_at is null
  join private.chat_members m on m.conversation_id = x.conversation_id and m.user_id = d.user_id
    and x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)
  join public.employees e on e.tenant_id = x.tenant_id and e.user_id = d.user_id and e.status <> 'left'
  where d.user_id in (select private.chat_users(x.tenant_id));
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

------------------------------------------------------------------------------
-- Tasks
create function private.chat_task_create(p_message_id uuid, p_title text, p_assignee uuid, p_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
  v_me uuid := (select auth.uid());
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_id uuid;
begin
  if v_title is null or length(v_title) > 200 then
    raise exception 'Görev başlığı 1 ile 200 karakter arasında olmalı' using errcode = '22023';
  end if;
  if (select c.send_admins_only from private.chat_conversations c where c.id = x.conversation_id)
      and not private.chat_manageable(x.conversation_id, v_me) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- The assignee must be able to open the message.
  if not exists (select 1 from private.chat_members m where m.conversation_id = x.conversation_id
      and m.user_id = p_assignee and x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)
      and m.user_id in (select private.chat_users(x.tenant_id))) then
    raise exception 'Bu kişi mesajı göremiyor, görev verilemez' using errcode = '22023';
  end if;
  insert into private.chat_tasks (tenant_id, conversation_id, message_id, created_by, assignee_id, title, due_on)
  values (x.tenant_id, x.conversation_id, x.id, v_me, p_assignee, v_title, p_due_on)
  returning id into v_id;
  if p_assignee <> v_me then
    insert into public.notifications (tenant_id, employee_id, kind, data)
    select x.tenant_id, e.id, 'chat_task', jsonb_build_object('conversation', x.conversation_id, 'message', x.id,
      'title', v_title, 'from', private.chat_name(x.tenant_id, v_me))
    from public.employees e where e.tenant_id = x.tenant_id and e.user_id = p_assignee and e.status <> 'left';
  end if;
  perform private.chat_emit(x.conversation_id, 'change');
  return v_id;
end
$$;

-- Tasks on the messages of one conversation, for its members.
create function private.chat_tasks_of(p_conversation_id uuid)
returns table (id uuid, message_id uuid, title text, assignee_name text, due_on date, done boolean,
  can_close boolean, can_delete boolean)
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
  select t.id, t.message_id, t.title, private.chat_name(t.tenant_id, t.assignee_id), t.due_on, t.done_at is not null,
    t.done_at is null and me.user_id in (t.assignee_id, t.created_by), me.user_id = t.created_by
  from private.chat_tasks t
  join private.chat_messages x on x.id = t.message_id and x.created_at >= me.joined_at
    and private.chat_in_reach(x.thread_id, me.joined_at)
  where t.conversation_id = me.conversation_id
  order by t.created_at;
end
$$;

-- Open tasks given to the caller. Conversation and message are empty once they can no longer open it.
create function private.chat_my_tasks(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, message_id uuid, title text, from_name text, due_on date,
  created_at timestamptz)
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
  select t.id, case when x.id is not null and m.user_id is not null then t.conversation_id end,
    case when m.user_id is not null then x.id end, t.title, private.chat_name(t.tenant_id, t.created_by), t.due_on,
    t.created_at
  from private.chat_tasks t
  left join private.chat_messages x on x.id = t.message_id and x.deleted_at is null
  left join private.chat_members m on m.conversation_id = t.conversation_id and m.user_id = v_me
    and x.created_at >= m.joined_at and private.chat_in_reach(x.thread_id, m.joined_at)
  where t.tenant_id = p_tenant_id and t.assignee_id = v_me and t.done_at is null
  order by t.due_on nulls last, t.created_at;
end
$$;

-- The assignee or the creator closes; only the creator deletes.
create function private.chat_task_close(p_task_id uuid, p_delete boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.chat_tasks;
  v_me uuid;
begin
  select * into t from private.chat_tasks where id = p_task_id for update;
  if t.id is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_me := private.require_chat_user(t.tenant_id);
  if v_me <> t.created_by and (p_delete or v_me <> t.assignee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_delete then
    delete from private.chat_tasks where id = t.id;
  else
    update private.chat_tasks set done_at = now(), done_by = v_me where id = t.id and done_at is null;
  end if;
  perform private.chat_emit(t.conversation_id, 'change');
end
$$;

select pg_temp.patch('private.chat_delete(uuid)', 'delete from private.chat_saves where message_id = x.id;',
  'delete from private.chat_saves where message_id = x.id;
  delete from private.chat_reminders where message_id = x.id;');

-- Closed tasks leave with the firm's retention period; open ones stay until someone closes them.
create or replace function private.chat_cleanup()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.chat_messages x using public.tenants t
  where t.id = x.tenant_id and t.chat_retention_months is not null
    and x.created_at < now() - make_interval(months => t.chat_retention_months);
  delete from private.chat_tasks k using public.tenants t
  where t.id = k.tenant_id and t.chat_retention_months is not null and k.done_at is not null
    and k.created_at < now() - make_interval(months => t.chat_retention_months);
$$;

-- Chat notifications stay in the app: there is no push text for them, and a task title is the writer's own words.
-- Like mentions, both stay in the app: no push, and a task title is the writer's own words.
select pg_temp.patch('private.queue_push()', 'new.kind not in (''chat_mention'', ''quota_over'')',
  'new.kind not in (''chat_mention'', ''chat_reminder'', ''chat_task'', ''quota_over'')');

create function public.chat_remind(p_message_id uuid, p_at timestamptz)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_remind(p_message_id, p_at) $$;
create function public.chat_reminders_of(p_conversation_id uuid)
returns table (message_id uuid, remind_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_reminders_of(p_conversation_id) $$;
create function public.chat_task_create(p_message_id uuid, p_title text, p_assignee uuid, p_due_on date default null)
returns uuid
language sql security invoker set search_path = ''
as $$ select private.chat_task_create(p_message_id, p_title, p_assignee, p_due_on) $$;
create function public.chat_tasks_of(p_conversation_id uuid)
returns table (id uuid, message_id uuid, title text, assignee_name text, due_on date, done boolean,
  can_close boolean, can_delete boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_tasks_of(p_conversation_id) $$;
create function public.chat_my_tasks(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, message_id uuid, title text, from_name text, due_on date,
  created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_my_tasks(p_tenant_id) $$;
create function public.chat_task_close(p_task_id uuid, p_delete boolean default false)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_task_close(p_task_id, p_delete) $$;

revoke all on function private.run_chat_reminders(timestamptz),
  private.chat_remind(uuid, timestamptz), public.chat_remind(uuid, timestamptz),
  private.chat_reminders_of(uuid), public.chat_reminders_of(uuid),
  private.chat_task_create(uuid, text, uuid, date), public.chat_task_create(uuid, text, uuid, date),
  private.chat_tasks_of(uuid), public.chat_tasks_of(uuid),
  private.chat_my_tasks(uuid), public.chat_my_tasks(uuid),
  private.chat_task_close(uuid, boolean), public.chat_task_close(uuid, boolean) from public, anon, authenticated;
grant execute on function private.chat_remind(uuid, timestamptz), public.chat_remind(uuid, timestamptz),
  private.chat_reminders_of(uuid), public.chat_reminders_of(uuid),
  private.chat_task_create(uuid, text, uuid, date), public.chat_task_create(uuid, text, uuid, date),
  private.chat_tasks_of(uuid), public.chat_tasks_of(uuid),
  private.chat_my_tasks(uuid), public.chat_my_tasks(uuid),
  private.chat_task_close(uuid, boolean), public.chat_task_close(uuid, boolean) to authenticated;

select cron.schedule('chat-reminders', '* * * * *', 'select private.run_chat_reminders()');
