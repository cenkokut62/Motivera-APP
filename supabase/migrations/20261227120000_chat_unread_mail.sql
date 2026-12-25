-- A panel user who has left a chat message unread for an hour gets one e-mail a day, without the text or the sender.
create function private.run_chat_unread(p_now timestamptz default now())
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  select distinct m.tenant_id,
    'chat_unread:' || m.tenant_id || ':' || m.user_id || ':' || (p_now at time zone 'Europe/Istanbul')::date,
    'email', 'chat_unread', jsonb_build_object('user_id', m.user_id), '{}'::jsonb
  from private.chat_members m
  join public.tenants t on t.id = m.tenant_id and t.status in ('trial', 'active')
  join public.tenant_members tm on tm.tenant_id = m.tenant_id and tm.user_id = m.user_id
  where not m.muted and private.tenant_has_feature(m.tenant_id, 'chat')
    and exists (select 1 from private.chat_messages x
      where x.conversation_id = m.conversation_id and x.author_id is distinct from m.user_id
        and x.event is null and x.deleted_at is null and x.created_at > m.last_read_at
        and x.created_at between p_now - interval '2 days' and p_now - interval '1 hour')
  on conflict (idempotency_key) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function private.run_chat_unread(timestamptz) from public, anon, authenticated;

-- Working hours only (Türkiye is UTC+3): nobody is mailed about a chat at night.
select cron.schedule('chat-unread-mail', '15 6-16 * * *', 'select private.run_chat_unread()');
