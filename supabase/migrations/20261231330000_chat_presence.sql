-- Chat: who is away on approved leave, who is online, and the messages that mention me.
-- * The firm switches the leave status on (tenants.chat_leave_status, off by default). Colleagues learn only that
--   somebody is away and the day they are back: never the kind of leave, its start or a note.
-- * Online status is Realtime Presence on its own topic. Nothing is stored.

alter table public.tenants add column chat_leave_status boolean not null default false;
grant update (chat_leave_status) on public.tenants to authenticated;

-- Approved full-day leave of the people with panel access. Half-day and hourly leave do not count.
create function private.approved_leave(p_tenant_id uuid)
returns table (user_id uuid, f date, t date)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id,
    private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'from'),
    private.try_date(private.flow_eval(n.node -> 'range', r.context) ->> 'to')
  from public.employees e
  join public.flow_runs r on r.subject_employee_id = e.id and r.status = 'completed' and r.outcome = 'approved'
  join public.flow_versions v on v.id = r.flow_version_id
  cross join lateral (select jsonb_path_query_first(v.definition, '$.nodes.* ? (@.type == "read" && @.source == "leave")') as node) n
  where e.tenant_id = p_tenant_id and e.user_id in (select private.chat_users(p_tenant_id)) and n.node is not null
    and not coalesce(private.flow_eval(n.node -> 'half', r.context) = 'true'::jsonb, false)
    and nullif(private.flow_eval(n.node -> 'start', r.context) #>> '{}', '') is null
$$;
revoke all on function private.approved_leave(uuid) from public, anon, authenticated;

-- People with panel access who are on an approved full-day leave today.
-- shortcut: an approved leave cannot be cancelled or shortened in the product; follow it here when it can.
create function private.chat_leave(p_tenant_id uuid)
returns table (user_id uuid, back_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  perform private.require_chat_user(p_tenant_id);
  if not (select t.chat_leave_status from public.tenants t where t.id = p_tenant_id)
      or not private.tenant_has_feature(p_tenant_id, 'leave') then
    return;
  end if;
  -- Back on the first working day that no approved leave covers; unknown when that is over two months away.
  for user_id, back_on in
  select distinct l.user_id, null::date from private.approved_leave(p_tenant_id) l where v_today between l.f and l.t
  loop
    for i in 1..62 loop
      if private.leave_work_days(p_tenant_id, (select e.id from public.employees e
            where e.tenant_id = p_tenant_id and e.user_id = chat_leave.user_id limit 1), v_today + i, v_today + i) > 0
          and not exists (select 1 from private.approved_leave(p_tenant_id) o
            where o.user_id = chat_leave.user_id and v_today + i between o.f and o.t) then
        back_on := v_today + i;
        exit;
      end if;
    end loop;
    return next;
  end loop;
end
$$;

-- Same shape as chat_search: the newest messages that mention the caller.
create function private.chat_mentions(p_tenant_id uuid)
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
  from private.chat_members m
  join private.chat_messages x on x.conversation_id = m.conversation_id and x.created_at >= m.joined_at
  where m.user_id = v_me and m.tenant_id = p_tenant_id and x.deleted_at is null and v_me = any (x.mentions)
    and x.author_id is distinct from v_me
  order by x.created_at desc limit 50;
end
$$;

create function public.chat_leave(p_tenant_id uuid)
returns table (user_id uuid, back_on date)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_leave(p_tenant_id) $$;

create function public.chat_mentions(p_tenant_id uuid)
returns table (id uuid, conversation_id uuid, author_name text, body text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_mentions(p_tenant_id) $$;

create function private.can_join_online_topic(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.user_tenant_ids() t
    where p_topic = 'tenant:' || t || ':online' and (select auth.uid()) in (select private.chat_users(t)))
$$;

-- Realtime refuses a private channel its reader may not read broadcasts of; nobody may send one here.
create policy "chat users see who is online"
  on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence')
    and private.can_join_online_topic((select realtime.topic())));
create policy "chat users say they are online"
  on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'presence' and private.can_join_online_topic((select realtime.topic())));

revoke all on function private.chat_leave(uuid), public.chat_leave(uuid), private.chat_mentions(uuid),
  public.chat_mentions(uuid), private.can_join_online_topic(text) from public, anon;
grant execute on function private.chat_leave(uuid), public.chat_leave(uuid), private.chat_mentions(uuid),
  public.chat_mentions(uuid), private.can_join_online_topic(text) to authenticated;
