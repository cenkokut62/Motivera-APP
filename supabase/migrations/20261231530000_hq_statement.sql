-- Bank statement matching (doc §15): HQ reads a statement in the browser; only lines carrying a known transfer
-- code are stored, without the description or the sender. Matching moves no money and approves nothing.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.bank.statements', 'tenants');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.bank.statements' from public.hq_roles r where r.name = 'Yönetici';

create table private.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references private.bank_accounts (id) on delete cascade,
  order_id uuid not null references private.transfer_orders (id) on delete cascade,
  paid_on date not null,
  amount bigint not null check (amount between 1 and 100000000000),
  -- Which one this is among identical lines of a file, so the same file adds nothing twice.
  seq int not null check (seq between 1 and 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  unique (account_id, order_id, paid_on, amount, seq)
);
create index bank_statement_lines_order on private.bank_statement_lines (order_id);
create index bank_statement_lines_created_by on private.bank_statement_lines (created_by);
alter table private.bank_statement_lines enable row level security;
revoke all on private.bank_statement_lines from public, anon, authenticated;

create function private.hq_statement_required()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.bank.statements') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.bank.statements and hq.tenants.view required' using errcode = '42501';
  end if;
end
$$;

-- p_lines: [{code, paid_on, amount, seq}]. Returns the codes nothing is known about; those lines are not kept.
create function private.hq_statement_save(p_account_id uuid, p_lines jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_saved int;
  v_unknown jsonb;
begin
  perform private.hq_statement_required();
  if not exists (select 1 from private.bank_accounts b where b.id = p_account_id) then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  if coalesce(jsonb_typeof(p_lines), '') <> 'array' or jsonb_array_length(p_lines) > 500 then
    raise exception 'lines' using errcode = '22023';
  end if;
  insert into private.bank_statement_lines (account_id, order_id, paid_on, amount, seq, created_by)
  select p_account_id, o.id, x.paid_on, x.amount, x.seq, (select auth.uid())
  from jsonb_to_recordset(p_lines) x(code text, paid_on date, amount bigint, seq int)
  join private.transfer_orders o on o.code = x.code
  on conflict do nothing;
  get diagnostics v_saved = row_count;
  select coalesce(jsonb_agg(distinct x.code), '[]') into v_unknown
  from jsonb_to_recordset(p_lines) x(code text)
  where not exists (select 1 from private.transfer_orders o where o.code = x.code);
  return jsonb_build_object('saved', v_saved, 'unknown', v_unknown);
end
$$;

-- The status is worked out on each read, so it follows later approvals. The order's price is the base: "running"
-- is what has come in up to this line, "received" everything, "owed" what is above the price (all of a rejected one).
create function private.hq_statement()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.hq_statement_required();
  return jsonb_build_object(
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'bank_name', b.bank_name,
        'last4', right(b.iban, 4)) order by b.is_active desc, b.bank_name), '[]') from private.bank_accounts b),
    -- Orders HQ is waiting for, to place a line that carries no code.
    'open', (select coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'tenant', t.name, 'amount', o.amount)
        order by t.name), '[]')
      from private.transfer_orders o join public.tenants t on t.id = o.tenant_id
      where exists (select 1 from private.transfer_notices n
        where n.order_id = o.id and n.status in ('pending', 'review'))),
    'lines', (select coalesce(jsonb_agg(x.item order by x.paid_on desc, x.at desc), '[]') from (
      select l.paid_on, l.created_at as at, jsonb_build_object('id', l.id, 'tenant_id', t.id, 'tenant', t.name,
        'code', o.code, 'plan', o.plan_name, 'paid_on', l.paid_on, 'amount', l.amount, 'expected', o.amount,
        'received', l.received, 'approved', a.id is not null,
        'notice_id', coalesce(a.id, w.id, r.id), 'declared', coalesce(a.amount, w.amount, r.amount),
        'owed', case when a.id is null and w.id is null and r.id is not null then l.received
          else greatest(l.received - o.amount, 0) end,
        'status', case
          when l.running - l.amount >= o.amount then 'duplicate'
          when l.running > o.amount then 'over'
          -- Approved already: its own receipts, unless the day is far from the reported one.
          when a.id is not null then case when abs(l.paid_on - a.paid_on) <= 3 then 'recorded' else 'check' end
          when w.id is null and r.id is not null then 'rejected'
          when w.id is null then 'no_notice'
          when l.received < o.amount then 'short'
          else 'match' end) as item
      from (select s.*,
          sum(s.amount) over (partition by s.order_id order by s.paid_on, s.created_at, s.id) as running,
          sum(s.amount) over (partition by s.order_id) as received
        from private.bank_statement_lines s) l
      join private.transfer_orders o on o.id = l.order_id
      join public.tenants t on t.id = o.tenant_id
      left join lateral (select n.id, n.amount, n.paid_on from private.transfer_notices n
        left join private.transfer_payments y on y.id = n.payment_id
        where n.order_id = o.id and n.status = 'approved' and y.voided_at is null
        order by n.decided_at desc limit 1) a on true
      left join lateral (select n.id, n.amount from private.transfer_notices n
        where n.order_id = o.id and n.status in ('pending', 'review') order by n.submitted_at desc limit 1) w on true
      left join lateral (select n.id, n.amount from private.transfer_notices n
        where n.order_id = o.id and n.status = 'rejected' order by n.submitted_at desc limit 1) r on true
      order by l.paid_on desc, l.created_at desc limit 200) x));
end
$$;

-- For a line saved under the wrong account or firm.
create function private.hq_statement_delete(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.hq_statement_required();
  delete from private.bank_statement_lines where id = p_id;
end
$$;

create function public.hq_statement_delete(p_id uuid)
returns void
language sql security invoker set search_path = ''
as $$ select private.hq_statement_delete(p_id) $$;

create function public.hq_statement()
returns jsonb
language sql stable security invoker set search_path = ''
as $$ select private.hq_statement() $$;

create function public.hq_statement_save(p_account_id uuid, p_lines jsonb)
returns jsonb
language sql security invoker set search_path = ''
as $$ select private.hq_statement_save(p_account_id, p_lines) $$;

revoke all on function private.hq_statement_required(), private.hq_statement(), public.hq_statement(),
  private.hq_statement_save(uuid, jsonb), public.hq_statement_save(uuid, jsonb) from public, anon, authenticated;
grant execute on function private.hq_statement(), public.hq_statement(), private.hq_statement_save(uuid, jsonb),
  public.hq_statement_save(uuid, jsonb) to authenticated;
revoke all on function private.hq_statement_delete(uuid), public.hq_statement_delete(uuid) from public, anon, authenticated;
grant execute on function private.hq_statement_delete(uuid), public.hq_statement_delete(uuid) to authenticated;
