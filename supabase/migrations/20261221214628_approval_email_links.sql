-- Approve from the e-mail (Faz 3, doc §8.2): the approval e-mail carries a one-time link; the page it opens shows
-- the request and two buttons, the decision is taken only by the button (a scanner opening the link decides nothing).
-- * private.approval_links keeps only the SHA-256 of the token (the BFF makes the token and puts it in the mail).
-- * A link is valid 3 days, for one approval, and dies when that approval is no longer pending. Deciding goes
--   through flow_apply_decision, the same code as a decision in the panel.
-- * Only the BFF (service_role) calls these functions. The page shows form values with their labels; files are
--   not opened from the page (they stay behind the panel sign-in).

create table private.approval_links (
  token_hash text primary key check (length(token_hash) = 64),
  approval_id uuid not null references public.flow_approvals (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index approval_links_approval on private.approval_links (approval_id);
alter table private.approval_links enable row level security;

-- Makes the link for the pending approval an outbox e-mail is about; false when there is none.
create function public.create_approval_link(p_outbox_id uuid, p_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_approval uuid;
begin
  select a.id into v_approval
  from private.outbox o
  join public.flow_approvals a on a.run_id = (o.data ->> 'run_id')::uuid
    and a.approver_employee_id = private.try_uuid(o.recipient ->> 'employee_id') and a.status = 'pending'
  where o.id = p_outbox_id
  order by a.created_at desc limit 1;
  if v_approval is null then
    return false;
  end if;
  insert into private.approval_links (token_hash, approval_id, expires_at)
  values (p_hash, v_approval, now() + interval '3 days');
  return true;
end
$$;

-- What the page shows. state: 'open', or 'closed' (used, expired, decided elsewhere, firm locked).
create function public.approval_link_show(p_hash text)
returns table (state text, flow_name text, subject_name text, approver_name text, requested_at timestamptz, fields jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  select case when l.expires_at > now() and a.status = 'pending' and r.status = 'waiting'
      and r.current_node = a.node_id and r.seq = a.step_seq and t.status in ('trial', 'active')
      then 'open' else 'closed' end,
    f.name, nullif(btrim(s.first_name || ' ' || s.last_name), ''), me.first_name, a.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('label', coalesce(fd ->> 'label', i.key), 'value', i.value))
      from jsonb_each(coalesce(r.context -> 'input', '{}')) i
      left join jsonb_array_elements(coalesce(v.definition -> 'form' -> 'fields', '[]')) fd on fd ->> 'key' = i.key), '[]')
  from private.approval_links l
  join public.flow_approvals a on a.id = l.approval_id
  join public.employees me on me.id = a.approver_employee_id
  join public.tenants t on t.id = a.tenant_id
  join public.flow_runs r on r.id = a.run_id
  join public.flow_versions v on v.id = r.flow_version_id
  join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  where l.token_hash = p_hash
$$;

-- The decision. 'forbidden' (42501) for an unknown or expired link; the engine's own 22023 messages otherwise.
create function public.approval_link_decide(p_hash text, p_approve boolean, p_comment text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_l private.approval_links;
  v_comment text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  select * into v_l from private.approval_links where token_hash = p_hash for update;
  if v_l.token_hash is null or v_l.expires_at <= now() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if length(v_comment) > 500 then
    raise exception 'Açıklama en fazla 500 karakter olabilir' using errcode = '22023';
  end if;
  if not exists (select 1 from public.flow_approvals a join public.tenants t on t.id = a.tenant_id
    where a.id = v_l.approval_id and t.status in ('trial', 'active')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return private.flow_apply_decision(v_l.approval_id, p_approve, v_comment, false);
end
$$;

revoke all on function public.create_approval_link(uuid, text), public.approval_link_show(text),
  public.approval_link_decide(text, boolean, text) from public, anon, authenticated;
grant execute on function public.create_approval_link(uuid, text), public.approval_link_show(text),
  public.approval_link_decide(text, boolean, text) to service_role;
