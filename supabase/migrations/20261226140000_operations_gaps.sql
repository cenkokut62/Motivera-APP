-- Doc §18 gaps: package quota warning (warn only, decision 2026-12-25), retry of failed messages, audit of an HQ
-- staff member's second factor reset.

create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then
    raise exception 'patch text not found in %: %', p_fn, p_old;
  end if;
  execute replace(v, p_old, p_new);
end $$;

------------------------------------------------------------------------------------------------------- quotas
-- Which limits of the firm's package are passed. Nothing is blocked anywhere.
create function private.tenant_quota_over(p_tenant_id uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select array_remove(array[
    case when private.tenant_storage_bytes(p_tenant_id) > p.storage_gb * 1073741824::bigint then 'depolama' end,
    case when (select count(distinct v.flow_id) from public.flow_versions v
      where v.tenant_id = p_tenant_id and v.status = 'published') > p.flow_limit then 'akış sayısı' end,
    case when (select count(*) from private.outbox o where o.tenant_id = p_tenant_id and o.channel = 'sms'
      and o.status = 'sent' and o.created_at >= date_trunc('month', now() at time zone 'Europe/Istanbul')
        at time zone 'Europe/Istanbul') > p.sms_per_month then 'SMS' end], null)
  from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
  where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')
$$;

select pg_temp.patch('private.tenant_health(uuid)', $a$  return jsonb_build_object(
    'level', case$a$, $b$  if cardinality(private.tenant_quota_over(t.id)) > 0 then v_watch := v_watch || 'quota_over'::text; end if;
  return jsonb_build_object(
    'level', case$b$);

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation', 'policy_published', 'task_assigned', 'task_reminder', 'advance_paid',
  'advance_reminder', 'advance_converted', 'advance_document', 'advance_payment', 'iban_requested', 'iban_decided',
  'chat_mention', 'quota_over'));

-- The owner hears of each passed limit once a month.
create function private.run_quota_warnings()
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_count int;
begin
  insert into public.notifications (tenant_id, employee_id, kind, data)
  select t.id, e.id, 'quota_over', jsonb_build_object('items', array_to_string(q.items, ', '))
  from public.tenants t
  join public.employees e on e.tenant_id = t.id and e.user_id = t.owner_user_id and e.status <> 'left'
  cross join lateral (select private.tenant_quota_over(t.id) as items) q
  where t.status in ('trial', 'active') and cardinality(q.items) > 0
    and not exists (select 1 from public.notifications n where n.tenant_id = t.id and n.kind = 'quota_over'
      and n.data ->> 'items' = array_to_string(q.items, ', ')
      and n.created_at >= date_trunc('month', now()));
  get diagnostics v_count = row_count;
  return v_count;
end
$$;
revoke all on function private.tenant_quota_over(uuid), private.run_quota_warnings() from public, anon, authenticated;
select cron.schedule('quota-warnings', '30 6 * * *', 'select private.run_quota_warnings()');

--------------------------------------------------------------------------------------------------- retry
-- E-mail and push only: an SMS costs money and a one-time code is stale by now.
create function private.hq_retry_messages(p_tenant_id uuid, p_channel text, p_template text)
returns int
language plpgsql security definer set search_path = ''
as $$
declare v_count int;
begin
  if not private.hq_has_permission('hq.tenants.manage') then
    raise exception 'hq.tenants.manage required' using errcode = '42501';
  end if;
  if p_channel not in ('email', 'push') then
    raise exception 'Yalnızca e-posta ve anlık bildirim yeniden gönderilir' using errcode = '22023';
  end if;
  update private.outbox set status = 'pending', attempts = 0, next_attempt_at = now()
  where tenant_id = p_tenant_id and channel = p_channel and template = p_template and status = 'failed'
    and created_at > now() - interval '7 days';
  get diagnostics v_count = row_count;
  insert into public.audit_log (tenant_id, actor_user_id, action, table_name, record_id, new_data)
  values (p_tenant_id, (select auth.uid()), 'update', 'outbox', p_tenant_id::text,
    jsonb_build_object('retried', v_count, 'channel', p_channel, 'template', p_template));
  return v_count;
end
$$;
create function public.hq_retry_messages(p_tenant_id uuid, p_channel text, p_template text) returns int
language sql security invoker set search_path = '' as $$ select private.hq_retry_messages(p_tenant_id, p_channel, p_template) $$;
revoke all on function private.hq_retry_messages(uuid, text, text), public.hq_retry_messages(uuid, text, text)
  from public, anon;
grant execute on function private.hq_retry_messages(uuid, text, text), public.hq_retry_messages(uuid, text, text)
  to authenticated;

-- A mention and a package warning are read in the panel: no push (mobile has no chat and no billing screen).
select pg_temp.patch('private.queue_push()', $a$  if exists (select 1 from public.employees e$a$,
  $b$  if new.kind not in ('chat_mention', 'quota_over') and exists (select 1 from public.employees e$b$);

----------------------------------------------------------------------------------------------- HQ second factor
create function public.hq_staff_role_ids(p_user_id uuid)
returns uuid[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(a.role_id) filter (where a.role_id is not null), '{}')
  from public.hq_staff s left join public.hq_role_assignments a on a.user_id = s.user_id
  where s.user_id = p_user_id group by s.user_id
$$;
revoke all on function public.hq_staff_role_ids(uuid) from public, anon, authenticated;
grant execute on function public.hq_staff_role_ids(uuid) to service_role;
create function public.hq_second_factor_reset(p_user_id uuid, p_actor uuid)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, action, table_name, record_id, new_data)
  values (p_actor, 'update', 'hq_staff', p_user_id::text, '{"second_factor_reset": true}')
$$;
revoke all on function public.hq_second_factor_reset(uuid, uuid) from public, anon, authenticated;
grant execute on function public.hq_second_factor_reset(uuid, uuid) to service_role;
