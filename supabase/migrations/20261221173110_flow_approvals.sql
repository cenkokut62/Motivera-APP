-- Human step: approvals (Faz 2, PR F2.4a; doc §8.1 "İnsan adımı", §8.2).
-- Decisions 2026-12-21:
-- * One approval node asks a group of approvers at once ("parallel"); a chain is several approval
--   nodes in a row ("sequential"). Quorum "any" = the first decision decides, "all" = everyone must
--   approve and one rejection rejects.
-- * Approvers: the requester's manager (employee_managers), the department head (new
--   departments.manager_employee_id), holders of a role (a scoped role counts only for people in its
--   scope), holders of a position, or one person.
-- * Nobody approves their own request, and only active people approve. A person who is the requester
--   or is not active (on_leave, suspended, leaving, left) is replaced by their deputy; without an
--   eligible deputy the request goes to their manager, and so on up the chain. Leave status comes from
--   the card until the leave module exists.
-- * Approvers are fixed when the node starts; their decision is stored in flow_approvals and the
--   run history keeps only the decision, never the comment.
-- * SLA, escalation and working-hour timing follow in F2.4b.

alter table public.departments add column manager_employee_id uuid;
alter table public.departments add foreign key (manager_employee_id, tenant_id)
  references public.employees (id, tenant_id) on delete set null (manager_employee_id);
create index departments_manager on public.departments (manager_employee_id, tenant_id);
grant update (manager_employee_id) on public.departments to authenticated;

create table public.flow_approvals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  run_id uuid not null references public.flow_runs (id) on delete cascade,
  -- The waiting step of the run; an approval whose run moved on is stale.
  step_seq int not null,
  node_id text not null,
  approver_employee_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  comment text check (comment is null or length(comment) <= 500),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (run_id, step_seq, approver_employee_id),
  foreign key (approver_employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index flow_approvals_approver on public.flow_approvals (approver_employee_id, tenant_id) where status = 'pending';
create index flow_approvals_tenant on public.flow_approvals (tenant_id);

alter table public.flow_approvals enable row level security;
revoke all on public.flow_approvals from anon, authenticated;
grant select on public.flow_approvals to authenticated;
create policy "flows.view reads approvals" on public.flow_approvals for select to authenticated
  using (private.has_permission(tenant_id, 'flows.view'));

create function private.flow_eligible(p_employee uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select e.status = 'active' from public.employees e where e.id = p_employee), false)
$$;

