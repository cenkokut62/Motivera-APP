-- Pushes leave at once instead of waiting for the minute (doc §2.4): a new push row calls the BFF (pg_net), which empties
-- the queue. The minute cron stays as the fallback, so a lost or failed call only means the old delay.

create extension if not exists pg_net with schema extensions;

-- The key of that call is made here and lives only in Vault; the BFF asks whether a key is the right one (push_key_ok).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_key', 'Key of the database when it calls /v1/cron/push')
where not exists (select 1 from vault.secrets where name = 'push_key');

create function public.push_key_ok(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets s
    where s.name = 'push_key' and sha256(convert_to(s.decrypted_secret, 'UTF8')) = sha256(convert_to(p_key, 'UTF8')))
$$;

-- An announcement writes one row per person, each in a statement of its own, so once per statement is not enough:
-- one call per transaction. pg_net sends after the commit, when all the rows are visible.
create function private.call_push_sender()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('motivera.push_called', true), '') = ''
    and exists (select 1 from added where channel = 'push' and status = 'pending') then
    perform net.http_post(
      url := 'https://api.motivera.app/v1/cron/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
        (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_key')),
      timeout_milliseconds := 5000);
    perform set_config('motivera.push_called', '1', true);
  end if;
  return null;
exception when others then
  -- Never at the cost of the request or announcement itself; the cron sends the push.
  raise warning 'push sender not called: %', sqlstate;
  return null;
end
$$;
create trigger outbox_call_push_sender after insert on private.outbox
  referencing new table as added for each statement execute function private.call_push_sender();

-- One answer for a whole batch of sent pushes; failures still go through finish_outbox.
create function public.finish_pushes(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update private.outbox set status = 'sent', sent_at = now(), last_error = null
  where id = any (p_ids) and channel = 'push' and status = 'pending'
$$;

revoke all on function public.push_key_ok(text), private.call_push_sender(), public.finish_pushes(uuid[])
  from public, anon, authenticated;
grant execute on function public.push_key_ok(text), public.finish_pushes(uuid[]) to service_role;

-- "own": a flow message about the person's own request is titled differently from one about somebody else's.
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
        where m.user_id = e.user_id and m.topic = private.push_topic(new.kind)))
    -- Many colleagues write on the same day: one push an hour, every one of them stays in the app.
    and (new.kind <> 'congratulation' or not exists (select 1 from private.outbox o
      where o.tenant_id = new.tenant_id and o.channel = 'push' and o.template = 'congratulation'
        and o.recipient ->> 'employee_id' = new.employee_id::text and o.created_at > now() - interval '1 hour')) then
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (new.tenant_id, new.run_id,
      -- The hour in the key stops two that arrive at the same moment.
      case when new.kind = 'congratulation'
        then 'push:congratulation:' || new.employee_id || ':' || floor(extract(epoch from now()) / 3600)
        else 'push:' || new.id end, 'push', new.kind,
      jsonb_build_object('employee_id', new.employee_id),
      jsonb_strip_nulls(jsonb_build_object('decision', new.data -> 'decision', 'title', new.data -> 'title',
        'announcement_id', new.data -> 'announcement_id', 'celebration', new.data -> 'celebration',
        'task_id', new.data -> 'task_id', 'own', new.data -> 'own')))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;

-- The offer also says until when the person can decide.
create or replace function private.flow_open_exception(p_run public.flow_runs, p_node_id text, p_node jsonb, p_viol jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_due timestamptz := now() + make_interval(hours => coalesce((p_node ->> 'wait_hours')::numeric, 48)::int);
begin
  insert into public.flow_exceptions (tenant_id, run_id, step_seq, node_id, employee_id, violations, due_at)
  values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, p_run.subject_employee_id, p_viol, v_due);
  perform private.notify_employee(p_run.tenant_id, p_run.subject_employee_id, 'exception_offered', p_run.id,
    jsonb_build_object('violations', p_viol, 'due_at', v_due));
end
$$;
