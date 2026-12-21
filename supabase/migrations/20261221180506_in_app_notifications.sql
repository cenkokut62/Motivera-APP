-- In-app notifications (Faz 2, doc §12 "uygulama içi bildirim merkezi").
-- Decisions 2026-12-21:
-- * One row per person and event (public.notifications): kind + small data object; the text is built
--   by the client (panel today, mobile later), so wording changes need no migration.
-- * Written by the engine itself next to the outbox rows: approval requested, reminder, escalated
--   (to the late approver), decided (to the requester), flow failed (to the firm owner).
-- * A person reads only their own rows (their card's user) and may only set read_at. Realtime pushes
--   new rows to the open panel (RLS applies). Rows are deleted after 90 days (read ones after 30).
-- * data holds the flow name and the requester's name, both already visible to the recipient.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid not null,
  kind text not null check (kind in ('approval_requested', 'approval_reminder', 'approval_escalated',
    'approval_decided', 'flow_failed')),
  run_id uuid references public.flow_runs (id) on delete cascade,
  data jsonb not null default '{}',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index notifications_inbox on public.notifications (employee_id, created_at desc);
create index notifications_tenant on public.notifications (tenant_id);
create index notifications_run on public.notifications (run_id);

create function private.is_my_employee(p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e where e.id = p_employee and e.user_id = (select auth.uid()))
$$;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy "people read their own notifications" on public.notifications for select to authenticated
  using (private.is_my_employee(employee_id));
create policy "people mark their own notifications read" on public.notifications for update to authenticated
  using (private.is_my_employee(employee_id)) with check (private.is_my_employee(employee_id));

alter publication supabase_realtime add table public.notifications;

create function private.notify_employee(p_tenant uuid, p_employee uuid, p_kind text, p_run uuid,
  p_data jsonb default '{}')
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (tenant_id, employee_id, kind, run_id, data)
  select p_tenant, p_employee, p_kind, p_run,
    coalesce(p_data, '{}') || jsonb_build_object('flow_name', f.name,
      'subject_name', nullif(btrim(coalesce(s.first_name || ' ' || s.last_name, '')), ''))
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where r.id = p_run and p_employee is not null
$$;

create function private.notifications_cleanup()
returns int
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.notifications
    where created_at < now() - interval '90 days' or (read_at is not null and read_at < now() - interval '30 days')
    returning 1)
  select count(*)::int from gone
$$;

revoke all on function private.is_my_employee(uuid), private.notify_employee(uuid, uuid, text, uuid, jsonb),
  private.notifications_cleanup() from public, anon, authenticated;
grant execute on function private.is_my_employee(uuid) to authenticated;

select cron.schedule('notifications-cleanup', '17 3 * * *', 'select private.notifications_cleanup()');

create or replace function private.flow_open_approval(p_run public.flow_runs, p_node_id text, p_node jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[] := private.flow_approvers(p_run, p_node);
  v_id uuid;
begin
  if coalesce(array_length(v_ids, 1), 0) = 0 then
    raise exception '"%" onay düğümünde onaylayıcı bulunamadı', p_node_id using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, due_at)
    values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, v_id,
      private.flow_approval_due(p_node, p_run.tenant_id, v_id, now()));
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (p_run.tenant_id, p_run.id, p_run.id || ':' || p_run.seq || ':approval:' || v_id, 'email',
      'approval_requested', jsonb_build_object('employee_id', v_id), jsonb_build_object('run_id', p_run.id))
    on conflict (idempotency_key) do nothing;
    perform private.notify_employee(p_run.tenant_id, v_id, 'approval_requested', p_run.id);
  end loop;
  return jsonb_build_object('approvers', to_jsonb(v_ids), 'quorum', coalesce(p_node ->> 'quorum', 'any'));
end
$$;

