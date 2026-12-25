-- Doc §8.1-8.2 gaps: hand an overdue approval to a role, repeat the reminder, wait until something happens,
-- and archive a flow that has already run (its history stays).

-- Replaces one piece of a function's source; fails the migration when the piece is not there.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

alter table public.flow_approvals add column reminders int not null default 0;

select pg_temp.patch('private.flow_validate_nodes(jsonb)',
  $a$        if (v_node ? 'seconds') = (v_node ? 'until') then
          raise exception '"%" bekleme düğümü ya süre ya tarih içermeli', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'seconds', v_node -> 'until'));$a$,
  $b$        if v_node ? 'event' then
          if coalesce(v_node ->> 'event', '') not in ('assets_returned', 'documents_acknowledged')
            or v_node ? 'seconds' or v_node ? 'until' then
            raise exception '"%" bekleme düğümünde olay geçersiz', v_id using errcode = '22023';
          end if;
        else
          if (v_node ? 'seconds') = (v_node ? 'until') then
            raise exception '"%" bekleme düğümü ya süre ya tarih içermeli', v_id using errcode = '22023';
          end if;
          perform private.flow_check_expr(coalesce(v_node -> 'seconds', v_node -> 'until'));
        end if;$b$);

select pg_temp.patch('private.flow_validate_nodes(jsonb)',
  $a$        if coalesce(v_node ->> 'on_timeout', 'escalate') not in ('escalate', 'approve', 'reject', 'remind') then
          raise exception '"%" onay düğümünde süre aşımı davranışı geçersiz', v_id using errcode = '22023';
        end if;$a$,
  $b$        if coalesce(v_node ->> 'on_timeout', 'escalate') not in ('escalate', 'approve', 'reject', 'remind', 'role') then
          raise exception '"%" onay düğümünde süre aşımı davranışı geçersiz', v_id using errcode = '22023';
        end if;
        if v_node ->> 'on_timeout' = 'role'
          and coalesce(v_node ->> 'timeout_role', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception '"%" onay düğümünde süre dolunca sorulacak rol seçilmemiş', v_id using errcode = '22023';
        end if;
        if v_node ? 'repeat_hours' and (v_node ->> 'on_timeout' is distinct from 'remind'
          or jsonb_typeof(v_node -> 'repeat_hours') <> 'number'
          or (v_node ->> 'repeat_hours')::numeric not between 1 and 720) then
          raise exception '"%" onay düğümünde hatırlatma aralığı 1–720 saat olmalı', v_id using errcode = '22023';
        end if;$b$);

-- Repeat: the same reminder again every repeat_hours, ten times at most.
select pg_temp.patch('private.flow_approval_tick(integer)',
  $a$v_a.run_id || ':' || v_a.step_seq || ':remind:' || v_a.approver_employee_id,$a$,
  $b$v_a.run_id || ':' || v_a.step_seq || ':remind:' || v_a.approver_employee_id || ':' || v_a.reminders,$b$);
select pg_temp.patch('private.flow_approval_tick(integer)',
  $a$          update public.flow_approvals set due_at = null where id = v_a.id;
          perform private.notify_employee(v_a.tenant_id, v_a.approver_employee_id, 'approval_reminder', v_a.run_id);$a$,
  $b$          update public.flow_approvals set reminders = reminders + 1,
            due_at = case when v_node ? 'repeat_hours' and reminders < 9 then private.flow_approval_due(
              jsonb_set(v_node, '{sla,hours}', v_node -> 'repeat_hours'), v_a.tenant_id, v_a.approver_employee_id, now()) end
          where id = v_a.id;
          perform private.notify_employee(v_a.tenant_id, v_a.approver_employee_id, 'approval_reminder', v_a.run_id);$b$);

-- Role: everyone holding it is asked, without a further deadline.
create function private.flow_ask_role(p_a public.flow_approvals, p_run public.flow_runs, p_node jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_new uuid;
begin
  for v_new in
    select distinct private.flow_substitute(p, p_run.subject_employee_id)
    from unnest(private.flow_people(p_run, jsonb_build_object('kind', 'role', 'id', p_node ->> 'timeout_role'))) p
  loop
    continue when v_new is null or exists (select 1 from public.flow_approvals x where x.run_id = p_a.run_id
      and x.step_seq = p_a.step_seq and x.approver_employee_id = v_new);
    insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level, due_at)
    values (p_a.tenant_id, p_a.run_id, p_a.step_seq, p_a.node_id, v_new, least(p_a.level + 1, 5), null);
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (p_a.tenant_id, p_a.run_id, p_a.run_id || ':' || p_a.step_seq || ':approval:' || v_new, 'email',
      'approval_requested', jsonb_build_object('employee_id', v_new), jsonb_build_object('run_id', p_a.run_id))
    on conflict (idempotency_key) do nothing;
    perform private.notify_employee(p_a.tenant_id, v_new, 'approval_requested', p_a.run_id);
  end loop;
  if exists (select 1 from public.flow_approvals x where x.run_id = p_a.run_id and x.step_seq = p_a.step_seq
    and x.status = 'pending' and x.id <> p_a.id) then
    update public.flow_approvals set status = 'escalated', due_at = null where id = p_a.id;
    perform private.notify_employee(p_a.tenant_id, p_a.approver_employee_id, 'approval_escalated', p_a.run_id);
  else
    perform private.flow_fail(p_a.run_id, 'Onay süresi doldu ve seçilen rolde sorulacak kimse yok');
  end if;
end
$$;
select pg_temp.patch('private.flow_approval_tick(integer)',
  $a$        elsif v_act in ('approve', 'reject') then$a$,
  $b$        elsif v_act = 'role' then
          perform private.flow_ask_role(v_a, v_run, v_node);
        elsif v_act in ('approve', 'reject') then$b$);

-- Waiting for an event: looked at hourly until it has happened.
create function private.flow_event_met(p_tenant uuid, p_employee uuid, p_event text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case p_event
    when 'assets_returned' then not exists (select 1 from public.asset_assignments a
      where a.tenant_id = p_tenant and a.employee_id = p_employee and a.returned_at is null)
    when 'documents_acknowledged' then not exists (select 1 from public.company_documents d
      where d.tenant_id = p_tenant and d.status = 'active' and d.requires_ack
        and (not exists (select 1 from public.document_targets t where t.document_id = d.id)
          or private.document_targets_employee(d.id, p_employee))
        and not exists (select 1 from public.document_acks k where k.document_id = d.id
          and k.version = d.current_version and k.employee_id = p_employee))
  end
$$;
select pg_temp.patch('private.flow_advance(uuid,text)',
  $a$        v_due := case when v_node ? 'seconds'$a$,
  $b$        if v_node ? 'event' and v_run.subject_employee_id is null then
          raise exception '"%" bekleme düğümü için akışın ilgili kişisi yok', v_cur using errcode = '22023';
        end if;
        v_due := case when v_node ? 'event' then now()
          when v_node ? 'seconds'$b$);
select pg_temp.patch('private.flow_tick(integer)',
  $a$        v_next := v_node ->> 'next';
        v_child := null;$a$,
  $b$        if v_node ? 'event' and not private.flow_event_met(v_run.tenant_id, v_run.subject_employee_id, v_node ->> 'event') then
          update private.flow_jobs set due_at = now() + interval '1 hour' where id = v_job.id;
          continue;
        end if;
        v_next := v_node ->> 'next';
        v_child := null;$b$);
revoke all on function private.flow_ask_role(public.flow_approvals, public.flow_runs, jsonb),
  private.flow_event_met(uuid, uuid, text) from public, anon, authenticated;

-- Archive: no new runs, the ones in progress finish, the history stays. The name is freed.
alter table public.flows add column archived_at timestamptz;

create function private.archive_flow(p_flow_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_flow public.flows;
begin
  select * into v_flow from public.flows where id = p_flow_id for update;
  if v_flow.id is null or not private.has_permission(v_flow.tenant_id, 'flows.manage') then
    raise exception 'flows.manage required' using errcode = '42501';
  end if;
  if exists (select 1 from public.flow_versions v, jsonb_each(v.definition -> 'nodes') n
    where v.tenant_id = v_flow.tenant_id and v.status = 'published' and v.flow_id <> p_flow_id
      and n.value ->> 'flow_id' = p_flow_id::text) then
    raise exception 'Bu akışı başka bir akış çağırıyor; önce o adımı kaldırın' using errcode = 'P0001';
  end if;
  update public.flow_versions set status = 'archived' where flow_id = p_flow_id and status = 'published';
  delete from public.flow_versions where flow_id = p_flow_id and status = 'draft';
  update public.flows set archived_at = now(), enabled = false,
    name = left(name, 75) || ' (arşiv ' || to_char(now() at time zone 'Europe/Istanbul', 'DD.MM.YY HH24:MI') || ')'
  where id = p_flow_id and archived_at is null;
end
$$;
create function public.archive_flow(p_flow_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.archive_flow(p_flow_id) $$;
revoke all on function private.archive_flow(uuid), public.archive_flow(uuid) from public, anon;
grant execute on function private.archive_flow(uuid), public.archive_flow(uuid) to authenticated;

-- The subject's photo on the approval list, only for a card the approver may already see.
create function private.approval_photos(p_tenant_id uuid)
returns table (approval_id uuid, avatar_path text)
language sql stable security definer set search_path = ''
as $$
  select a.id, s.avatar_path
  from public.flow_approvals a
  join public.employees me on me.id = a.approver_employee_id and me.user_id = (select auth.uid())
  join public.flow_runs r on r.id = a.run_id
  join public.employees s on s.id = r.subject_employee_id
  where a.tenant_id = p_tenant_id and a.status = 'pending' and s.avatar_path is not null
    and private.can_on_employee(s.id, 'employees.view')
$$;
create function public.approval_photos(p_tenant_id uuid)
returns table (approval_id uuid, avatar_path text)
language sql stable security invoker set search_path = ''
as $$ select * from private.approval_photos(p_tenant_id) $$;
revoke all on function private.approval_photos(uuid), public.approval_photos(uuid) from public, anon;
grant execute on function private.approval_photos(uuid), public.approval_photos(uuid) to authenticated;