create function private.flow_upper(p_employee uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.manager_employee_id from public.employee_managers m where m.employee_id = p_employee
$$;

-- Everyone above a card in the manager chain (shortcut: depth 20, enough for any real org chart).
create function private.flow_ancestors(p_employee uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive up(id, depth) as (
    select m.manager_employee_id, 1 from public.employee_managers m
    where m.employee_id = p_employee and m.manager_employee_id is not null
    union
    select m.manager_employee_id, up.depth + 1 from public.employee_managers m
    join up on m.employee_id = up.id
    where m.manager_employee_id is not null and up.depth < 20
  )
  select id from up
$$;

-- Who really decides in place of p_employee: nobody approves their own request, only active people approve.
create function private.flow_substitute(p_employee uuid, p_subject uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cur uuid := p_employee;
  v_dep uuid;
  v_n int := 0;
begin
  loop
    if v_cur is null or v_n >= 20 then
      return null;
    end if;
    if v_cur is distinct from p_subject and private.flow_eligible(v_cur) then
      return v_cur;
    end if;
    select e.deputy_employee_id into v_dep from public.employees e where e.id = v_cur;
    if v_dep is not null and v_dep is distinct from p_subject and private.flow_eligible(v_dep) then
      return v_dep;
    end if;
    v_cur := private.flow_upper(v_cur);
    v_n := v_n + 1;
  end loop;
end
$$;

create function private.flow_approvers(p_run public.flow_runs, p_node jsonb)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sel jsonb;
  v_raw uuid[];
  v_all uuid[] := '{}';
  v_id uuid;
  v_who uuid;
  v_subject uuid := p_run.subject_employee_id;
begin
  for v_sel in select value from jsonb_array_elements(p_node -> 'approvers') loop
    v_raw := case v_sel ->> 'kind'
      when 'manager' then array[private.flow_upper(v_subject)]
      when 'department_head' then array(
        select d.manager_employee_id from public.employees e
        join public.positions p on p.id = e.position_id
        join public.departments d on d.id = p.department_id
        where e.id = v_subject)
      when 'position' then array(
        select e.id from public.employees e
        where e.tenant_id = p_run.tenant_id and e.position_id = (v_sel ->> 'id')::uuid)
      when 'person' then array(
        select e.id from public.employees e
        where e.tenant_id = p_run.tenant_id and e.id = (v_sel ->> 'id')::uuid)
      else array(
        select distinct e.id from public.role_assignments ra
        join public.employees e on e.user_id = ra.user_id and e.tenant_id = ra.tenant_id
        where ra.tenant_id = p_run.tenant_id and ra.role_id = (v_sel ->> 'id')::uuid
          and (ra.scope_type = 'tenant' or exists (
            select 1 from public.employees s
            join public.positions p on p.id = s.position_id
            left join public.teams tm on tm.id = p.team_id
            where s.id = v_subject and case ra.scope_type
              when 'organization' then s.organization_id = ra.scope_id
              when 'location' then coalesce(s.location_id, p.location_id) = ra.scope_id
              when 'department' then ra.scope_id in (p.department_id, tm.department_id)
              when 'team' then p.team_id = ra.scope_id
              when 'own_team' then e.id in (select private.flow_ancestors(s.id))
              else false end)))
    end;
    foreach v_id in array coalesce(v_raw, '{}') loop
      v_who := private.flow_substitute(v_id, v_subject);
      if v_who is not null and not v_who = any (v_all) then
        v_all := v_all || v_who;
      end if;
    end loop;
  end loop;
  return v_all;
end
$$;

create function private.flow_open_approval(p_run public.flow_runs, p_node_id text, p_node jsonb)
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
    insert into public.flow_approvals (tenant_id, run_id, step_seq, node_id, approver_employee_id)
    values (p_run.tenant_id, p_run.id, p_run.seq, p_node_id, v_id);
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
    values (p_run.tenant_id, p_run.id, p_run.id || ':' || p_run.seq || ':approval:' || v_id, 'email',
      'approval_requested', jsonb_build_object('employee_id', v_id), jsonb_build_object('run_id', p_run.id))
    on conflict (idempotency_key) do nothing;
  end loop;
  return jsonb_build_object('approvers', to_jsonb(v_ids), 'quorum', coalesce(p_node ->> 'quorum', 'any'));
end
$$;

create or replace function private.flow_validate(p_def jsonb)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_id text;
  v_node jsonb;
  v_next text;
  v_x jsonb;
begin
  if jsonb_typeof(p_def -> 'nodes') <> 'object' or p_def -> 'nodes' = '{}'::jsonb then
    raise exception 'Akışta düğüm yok' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_def -> 'nodes')) > 200 then
    raise exception 'Akış en fazla 200 düğüm içerebilir' using errcode = '22023';
  end if;
  if not (p_def -> 'nodes' ? coalesce(p_def ->> 'start', '')) then
    raise exception 'Başlangıç düğümü tanımlı değil' using errcode = '22023';
  end if;

  for v_id, v_node in select key, value from jsonb_each(p_def -> 'nodes') loop
    case v_node ->> 'type'
      when 'compute' then
        if jsonb_typeof(v_node -> 'assign') <> 'object' then
          raise exception '"%" düğümünde hesaplanacak değer yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'assign') loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'condition' then
        if jsonb_typeof(v_node -> 'branches') <> 'array' or jsonb_array_length(v_node -> 'branches') = 0 then
          raise exception '"%" koşul düğümünde dal yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          perform private.flow_check_expr(v_x -> 'when');
          if not (p_def -> 'nodes' ? coalesce(v_x ->> 'next', '')) then
            raise exception '"%" düğümünün bir dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
          end if;
        end loop;
        if v_node ? 'else' and not (p_def -> 'nodes' ? (v_node ->> 'else')) then
          raise exception '"%" düğümünün "değilse" dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'wait' then
        if (v_node ? 'seconds') = (v_node ? 'until') then
          raise exception '"%" bekleme düğümü ya süre ya tarih içermeli', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'seconds', v_node -> 'until'));
      when 'notify' then
        if coalesce(v_node ->> 'channel', '') not in ('email', 'sms', 'push', 'webhook')
          or coalesce(v_node ->> 'template', '') = '' or not (v_node ? 'to') then
          raise exception '"%" bildirim düğümünde kanal, şablon veya alıcı eksik', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(v_node -> 'to');
        for v_x in select value from jsonb_each(coalesce(v_node -> 'data', '{}')) loop
          perform private.flow_check_expr(v_x);
        end loop;
      when 'read' then
        if jsonb_typeof(v_node -> 'fields') <> 'object' or v_node -> 'fields' = '{}'::jsonb then
          raise exception '"%" veri okuma düğümünde alan yok', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_each(v_node -> 'fields') loop
          if not coalesce(v_x #>> '{}' = any (private.flow_read_fields(v_node ->> 'source')), false) then
            raise exception '"%" düğümünde okunamayan alan: %', v_id, v_x #>> '{}' using errcode = '22023';
          end if;
        end loop;
        if v_node ->> 'source' = 'discipline' and not (v_node ? 'since_months') then
          raise exception '"%" disiplin okumasında süre (ay) eksik', v_id using errcode = '22023';
        end if;
        if coalesce(v_node ->> 'outcome', 'approved') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" düğümünde sonuç filtresi geçersiz', v_id using errcode = '22023';
        end if;
        perform private.flow_check_expr(coalesce(v_node -> 'since_months', v_node -> 'since_days'));
      when 'approval' then
        if jsonb_typeof(v_node -> 'approvers') <> 'array' or jsonb_array_length(v_node -> 'approvers') not between 1 and 10 then
          raise exception '"%" onay düğümünde 1 ile 10 arası onaylayıcı seçimi olmalı', v_id using errcode = '22023';
        end if;
        for v_x in select value from jsonb_array_elements(v_node -> 'approvers') loop
          if coalesce(v_x ->> 'kind', '') not in ('manager', 'department_head', 'role', 'position', 'person') then
            raise exception '"%" onay düğümünde onaylayıcı türü geçersiz', v_id using errcode = '22023';
          end if;
          if v_x ->> 'kind' in ('role', 'position', 'person')
            and coalesce(v_x ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
            raise exception '"%" onay düğümünde rol, pozisyon veya kişi seçilmemiş', v_id using errcode = '22023';
          end if;
        end loop;
        if coalesce(v_node ->> 'quorum', 'any') not in ('any', 'all') then
          raise exception '"%" onay düğümünde "biri yeter / hepsi" seçimi geçersiz', v_id using errcode = '22023';
        end if;
        if not (p_def -> 'nodes' ? coalesce(v_node ->> 'approved', ''))
          or not (p_def -> 'nodes' ? coalesce(v_node ->> 'rejected', '')) then
          raise exception '"%" onay düğümünün onay ya da ret dalı olmayan bir düğüme gidiyor', v_id using errcode = '22023';
        end if;
      when 'end' then
        if coalesce(v_node ->> 'outcome', '') not in ('approved', 'rejected', 'completed') then
          raise exception '"%" bitiş düğümünde sonuç eksik', v_id using errcode = '22023';
        end if;
      else
        raise exception '"%" düğümünün tipi bilinmiyor: %', v_id, coalesce(v_node ->> 'type', '(yok)')
          using errcode = '22023';
    end case;
    -- Salary is read for expressions only (decision 2026-12-17): a bare value is never kept or sent.
    for v_x in select value from jsonb_each(coalesce(v_node -> 'assign', '{}') || coalesce(v_node -> 'data', '{}'))
      union all select v_node -> 'to' where v_node ? 'to' loop
      if v_x ->> 'var' like 'secret.%' then
        raise exception '"%" düğümünde maaş değeri olduğu gibi kullanılamaz, yalnızca hesapta kullanılır', v_id
          using errcode = '22023';
      end if;
    end loop;
    if v_node ->> 'type' in ('compute', 'wait', 'notify', 'read') then
      v_next := v_node ->> 'next';
      if not (p_def -> 'nodes' ? coalesce(v_next, '')) then
        raise exception '"%" düğümünden sonra gelecek düğüm yok', v_id using errcode = '22023';
      end if;
    end if;
  end loop;
end
$$;

create or replace function private.flow_advance(p_run_id uuid, p_node text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.flow_runs;
  v_def jsonb;
  v_node jsonb;
  v_cur text := p_node;
  v_next text;
  v_out jsonb;
  v_x record;
  v_n int := 0;
  v_due timestamptz;
begin
  select * into v_run from public.flow_runs where id = p_run_id for update;
  select v.definition into v_def from public.flow_versions v where v.id = v_run.flow_version_id;

  loop
    v_n := v_n + 1;
    -- Doc §8.4 "döngü sınırı": a loop without a wait cannot run forever.
    if v_n > 100 then
      raise exception 'Akış bekleme olmadan 100 adımı aştı' using errcode = '54000';
    end if;
    v_node := v_def -> 'nodes' -> v_cur;
    if v_node is null then
      raise exception 'Akışta "%" düğümü yok', v_cur using errcode = '22023';
    end if;
    v_run.seq := v_run.seq + 1;
    v_next := null;
    v_out := null;

    case v_node ->> 'type'
      when 'compute' then
        v_out := '{}';
        for v_x in select key, value from jsonb_each(v_node -> 'assign') loop
          v_out := v_out || jsonb_build_object(v_x.key, private.flow_eval(v_x.value, v_run.context));
          v_run.context := jsonb_set(v_run.context, '{vars}',
            coalesce(v_run.context -> 'vars', '{}') || jsonb_build_object(v_x.key, v_out -> v_x.key));
        end loop;
        v_next := v_node ->> 'next';
      when 'condition' then
        for v_x in select value from jsonb_array_elements(v_node -> 'branches') loop
          if private.flow_eval(v_x.value -> 'when', v_run.context) = 'true'::jsonb then
            v_next := v_x.value ->> 'next';
            exit;
          end if;
        end loop;
        v_next := coalesce(v_next, v_node ->> 'else');
        if v_next is null then
          raise exception '"%" koşul düğümünde uyan dal yok', v_cur using errcode = '22023';
        end if;
        v_out := jsonb_build_object('next', v_next);
      when 'notify' then
        insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data)
        values (v_run.tenant_id, v_run.id, v_run.id || ':' || v_run.seq, v_node ->> 'channel',
          v_node ->> 'template', private.flow_eval(v_node -> 'to', v_run.context),
          coalesce((select jsonb_object_agg(d.key, private.flow_eval(d.value, v_run.context))
            from jsonb_each(coalesce(v_node -> 'data', '{}')) d), '{}'))
        on conflict (idempotency_key) do nothing;
        v_out := jsonb_build_object('channel', v_node ->> 'channel', 'template', v_node ->> 'template');
        v_next := v_node ->> 'next';
      when 'wait' then
        v_due := case when v_node ? 'seconds'
          then now() + make_interval(secs => private.flow_num(private.flow_eval(v_node -> 'seconds', v_run.context)))
          else (private.flow_eval(v_node -> 'until', v_run.context) #>> '{}')::timestamptz end;
        if v_due is null then
          raise exception '"%" bekleme düğümünün zamanı boş', v_cur using errcode = '22023';
        end if;
        insert into private.flow_jobs (tenant_id, run_id, node_id, step_seq, due_at)
        values (v_run.tenant_id, v_run.id, v_cur, v_run.seq, v_due)
        on conflict (run_id, step_seq) do nothing;
        v_out := jsonb_build_object('due_at', v_due);
      when 'read' then
        v_out := private.flow_read(v_run, v_node);
        if v_node ->> 'source' = 'salary' then
          v_run.context := jsonb_set(v_run.context, '{secret}', coalesce(v_run.context -> 'secret', '{}') || v_out);
          v_out := jsonb_build_object('source', 'salary', 'fields', (select jsonb_agg(k) from jsonb_object_keys(v_out) k));
        else
          v_run.context := jsonb_set(v_run.context, '{vars}', coalesce(v_run.context -> 'vars', '{}') || v_out);
        end if;
        v_next := v_node ->> 'next';
      when 'approval' then
        v_out := private.flow_open_approval(v_run, v_cur, v_node);
      when 'end' then
        v_out := jsonb_build_object('outcome', v_node ->> 'outcome');
      else
        raise exception '"%" düğümünün tipi bilinmiyor', v_cur using errcode = '22023';
    end case;

    insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
    values (v_run.id, v_run.tenant_id, v_run.seq, v_cur, v_node ->> 'type', v_out);

    if v_node ->> 'type' in ('wait', 'approval', 'end') then
      v_run.context := v_run.context - 'secret';
    end if;
    if v_node ->> 'type' in ('wait', 'approval') then
      update public.flow_runs set status = 'waiting', current_node = v_cur, context = v_run.context,
        seq = v_run.seq
      where id = v_run.id;
      return;
    elsif v_node ->> 'type' = 'end' then
      update public.flow_runs set status = 'completed', outcome = v_node ->> 'outcome', current_node = v_cur,
        context = v_run.context, seq = v_run.seq, ended_at = now()
      where id = v_run.id;
      return;
    end if;
    v_cur := v_next;
  end loop;
end
$$;

-- The caller's pending approvals with what they need to decide (the request's form data too).
create function private.my_approvals(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, requested_at timestamptz, input jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.run_id, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), ''), a.created_at,
    r.context -> 'input'
  from public.flow_approvals a
  join public.employees me on me.id = a.approver_employee_id and me.user_id = (select auth.uid())
  join public.tenants t on t.id = a.tenant_id and t.status in ('trial', 'active')
  join public.flow_runs r on r.id = a.run_id
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where a.tenant_id = p_tenant_id and a.status = 'pending' and r.status = 'waiting'
  order by a.created_at
$$;

-- Approve or reject. Returns 'approved' or 'rejected' when the node is decided, 'pending' while a
-- quorum "all" still waits for others. Deciding resumes the run in the same transaction.
create function private.decide_approval(p_approval_id uuid, p_approve boolean, p_comment text default null)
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
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into v_a from public.flow_approvals where id = p_approval_id for update;
  if v_a.id is null or not exists (
    select 1 from public.employees e
    join public.tenants t on t.id = e.tenant_id and t.status in ('trial', 'active')
    where e.id = v_a.approver_employee_id and e.user_id = (select auth.uid())) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_a.status <> 'pending' then
    raise exception 'Bu onay zaten verildi' using errcode = '22023';
  end if;
  if length(v_comment) > 500 then
    raise exception 'Açıklama en fazla 500 karakter olabilir' using errcode = '22023';
  end if;
  select * into v_run from public.flow_runs where id = v_a.run_id for update;
  if v_run.status <> 'waiting' or v_run.current_node <> v_a.node_id or v_run.seq <> v_a.step_seq then
    raise exception 'Bu talep artık onay beklemiyor' using errcode = '22023';
  end if;
  update public.flow_approvals
  set status = case when p_approve then 'approved' else 'rejected' end, comment = v_comment, decided_at = now()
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
  update public.flow_approvals set status = 'cancelled'
  where run_id = v_a.run_id and step_seq = v_a.step_seq and status = 'pending';
  insert into public.flow_run_steps (run_id, tenant_id, seq, node_id, node_type, output)
  values (v_run.id, v_run.tenant_id, v_run.seq + 1, v_a.node_id, 'approval_decision',
    jsonb_build_object('decision', v_final));
  update public.flow_runs set seq = seq + 1, status = 'running' where id = v_run.id;
  perform private.flow_advance(v_run.id, v_node ->> v_final);
  return v_final;
end
$$;

create function public.my_approvals(p_tenant_id uuid)
returns table (id uuid, run_id uuid, flow_name text, subject_name text, requested_at timestamptz, input jsonb)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.my_approvals(p_tenant_id) $$;

create function public.decide_approval(p_approval_id uuid, p_approve boolean, p_comment text default null)
returns text
language sql
security invoker
set search_path = ''
as $$ select private.decide_approval(p_approval_id, p_approve, p_comment) $$;

revoke all on function private.flow_eligible(uuid), private.flow_upper(uuid), private.flow_ancestors(uuid),
  private.flow_substitute(uuid, uuid), private.flow_approvers(public.flow_runs, jsonb),
  private.flow_open_approval(public.flow_runs, text, jsonb), private.my_approvals(uuid),
  private.decide_approval(uuid, boolean, text), public.my_approvals(uuid), public.decide_approval(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function private.my_approvals(uuid), private.decide_approval(uuid, boolean, text),
  public.my_approvals(uuid), public.decide_approval(uuid, boolean, text) to authenticated;
