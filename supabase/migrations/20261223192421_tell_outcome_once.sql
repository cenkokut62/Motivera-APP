-- The requester hears the result once, when the request ends (doc §12). Before, every approval step told them
-- "onaylandı", even when a later approver then rejected.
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

/** Tells the requester how it ended, unless a failed rule or their own "vazgeç" already did. */
create or replace function private.flow_tell_outcome(p_run public.flow_runs, p_outcome text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last jsonb;
  v_decision text;
begin
  -- approval_decided: requests that were already waiting when this rule came were told step by step.
  if exists (select 1 from public.notifications n
      where n.run_id = p_run.id and n.employee_id = p_run.subject_employee_id
        and (n.kind = 'approval_decided' and (p_outcome = 'completed' or n.data ->> 'decision' = p_outcome)
          or n.kind = 'rules_rejected' and p_outcome <> 'approved'))
    or (p_outcome = 'rejected' and exists (select 1 from public.flow_exceptions x
      where x.run_id = p_run.id and x.status = 'declined')) then
    return;
  end if;
  select s.output into v_last from public.flow_run_steps s
  where s.run_id = p_run.id and s.node_type = 'approval_decision' order by s.seq desc limit 1;
  -- A flow that only says "completed" after an approval: the approver's answer is the news.
  v_decision := case when p_outcome = 'completed' then v_last ->> 'decision' else p_outcome end;
  if v_decision is null then
    perform private.notify_employee(p_run.tenant_id, p_run.subject_employee_id, 'request_completed', p_run.id, '{}');
  else
    perform private.notify_employee(p_run.tenant_id, p_run.subject_employee_id, 'approval_decided', p_run.id,
      jsonb_build_object('decision', v_decision, 'auto',
        coalesce(v_last ->> 'decision' = v_decision and (v_last ->> 'auto')::boolean, false)));
  end if;
end
$$;
