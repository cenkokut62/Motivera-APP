-- Two things the mobile app asked for (decisions 2026-12-24).
-- 1) A person takes back their own open request, until the first approval decision (an automatic one counts, a hand
--    over to another approver does not). Everything still open closes in the same transaction; the waiting approvers
--    are told in the app.
-- 2) A colleague congratulates someone who is celebrated today, with one of a few fixed messages (no free text):
--    once per person and celebration, so once for a new hire although the hire stays on the list for a week.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'approval_requested', 'approval_reminder', 'approval_escalated', 'approval_decided', 'flow_failed',
  'exception_offered', 'rules_rejected', 'test', 'announcement', 'celebration', 'announcement_reminder',
  'asset_assigned', 'document_ack', 'document_expiring', 'document_reminder', 'checklist_task', 'checklist_overdue',
  'checklist_comment', 'report_ready', 'support_session',
  'flow_message', 'request_completed', 'account_deletion', 'owner_offer', 'owner_declined', 'owner_changed',
  'request_withdrawn', 'congratulation'));

create or replace function private.push_topic(p_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_kind in ('approval_decided', 'exception_offered', 'rules_rejected', 'flow_message', 'request_completed',
      'request_withdrawn')
      then 'requests'
    when p_kind in ('announcement', 'announcement_reminder') then 'announcements'
    when p_kind in ('celebration', 'congratulation') then 'celebrations'
    when p_kind in ('document_ack', 'document_expiring', 'document_reminder', 'asset_assigned') then 'documents'
    when p_kind in ('checklist_task', 'checklist_overdue', 'checklist_comment') then 'tasks'
  end
$$;

------------------------------------------------------------------------------
-- 1) Taking a request back
------------------------------------------------------------------------------
-- Not 'expired' or 'declined': the request's story would say something that did not happen.
alter table public.flow_exceptions drop constraint flow_exceptions_status_check;
alter table public.flow_exceptions add constraint flow_exceptions_status_check
  check (status in ('pending', 'requested', 'declined', 'expired', 'cancelled'));

/** Why this request cannot be taken back; null when it can. The list and the action share this rule. */
create function private.withdraw_problem(p_run public.flow_runs)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_run.status = 'cancelled' then 'Bu talep zaten geri çekildi'
    when p_run.status not in ('running', 'waiting') then 'Bu talep sonuçlandığı için geri çekilemez'
    when exists (select 1 from public.flow_approvals a where a.run_id = p_run.id and a.status in ('approved', 'rejected'))
      then 'İlk onay kararı verildiği için bu talep geri çekilemez'
  end
$$;

