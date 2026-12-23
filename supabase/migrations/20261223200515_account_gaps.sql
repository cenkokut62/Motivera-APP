-- After an account is deleted (doc §13): HR can open a new one from the card, approvals never wait on someone who
-- cannot sign in, and the hourly job also gets the phone, for people without an e-mail.

/** Only someone who can sign in can approve; others are skipped for their deputy or manager. */
create or replace function private.flow_eligible(p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select e.status = 'active' and e.user_id is not null
    from public.employees e where e.id = p_employee), false)
$$;

/** Moves a person's open approvals to their deputy or manager. Same outcome rules as an expired approval. */
create function private.flow_hand_over(p_employee uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_a public.flow_approvals;
  v_run public.flow_runs;
  v_node jsonb;
  v_new uuid;
begin
  for v_a in
    select a.* from public.flow_approvals a
    where a.approver_employee_id = p_employee and a.status = 'pending'
    for update
  loop
    select * into v_run from public.flow_runs where id = v_a.run_id for update;
    if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
      update public.flow_approvals set status = 'cancelled', due_at = null where id = v_a.id;
      continue;
    end if;
    update public.flow_approvals set status = 'escalated', due_at = null where id = v_a.id;
    v_new := private.flow_substitute(p_employee, v_run.subject_employee_id);
    -- Someone already asked in this step is not asked twice.
    if v_new is not null and not exists (select 1 from public.flow_approvals x
      where x.run_id = v_a.run_id and x.step_seq = v_a.step_seq and x.approver_employee_id = v_new) then
      select v.definition -> 'nodes' -> v_a.node_id into v_node
      from public.flow_versions v where v.id = v_run.flow_version_id;
      insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id, level, due_at)
      values (v_a.tenant_id, v_a.run_id, v_a.step_seq, v_a.node_id, v_new, v_a.level,
        private.flow_approval_due(v_node, v_a.tenant_id, v_new, now()));
      insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
      values (v_a.tenant_id, v_a.run_id, v_a.run_id || ':' || v_a.step_seq || ':approval:' || v_new, 'email',
        'approval_requested', jsonb_build_object('employee_id', v_new), jsonb_build_object('run_id', v_a.run_id))
      on conflict (idempotency_key) do nothing;
      perform private.notify_employee(v_a.tenant_id, v_new, 'approval_requested', v_a.run_id);
    elsif not exists (select 1 from public.flow_approvals x where x.run_id = v_a.run_id
      and x.step_seq = v_a.step_seq and x.status = 'pending') then
      perform private.flow_fail(v_a.run_id, 'Onaylayıcının hesabı kapandı ve yerine geçecek kimse yok');
    end if;
  end loop;
end
$$;

create function private.hand_over_on_access_end()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.flow_hand_over(new.id);
  return null;
end
$$;
create trigger employees_hand_over after update of user_id, status on public.employees
  for each row when ((new.user_id is null and old.user_id is not null) or (new.status = 'left' and old.status <> 'left'))
  execute function private.hand_over_on_access_end();

------------------------------------------------------------------------------
-- "Hesap aç" on a card without an account (BFF, service_role only)
------------------------------------------------------------------------------
create function public.card_without_account(p_actor uuid, p_tenant_id uuid, p_employee_id uuid)
returns table (email text, phone text, full_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not private.has_permission(p_tenant_id, 'members.invite') then
    return;
  end if;
  return query
  select lower(coalesce(nullif(btrim(e.work_email), ''), nullif(btrim(p.personal_email), ''))),
    p.mobile_phone, e.first_name || ' ' || e.last_name
  from public.employees e left join public.employee_personal p on p.employee_id = e.id
  where e.id = p_employee_id and e.tenant_id = p_tenant_id and e.user_id is null and e.status <> 'left';
end
$$;

/** 'ok', 'not_found' (no such card, or it got an account meanwhile), 'taken' (the account is on another card here). */
create function public.link_employee_account(p_actor uuid, p_tenant_id uuid, p_employee_id uuid, p_user_id uuid,
  p_new_account boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform set_config('request.jwt.claims',
    jsonb_build_object('sub', p_actor, 'role', 'authenticated')::text, true);
  if not private.has_permission(p_tenant_id, 'members.invite') then
    return 'not_found';
  end if;
  update public.employees set user_id = p_user_id
  where id = p_employee_id and tenant_id = p_tenant_id and user_id is null and status <> 'left';
  if not found then
    return 'not_found';
  end if;
  insert into public.tenant_members (tenant_id, user_id) values (p_tenant_id, p_user_id) on conflict do nothing;
  if p_new_account then
    insert into private.temp_codes (user_id, tenant_id, employee_id) values (p_user_id, p_tenant_id, p_employee_id);
  end if;
  return 'ok';
exception when unique_violation then
  return 'taken';
end
$$;

drop function public.due_account_deletions();
create function public.due_account_deletions()
returns table (user_id uuid, email text, phone text, avatars text[])
language sql
stable
security definer
set search_path = ''
as $$
  select d.user_id, u.email::text, u.phone::text,
    coalesce((select array_agg(e.avatar_path) from public.employees e
      where e.user_id = d.user_id and e.avatar_path is not null), '{}')
  from private.account_deletions d join auth.users u on u.id = d.user_id
  where d.delete_after <= now()
    and not exists (select 1 from public.tenants t where t.owner_user_id = d.user_id)
    and not exists (select 1 from public.hq_staff s where s.user_id = d.user_id)
  order by d.delete_after
  limit 50
$$;

revoke all on function private.flow_hand_over(uuid), private.hand_over_on_access_end(),
  public.card_without_account(uuid, uuid, uuid), public.link_employee_account(uuid, uuid, uuid, uuid, boolean),
  public.due_account_deletions() from public, anon, authenticated;
grant execute on function public.card_without_account(uuid, uuid, uuid),
  public.link_employee_account(uuid, uuid, uuid, uuid, boolean), public.due_account_deletions() to service_role;
