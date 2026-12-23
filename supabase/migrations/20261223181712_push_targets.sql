-- Push: the ids that say which screen a tapped push opens. claim_push hands the row's data to the BFF as it is, but
-- queue_push kept only decision and title, so announcement_id and celebration never reached the phone either.
-- Ids and the celebration kind only: no person data goes to the queue or the push service.
create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
    where e.id = new.employee_id) then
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
