-- Push preferences (doc §12, decision 2026-12-23): a person switches phone notifications off by group.
-- The in-app notification always arrives. Waiting approvals and other kinds without a group cannot be switched off.
-- The choice belongs to the person's account, so it holds on all their phones and in all their firms.

-- A row means "off"; a new group starts on for everyone.
create table private.push_mutes (
  user_id uuid not null references auth.users (id) on delete cascade,
  topic text not null check (topic in ('requests', 'announcements', 'celebrations', 'documents', 'tasks')),
  primary key (user_id, topic)
);
alter table private.push_mutes enable row level security;

/** The group of a notification kind; null: always sent. */
create function private.push_topic(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('approval_decided', 'exception_offered', 'rules_rejected', 'flow_message', 'request_completed')
      then 'requests'
    when p_kind in ('announcement', 'announcement_reminder') then 'announcements'
    when p_kind = 'celebration' then 'celebrations'
    when p_kind in ('document_ack', 'document_expiring', 'document_reminder', 'asset_assigned') then 'documents'
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment') then 'tasks'
  end
$$;

create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
    where e.id = new.employee_id
      and not exists (select 1 from private.push_mutes m
        where m.user_id = e.user_id and m.topic = private.push_topic(new.kind))) then
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (new.tenant_id, new.run_id, 'push:' || new.id, 'push', new.kind,
      jsonb_build_object('employee_id', new.employee_id),
      jsonb_strip_nulls(jsonb_build_object('decision', new.data -> 'decision', 'title', new.data -> 'title',
        'announcement_id', new.data -> 'announcement_id', 'celebration', new.data -> 'celebration',
        'task_id', new.data -> 'task_id')))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;

create function private.my_push_topics()
returns table (topic text, enabled boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.topic, not exists (select 1 from private.push_mutes m
    where m.user_id = (select auth.uid()) and m.topic = t.topic)
  from unnest(array['requests', 'announcements', 'celebrations', 'documents', 'tasks']) with ordinality t(topic, n)
  where (select auth.uid()) is not null
  order by t.n
$$;

create function private.set_push_topic(p_topic text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_enabled then
    delete from private.push_mutes where user_id = (select auth.uid()) and topic = p_topic;
  else
    insert into private.push_mutes (user_id, topic) values ((select auth.uid()), p_topic) on conflict do nothing;
  end if;
end
$$;

create function public.my_push_topics()
returns table (topic text, enabled boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_push_topics() $$;
create function public.set_push_topic(p_topic text, p_enabled boolean) returns void
language sql security invoker set search_path = ''
as $$ select private.set_push_topic(p_topic, p_enabled) $$;

revoke all on function private.push_topic(text), private.my_push_topics(), private.set_push_topic(text, boolean),
  public.my_push_topics(), public.set_push_topic(text, boolean) from public, anon, authenticated;
grant execute on function private.my_push_topics(), private.set_push_topic(text, boolean),
  public.my_push_topics(), public.set_push_topic(text, boolean) to authenticated;