create function private.withdraw_request(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_problem text;
  v_locked boolean := false;
  v_approver uuid;
  v_approvers uuid[];
begin
  if not exists (select 1 from public.flow_runs r
    join public.employees e on e.id = r.subject_employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
    where r.id = p_run_id and r.started_by = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- An approver and the timers lock their own row first and the request after it. Waiting for their row while holding
  -- the request would be a deadlock, so this side never waits for it: it lets go of the request and tries again.
  for i in 1..10 loop
    begin
      select * into v_run from public.flow_runs where id = p_run_id for update;
      perform 1 from public.flow_approvals where run_id = p_run_id and status = 'pending' for update nowait;
      perform 1 from public.flow_exceptions where run_id = p_run_id and status = 'pending' for update nowait;
      perform 1 from private.flow_jobs where run_id = p_run_id and done_at is null for update nowait;
      v_locked := true;
    exception when lock_not_available then
      perform pg_sleep(0.1);
    end;
    exit when v_locked;
  end loop;
  if not v_locked then
    raise exception 'Talep şu an işleniyor, birkaç saniye sonra tekrar deneyin' using errcode = '55P03';
  end if;
  v_problem := private.withdraw_problem(v_run);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '22023';
  end if;

  update public.flow_runs set status = 'cancelled', ended_at = now() where id = p_run_id;
  with closed as (
    update public.flow_approvals set status = 'cancelled', due_at = null
    where run_id = p_run_id and status = 'pending' returning approver_employee_id)
  select array_agg(distinct approver_employee_id) into v_approvers from closed;
  update public.flow_exceptions set status = 'cancelled', decided_at = now() where run_id = p_run_id and status = 'pending';
  update private.flow_jobs set done_at = now() where run_id = p_run_id and done_at is null;
  -- Mails and pushes about it that have not left yet are pointless now. Before the new notifications: theirs must go.
  delete from private.outbox where run_id = p_run_id and status = 'pending';
  foreach v_approver in array coalesce(v_approvers, '{}') loop
    perform private.notify_employee(v_run.tenant_id, v_approver, 'request_withdrawn', p_run_id);
  end loop;
end
$$;
create function public.withdraw_request(p_run_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.withdraw_request(p_run_id) $$;

-- can_withdraw is the last column: older mobile versions read the others by name.
drop function public.my_requests(uuid);
drop function private.my_requests(uuid);
create function private.my_requests(p_tenant_id uuid)
returns table (id uuid, flow_name text, status text, outcome text, started_at timestamptz, ended_at timestamptz,
  can_withdraw boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, f.name, r.status, r.outcome, r.started_at, r.ended_at,
    coalesce(r.started_by = (select auth.uid()) and me.status <> 'left' and private.withdraw_problem(r) is null, false)
  from public.flow_runs r
  join public.employees me on me.id = r.subject_employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = r.tenant_id and t.status in ('trial', 'active')
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  where r.tenant_id = p_tenant_id
  order by r.started_at desc
  limit 100
$$;
create function public.my_requests(p_tenant_id uuid)
returns table (id uuid, flow_name text, status text, outcome text, started_at timestamptz, ended_at timestamptz,
  can_withdraw boolean)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_requests(p_tenant_id) $$;

-- An approver whose page or mail is still open hears what happened instead of "already answered".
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
  if v_a.status = 'cancelled' and exists (select 1 from public.flow_runs r where r.id = v_a.run_id and r.status = 'cancelled') then
    raise exception 'Bu talep geri çekildi' using errcode = '22023';
  end if;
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

-- A request that was taken back is not money asked for.
create or replace function private.money_request_report(p_tenant_id uuid, p_from date, p_to date)
returns table (employee_no text, full_name text, department text, flow_name text, detail text, field_label text,
  amount numeric, state text, started_at timestamptz, ended_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.has_permission(p_tenant_id, 'flows.view') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.employee_no, e.first_name || ' ' || e.last_name, d.name, f.name,
    x.detail, m.v ->> 'label', x.amount,
    case when r.status = 'completed' then r.outcome when r.status = 'running' then 'waiting' else r.status end,
    r.started_at, r.ended_at
  from public.flow_runs r
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  cross join lateral jsonb_array_elements(v.definition -> 'form' -> 'fields') m(v)
  cross join lateral (
    -- Choices made in the form, such as the expense type.
    select (select string_agg(r.context -> 'input' ->> (l.v ->> 'key'), ', ')
        from jsonb_array_elements(v.definition -> 'form' -> 'fields') l(v) where l.v ->> 'type' = 'list') as detail,
      (r.context -> 'input' ->> (m.v ->> 'key'))::numeric as amount
    where m.v ->> 'type' = 'money' and jsonb_typeof(r.context -> 'input' -> (m.v ->> 'key')) = 'number'
    union all
    -- One row per expense line, in TL; a foreign amount is named next to the type.
    select (i ->> 'category') || case when i ->> 'currency' = 'TRY' then ''
        else ' (' || (i ->> 'amount') || ' ' || (i ->> 'currency') || ')' end, (i ->> 'total')::numeric
    from jsonb_array_elements(case when m.v ->> 'type' = 'expense_lines'
      then coalesce(r.context #> array['input', m.v ->> 'key', 'items'], '[]') else '[]' end) i
  ) x
  left join public.employees e on e.id = r.subject_employee_id
  left join public.positions p on p.id = e.position_id
  left join public.departments d on d.id = p.department_id
  where r.tenant_id = p_tenant_id and r.status <> 'cancelled' and private.tenant_has_feature(p_tenant_id, 'reports')
    and (private.support_session_id(p_tenant_id) is null or not private.support_hides_run(r.id))
    and r.started_at >= p_from::timestamp at time zone 'Europe/Istanbul'
    and r.started_at < (p_to + 1)::timestamp at time zone 'Europe/Istanbul'
  order by r.started_at desc
  limit 2000;
end
$$;

------------------------------------------------------------------------------
-- 2) Congratulating a colleague
------------------------------------------------------------------------------
create table private.congratulations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid not null,
  sender_employee_id uuid not null check (sender_employee_id <> employee_id),
  kind text not null,
  -- celebrations_for's own date: today, and the hire date for a new hire
  on_date date not null,
  message text not null,
  created_at timestamptz not null default now(),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  foreign key (sender_employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade,
  unique (employee_id, kind, on_date, sender_employee_id),
  check (kind = 'birthday' and message in ('happy_birthday', 'congrats', 'best_wishes')
    or kind = 'anniversary' and message in ('congrats', 'best_wishes')
    or kind = 'hire' and message in ('welcome', 'best_wishes'))
);
create index congratulations_sender on private.congratulations (sender_employee_id, tenant_id);
create index congratulations_tenant on private.congratulations (tenant_id);
alter table private.congratulations enable row level security;
revoke all on private.congratulations from anon, authenticated;

drop function public.celebrations(uuid);
drop function private.my_celebrations(uuid);
create function private.my_celebrations(p_tenant_id uuid)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date, congratulated boolean, congratulation_count int)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid;
begin
  select e.id into v_me from public.employees e join public.tenants t on t.id = e.tenant_id
  where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
    and t.status in ('trial', 'active');
  if v_me is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select c.*, coalesce(g.mine, false), g.n
  from private.celebrations_for(p_tenant_id, (now() at time zone 'Europe/Istanbul')::date) c
  cross join lateral (select bool_or(x.sender_employee_id = v_me) as mine, count(*)::int as n
    from private.congratulations x
    where x.employee_id = c.employee_id and x.kind = c.kind and x.on_date = c.on_date) g
  where private.tenant_has_feature(p_tenant_id, 'announcements')
  order by c.kind, c.first_name, c.last_name;
end
$$;
create function public.celebrations(p_tenant_id uuid)
returns table (employee_id uuid, kind text, first_name text, last_name text, avatar_path text, position_name text,
  department_name text, years int, on_date date, congratulated boolean, congratulation_count int)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_celebrations(p_tenant_id) $$;

create function private.congratulate(p_tenant_id uuid, p_employee_id uuid, p_kind text, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me public.employees;
  v_day date;
begin
  -- my_celebrations refuses strangers (42501) and knows who is celebrated today in this firm.
  select c.on_date into v_day from private.my_celebrations(p_tenant_id) c
  where c.employee_id = p_employee_id and c.kind = p_kind;
  select * into v_me from public.employees e where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid());
  if v_day is null then
    raise exception 'Bu kişi bugün kutlanmıyor' using errcode = '22023';
  end if;
  if v_me.id = p_employee_id then
    raise exception 'Kendinize tebrik gönderemezsiniz' using errcode = '22023';
  end if;
  if not coalesce(p_message = any (case p_kind when 'birthday' then array['happy_birthday', 'congrats', 'best_wishes']
    when 'anniversary' then array['congrats', 'best_wishes'] else array['welcome', 'best_wishes'] end), false) then
    raise exception 'Bu mesaj bu kutlama için kullanılamaz' using errcode = '22023';
  end if;
  insert into private.congratulations (tenant_id, employee_id, sender_employee_id, kind, on_date, message)
  values (p_tenant_id, p_employee_id, v_me.id, p_kind, v_day, p_message)
  on conflict (employee_id, kind, on_date, sender_employee_id) do nothing;
  if found then
    insert into public.notifications (tenant_id, employee_id, kind, data)
    values (p_tenant_id, p_employee_id, 'congratulation', jsonb_build_object('celebration', p_kind, 'message', p_message,
      'subject_name', v_me.first_name || ' ' || v_me.last_name));
  end if;
end
$$;
create function public.congratulate(p_tenant_id uuid, p_employee_id uuid, p_kind text, p_message text)
returns void
language sql security invoker set search_path = ''
as $$ select private.congratulate(p_tenant_id, p_employee_id, p_kind, p_message) $$;

/** What the signed-in person received today (Istanbul date), with who sent it. */
create function private.congratulations_today()
returns table (tenant_id uuid, sender_employee_id uuid, kind text, message text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.tenant_id, c.sender_employee_id, c.kind, c.message, c.created_at
  from private.congratulations c
  join public.employees me on me.id = c.employee_id and me.user_id = (select auth.uid()) and me.status <> 'left'
  join public.tenants t on t.id = c.tenant_id and t.status in ('trial', 'active')
  where c.created_at >= (now() at time zone 'Europe/Istanbul')::date::timestamp at time zone 'Europe/Istanbul'
$$;

create function private.my_congratulations(p_tenant_id uuid)
returns table (first_name text, last_name text, avatar_path text, kind text, message text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.employees e join public.tenants t on t.id = e.tenant_id
    where e.tenant_id = p_tenant_id and e.user_id = (select auth.uid()) and e.status <> 'left'
      and t.status in ('trial', 'active')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select s.first_name, s.last_name, s.avatar_path, c.kind, c.message, c.created_at
  from private.congratulations_today() c join public.employees s on s.id = c.sender_employee_id
  where c.tenant_id = p_tenant_id
  order by c.created_at desc;
end
$$;
create function public.my_congratulations(p_tenant_id uuid)
returns table (first_name text, last_name text, avatar_path text, kind text, message text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$ select * from private.my_congratulations(p_tenant_id) $$;

/** The photo of someone who congratulated the signed-in person today, and no other. */
create function private.avatar_congratulated_me(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.congratulations_today() c join public.employees s on s.id = c.sender_employee_id
    where s.avatar_path = p_name and s.tenant_id = private.avatar_tenant(p_name))
$$;
create policy "people read avatars of today's congratulations" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.avatar_congratulated_me(name));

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
        'task_id', new.data -> 'task_id')))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;

create or replace function private.notifications_cleanup()
returns int
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.notifications
    where created_at < now() - interval '90 days' or (read_at is not null and read_at < now() - interval '30 days')
    returning 1),
  old_congratulations as (
    delete from private.congratulations where created_at < now() - interval '90 days')
  select count(*)::int from gone
$$;

revoke all on function private.withdraw_problem(public.flow_runs), private.withdraw_request(uuid),
  public.withdraw_request(uuid), private.my_requests(uuid), public.my_requests(uuid), private.my_celebrations(uuid),
  public.celebrations(uuid), private.congratulate(uuid, uuid, text, text), public.congratulate(uuid, uuid, text, text),
  private.congratulations_today(), private.my_congratulations(uuid), public.my_congratulations(uuid),
  private.avatar_congratulated_me(text)
  from public, anon, authenticated;
grant execute on function private.withdraw_request(uuid), public.withdraw_request(uuid), private.my_requests(uuid),
  public.my_requests(uuid), private.my_celebrations(uuid), public.celebrations(uuid),
  private.congratulate(uuid, uuid, text, text), public.congratulate(uuid, uuid, text, text),
  private.my_congratulations(uuid), public.my_congratulations(uuid), private.avatar_congratulated_me(text)
  to authenticated;
