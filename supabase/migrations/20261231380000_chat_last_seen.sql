-- Chat: "last seen" in direct conversations. The panel pings while it is open; only the other person of a direct
-- conversation reads the time.
create table private.chat_presence_marks (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index chat_presence_marks_user on private.chat_presence_marks (user_id);
alter table private.chat_presence_marks enable row level security;
revoke all on private.chat_presence_marks from public, anon, authenticated;

create function private.chat_ping(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.require_chat_user(p_tenant_id);
begin
  insert into private.chat_presence_marks (tenant_id, user_id) values (p_tenant_id, v_me)
  on conflict (tenant_id, user_id) do update set seen_at = now();
end
$$;

create function private.chat_last_seen(p_conversation_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me private.chat_members := private.my_chat(p_conversation_id);
begin
  return (select p.seen_at from private.chat_conversations c
    join private.chat_members m on m.conversation_id = c.id and m.user_id <> me.user_id
    join private.chat_presence_marks p on p.tenant_id = c.tenant_id and p.user_id = m.user_id
    where c.id = me.conversation_id and c.direct_key is not null);
end
$$;

create function public.chat_ping(p_tenant_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_ping(p_tenant_id) $$;
create function public.chat_last_seen(p_conversation_id uuid)
returns timestamptz
language sql stable security invoker set search_path = ''
as $$ select private.chat_last_seen(p_conversation_id) $$;

revoke all on function private.chat_ping(uuid), public.chat_ping(uuid), private.chat_last_seen(uuid),
  public.chat_last_seen(uuid) from public, anon, authenticated;
grant execute on function private.chat_ping(uuid), public.chat_ping(uuid), private.chat_last_seen(uuid),
  public.chat_last_seen(uuid) to authenticated;
