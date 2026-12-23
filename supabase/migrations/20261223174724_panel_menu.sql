-- Panel menu: how much work waits for the person beside each page, and how much of the package's storage is used.
-- * The counts are those of "Sizi bekleyenler"; both come from private.waiting_for, so they cannot differ.
-- * The menu asks once a minute on every page: it gets its own small function instead of the whole overview.

create function private.waiting_for(p_tenant_id uuid, p_employee_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
  'approvals', (select count(*) from private.my_approvals(p_tenant_id)),
  'tasks', (select count(*) from private.my_checklist_tasks(p_tenant_id)),
  'tasks_overdue', (select count(*) from private.my_checklist_tasks(p_tenant_id) t where t.overdue),
  'documents', (select count(*) from public.company_documents d
    where d.tenant_id = p_tenant_id and private.tenant_has_feature(p_tenant_id, 'documents')
      and d.status = 'active' and d.requires_ack
      and (d.audience = 'all' or private.document_targets_employee(d.id, p_employee_id))
      and not exists (select 1 from public.document_acks k
        where k.document_id = d.id and k.version = d.current_version and k.employee_id = p_employee_id)),
  'assets', (select count(*) from public.asset_assignments s
    where s.employee_id = p_employee_id and private.tenant_has_feature(p_tenant_id, 'assets') and s.returned_at is null and s.confirmed_at is null))
$$;
revoke all on function private.waiting_for(uuid, uuid) from public, anon, authenticated;

-- As in 20261223000026; "me" moved to private.waiting_for.
create or replace function private.overview(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_out jsonb := '{}'::jsonb;
  v_me_json jsonb;
  v_firm jsonb := '{}'::jsonb;
begin
  select e.id into v_me from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left';
  if v_me is null and not exists (select 1 from private.user_tenant_ids() x(id) where x.id = p_tenant_id) and not exists (
      select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_me is not null then
    v_me_json := private.waiting_for(p_tenant_id, v_me);
    v_out := v_out || jsonb_build_object('me', v_me_json);
  end if;

  if v_me is not null then
    v_firm := v_firm || jsonb_build_object(
      'on_leave', coalesce((select jsonb_agg(x.full_name) from (
        select distinct c.full_name from private.leave_calendar(p_tenant_id, v_today, v_today) c
        where not c.pending order by c.full_name limit 8) x), '[]'::jsonb),
      'celebrations', coalesce((select jsonb_agg(jsonb_build_object('name', c.first_name || ' ' || c.last_name,
          'kind', c.kind)) from private.my_celebrations(p_tenant_id) c where c.on_date = v_today), '[]'::jsonb));
  end if;

  if private.has_permission(p_tenant_id, 'employees.view') then
    v_firm := v_firm || jsonb_build_object(
      'headcount', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'),
      'joined', (select count(*) from public.employees e where e.tenant_id = p_tenant_id and e.status <> 'left'
        and e.hire_date between v_today - 30 and v_today),
      'probation_ending', (select count(*) from public.employees e where e.tenant_id = p_tenant_id
        and e.status <> 'left' and e.probation_end_date between v_today and v_today + 30));
  end if;
  if private.has_permission(p_tenant_id, 'flows.view') then
    v_firm := v_firm || jsonb_build_object('requests_waiting',
      (select count(*) from public.flow_runs r where r.tenant_id = p_tenant_id and r.status = 'waiting'));
  end if;
  if private.has_permission(p_tenant_id, 'documents.manage') then
    v_firm := v_firm || jsonb_build_object(
      'documents_expiring', (select count(*) from public.company_documents d
        where d.tenant_id = p_tenant_id and d.status = 'active' and d.valid_until <= v_today + 30),
      'documents_unconfirmed', (select count(*) from public.employees e
        join public.company_documents d on d.tenant_id = e.tenant_id and d.status = 'active' and d.requires_ack
        where e.tenant_id = p_tenant_id and e.status <> 'left' and e.user_id is not null
          and (d.audience = 'all' or private.document_targets_employee(d.id, e.id))
          and not exists (select 1 from public.document_acks k
            where k.document_id = d.id and k.version = d.current_version and k.employee_id = e.id)));
  end if;
  if private.has_permission(p_tenant_id, 'checklists.manage') then
    v_firm := v_firm || jsonb_build_object(
      'checklists_open', (select count(*) from public.checklist_runs r
        where r.tenant_id = p_tenant_id and r.status = 'open'),
      'checklists_overdue', (select count(*) from public.checklist_tasks t
        join public.checklist_runs r on r.id = t.run_id and r.status = 'open'
        where t.tenant_id = p_tenant_id and t.due_on < v_today and not private.checklist_task_done(t, r.employee_id)));
  end if;
  if private.has_permission(p_tenant_id, 'assets.manage') then
    v_firm := v_firm || jsonb_build_object(
      'assets_out', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null),
      'assets_unconfirmed', (select count(*) from public.asset_assignments s
        where s.tenant_id = p_tenant_id and s.returned_at is null and s.confirmed_at is null),
      'assets_with_leavers', (select count(*) from public.asset_assignments s
        join public.employees e on e.id = s.employee_id
        where s.tenant_id = p_tenant_id and s.returned_at is null and e.status = 'left'));
  end if;
  return v_out || jsonb_build_object('firm', v_firm);
end
$$;

-- Null for a person without a card in this firm: nothing can wait for them.
create function private.my_waiting(p_tenant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.waiting_for(p_tenant_id, e.id) from public.employees e
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
$$;

create function public.my_waiting(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.my_waiting(p_tenant_id) $$;

-- Owner only, like the subscription. limit_gb is null without a live subscription or a limit in the package.
-- Files of support tickets belong to the talk with Motivera and do not count.
create function private.tenant_storage(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- Every path starts with the tenant id. A range instead of split_part, for the index; "0" follows "/".
    'used_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o
      where o.bucket_id in ('avatars', 'chat-files', 'documents', 'library', 'logos', 'request-files')
        and o.name collate "C" >= p_tenant_id || '/' and o.name collate "C" < p_tenant_id || '0'),
    'limit_gb', (select p.storage_gb from public.tenant_subscriptions s join public.plans p on p.id = s.plan_id
      where s.tenant_id = p_tenant_id and s.status in ('active', 'trialing', 'past_due')));
end
$$;

create function public.tenant_storage(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.tenant_storage(p_tenant_id) $$;

revoke all on function private.my_waiting(uuid), public.my_waiting(uuid),
  private.tenant_storage(uuid), public.tenant_storage(uuid) from public, anon, authenticated;
grant execute on function private.my_waiting(uuid), public.my_waiting(uuid),
  private.tenant_storage(uuid), public.tenant_storage(uuid) to authenticated;
