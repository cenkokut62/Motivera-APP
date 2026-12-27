-- Chat: a poll is a message whose text is the question, with options and one vote per person.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

create table private.chat_polls (
  message_id uuid primary key references private.chat_messages (id) on delete cascade,
  options text[] not null check (cardinality(options) between 2 and 10)
);
create table private.chat_poll_votes (
  message_id uuid not null references private.chat_polls (message_id) on delete cascade,
  user_id uuid not null,
  choice int not null,
  primary key (message_id, user_id)
);
alter table private.chat_polls enable row level security;
alter table private.chat_poll_votes enable row level security;
revoke all on private.chat_polls, private.chat_poll_votes from public, anon, authenticated;

-- The message goes through chat_send, so who may write, threads and notifications are the same as for any message.
create function private.chat_poll_create(p_conversation_id uuid, p_id uuid, p_question text, p_options text[],
  p_thread uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_options text[];
begin
  select array_agg(btrim(o.label) order by o.n) into v_options
  from unnest(p_options) with ordinality o(label, n) where btrim(o.label) <> '';
  if cardinality(v_options) is null or cardinality(v_options) not between 2 and 10
      or exists (select 1 from unnest(v_options) l where length(l) > 100)
      or (select count(distinct l) from unnest(v_options) l) <> cardinality(v_options) then
    raise exception 'En az 2, en çok 10 farklı seçenek yazın' using errcode = '22023';
  end if;
  -- A retry of the same send changes nothing; an existing ordinary message does not become a poll.
  if exists (select 1 from private.chat_messages x where x.id = p_id) then
    if not exists (select 1 from private.chat_polls p join private.chat_messages x on x.id = p.message_id
        where p.message_id = p_id and x.author_id = (select auth.uid())) then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    return;
  end if;
  perform private.chat_send(p_conversation_id, p_id, p_question, null, '[]'::jsonb, '{}'::uuid[], false, false, p_thread);
  insert into private.chat_polls (message_id, options) values (p_id, v_options) on conflict do nothing;
end
$$;

-- null takes the vote back. Whoever can read the poll votes, also where only admins write.
create function private.chat_vote(p_message_id uuid, p_choice int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x private.chat_messages := private.chat_seen_message(p_message_id);
  v_count int;
begin
  select cardinality(options) into v_count from private.chat_polls where message_id = x.id;
  if v_count is null or p_choice not between 0 and v_count - 1 then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_choice is null then
    delete from private.chat_poll_votes where message_id = x.id and user_id = (select auth.uid());
  else
    insert into private.chat_poll_votes (message_id, user_id, choice) values (x.id, (select auth.uid()), p_choice)
    on conflict (message_id, user_id) do update set choice = excluded.choice;
  end if;
  perform private.chat_emit(x.conversation_id, 'change');
end
$$;

-- Only totals and the caller's own choice leave the database.
create function private.chat_polls_of(p_conversation_id uuid)
returns table (message_id uuid, options text[], counts int[], mine int)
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
  select p.message_id, p.options,
    array(select count(v.user_id)::int from generate_series(0, cardinality(p.options) - 1) i
      left join private.chat_poll_votes v on v.message_id = p.message_id and v.choice = i
      group by i order by i),
    (select v.choice from private.chat_poll_votes v where v.message_id = p.message_id and v.user_id = me.user_id)
  from private.chat_polls p
  join private.chat_messages x on x.id = p.message_id
  where x.conversation_id = me.conversation_id and x.created_at >= me.joined_at
    and private.chat_in_reach(x.thread_id, me.joined_at) and x.deleted_at is null;
end
$$;

-- The question cannot change under the votes, and a deleted poll takes them with it.
select pg_temp.patch('private.chat_edit(uuid,text)', 'if length(v_body) not between 1 and 4000 then',
  'if exists (select 1 from private.chat_polls p where p.message_id = x.id) then
    raise exception ''Anket sorusu değiştirilemez'' using errcode = ''22023'';
  end if;
  if length(v_body) not between 1 and 4000 then');
select pg_temp.patch('private.chat_delete(uuid)', 'delete from private.chat_reminders where message_id = x.id;',
  'delete from private.chat_reminders where message_id = x.id;
  delete from private.chat_polls where message_id = x.id;');

create function public.chat_poll_create(p_conversation_id uuid, p_id uuid, p_question text, p_options text[],
  p_thread uuid default null)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_poll_create(p_conversation_id, p_id, p_question, p_options, p_thread) $$;
create function public.chat_vote(p_message_id uuid, p_choice int)
returns void
language sql security invoker set search_path = ''
as $$ select private.chat_vote(p_message_id, p_choice) $$;
create function public.chat_polls_of(p_conversation_id uuid)
returns table (message_id uuid, options text[], counts int[], mine int)
language sql stable security invoker set search_path = ''
as $$ select * from private.chat_polls_of(p_conversation_id) $$;

revoke all on function private.chat_poll_create(uuid, uuid, text, text[], uuid),
  public.chat_poll_create(uuid, uuid, text, text[], uuid), private.chat_vote(uuid, int), public.chat_vote(uuid, int),
  private.chat_polls_of(uuid), public.chat_polls_of(uuid) from public, anon, authenticated;
grant execute on function private.chat_poll_create(uuid, uuid, text, text[], uuid),
  public.chat_poll_create(uuid, uuid, text, text[], uuid), private.chat_vote(uuid, int), public.chat_vote(uuid, int),
  private.chat_polls_of(uuid), public.chat_polls_of(uuid) to authenticated;