create or replace function private.flow_apply_decision(p_approval_id uuid, p_approve boolean, p_comment text, p_auto boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_final text;
begin
  select * into v_a from public.flow_approvals where id = p_approval_id for update;
  if v_a.status <> 'pending' then
    raise exception 'Bu onay zaten verildi' using errcode = '22023';
  end if;
  select * into v_run from public.flow_runs where id = v_a.run_id for update;
  if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
    raise exception 'Bu talep artık onay beklemiyor' using errcode = '22023';
  end if;
  update public.flow_approvals
  set status = case when p_approve then 'approved' else 'rejected' end, comment = p_comment,
    decided_at = now(), auto = p_auto, due_at = null
  where id = v_a.id;
  select v.definition -> 'nodes' -> v_a.node_id into v_node
  from public.flow_versions v where v.id = v_run.flow_version_id;
  v_final := case
    when not p_approve then 'rejected'
    when coalesce(v_node ->> 'quorum', 'any') = 'any' then 'approved'
    when exists (select 1 from public.flow_approvals x
      where x.run_id = v_a.run_id and x.step_seq = v_a.step_seq and x.status = 'pending') then null
    else 'approved' end;
  if v_final is null then
    return 'pending';
  end if;
  perform private.notify_employee(v_run.tenant_id, v_run.subject_employee_id, 'approval_decided', v_run.id,
    jsonb_build_object('decision', v_final, 'auto', p_auto));
  update public.flow_approvals set status = 'cancelled', due_at = null
  where run_id = v_a.run_id and step_seq = v_a.step_seq and status = 'pending';
  insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
  values (v_run.id, v_run.tenant_id, v_run.seq + 1, v_a.node_id, 'approval_decision',
    jsonb_build_object('decision', v_final) || case when p_auto then '{"auto": true}'::jsonb else '{}'::jsonb end);
  update public.flow_runs set seq = seq + 1, status = 'running' where id = v_run.id;
  perform private.flow_advance(v_run.id, v_node ->> v_final);
  return v_final;
end
$$;

create or replace function private.flow_fail(p_run uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  update public.flow_runs set status = 'failed', error = p_error, ended_at = now()
  where id = p_run and status in ('running', 'waiting')
  returning tenant_id into v_tenant;
  if v_tenant is null then
    return;
  end if;
  update public.flow_approvals set status = 'cancelled', due_at = null where run_id = p_run and status = 'pending';
  insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient)
  values (v_tenant, p_run, p_run || ':failed', 'email', 'flow_failed', '{"tenant_owner": true}')
  on conflict (idempotency_key) do nothing;
  perform private.notify_employee(v_tenant,
    (select e.id from public.tenants t join public.employees e on e.user_id = t.owner_user_id and e.tenant_id = t.id
      where t.id = v_tenant), 'flow_failed', p_run);
end
$$;

create or replace function private.flow_approval_tick(p_limit int default 100)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_act text;
  v_new uuid;
  v_done int := 0;
  v_attempts int;
begin
  for v_a in
    select a.* from public.flow_approvals a
    join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
    where a.status = 'pending' and a.due_at <= now()
    order by a.due_at
    limit p_limit
    for update of a skip locked
  loop
    begin
      select * into v_run from public.flow_runs where id = v_a.run_id for update;
      if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
        update public.flow_approvals set status = 'cancelled', due_at = null where id = v_a.id;
      else
        select v.definition -> 'nodes' -> v_a.node_id into v_node
        from public.flow_versions v where v.id = v_run.flow_version_id;
        v_act := coalesce(v_node ->> 'on_timeout', 'escalate');
        if v_act = 'remind' then
          insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
          values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':remind:' || v_a.approver_employee_id,
            'email', 'approval_reminder', jsonb_build_object('employee_id', v_a.approver_employee_id),
            jsonb_build_object('run_id', v_a.run_id))
          on conflict (idempotency_key) do nothing;
          update public.flow_approvals set due_at = null where id = v_a.id;
          perform private.notify_employee(v_a.tenant_id, v_a.approver_employee_id, 'approval_reminder', v_a.run_id);
        elsif v_act in ('approve', 'reject') then
          perform private.flow_apply_decision(v_a.id, v_act = 'approve', null, true);
        else
          v_new := case when v_a.level >= 5 then null
            else private.flow_substitute(private.flow_upper(v_a.approver_employee_id), v_run.subject_employee_id) end;
          if v_new is null then
            perform private.flow_fail(v_a.run_id, 'Onay süresi doldu ve üstte onaylayıcı yok');
          else
            update public.flow_approvals set status = 'escalated', due_at = null where id = v_a.id;
            perform private.notify_employee(v_a.tenant_id, v_a.approver_employee_id, 'approval_escalated', v_a.run_id);
            -- Someone already asked in this step (the upper is among the approvers) is not asked twice.
            if not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
              and x.step_seq = v_a.step_seq and x.approver_employee_id = v_new) then
              insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level, due_at)
              values (v_a.tenant_id, v_a.run_id, v_a.step_seq, v_a.node_id, v_new, v_a.level + 1,
                private.flow_approval_due(v_node, v_a.tenant_id, v_new, now()));
              insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
              values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':approval:' || v_new, 'email',
                'approval_requested', jsonb_build_object('employee_id', v_new), jsonb_build_object('run_id', v_a.run_id))
              on conflict (idempotency_key) do nothing;
              perform private.notify_employee(v_a.tenant_id, v_new, 'approval_requested', v_a.run_id);
            elsif not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
              and x.step_seq = v_a.step_seq and x.status = 'pending') then
              perform private.flow_fail(v_a.run_id, 'Onay süresi doldu ve bekleyen onaylayıcı kalmadı');
            end if;
          end if;
        end if;
      end if;
      v_done := v_done + 1;
    exception when others then
      update public.flow_approvals set attempts = attempts + 1, due_at = now() + interval '5 minutes'
      where id = v_a.id returning attempts into v_attempts;
      if v_attempts >= 5 then
        perform private.flow_fail(v_a.run_id, left(sqlstate || ' ' || sqlerrm, 500));
      end if;
    end;
  end loop;
  return v_done;
end
$$;
