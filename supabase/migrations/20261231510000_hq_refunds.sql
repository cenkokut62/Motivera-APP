-- Refund records (doc §15): Motivera sends the money from its bank; HQ opens, approves and marks it sent.
-- The system moves no money and stores no recipient IBAN (a sole trader's IBAN is personal data; it stays in
-- the firm's written request). A refund never changes the paid period: a payment is voided on the firm's page.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.refunds.open', 'tenants'),
  ('hq.refunds.approve', 'tenants');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, p.key from public.hq_roles r, (values ('hq.refunds.open'), ('hq.refunds.approve')) p(key)
where r.name = 'Yönetici';

create table private.refunds (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  notice_id uuid references private.transfer_notices (id) on delete set null,
  amount bigint not null check (amount between 1 and 100000000000),
  reason text not null check (reason in ('duplicate', 'excess', 'rejected', 'withdrawal', 'defect')),
  note text check (length(note) <= 300),
  -- When the firm asked; a withdrawal is repaid within 14 days of this.
  requested_on date not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'sent', 'cancelled')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  -- Opened and approved by the same person, because nobody else could approve.
  self_approved boolean not null default false,
  sent_by uuid references auth.users (id) on delete set null,
  sent_on date,
  sent_at timestamptz,
  cancelled_by uuid references auth.users (id) on delete set null,
  cancelled_at timestamptz
);
-- The same money is not repaid twice for one report.
create unique index refunds_once on private.refunds (notice_id, reason) where status <> 'cancelled';
create index refunds_tenant on private.refunds (tenant_id, created_at desc);
create index refunds_notice on private.refunds (notice_id);
create index refunds_created_by on private.refunds (created_by);
create index refunds_approved_by on private.refunds (approved_by);
create index refunds_sent_by on private.refunds (sent_by);
create index refunds_cancelled_by on private.refunds (cancelled_by);
alter table private.refunds enable row level security;
revoke all on private.refunds from public, anon, authenticated;
-- No audit trigger: rows with a tenant_id are read by the firm, and the note is HQ's own. Every step is on the
-- firm's timeline through log_billing.

-- The note goes with the firm's data; the figures are Motivera's accounting record.
create or replace function private.forget_invoice_details()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.invoice_details where tenant_id = new.id;
  update private.refunds set note = null where tenant_id = new.id;
  return null;
end
$$;

-- p_key null: may see the list.
create function private.hq_refund_required(p_key text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') or not (case when p_key is null
      then private.hq_has_permission('hq.refunds.open') or private.hq_has_permission('hq.refunds.approve')
      else private.hq_has_permission(p_key) end) then
    raise exception '% required', coalesce(p_key, 'hq.refunds') using errcode = '42501';
  end if;
end
$$;

-- The refund with its firm locked, in that order everywhere.
create function private.hq_refund(p_id uuid)
returns private.refunds
language plpgsql security definer set search_path = ''
as $$
declare
  r private.refunds;
begin
  perform 1 from public.tenants t
    where t.id = (select x.tenant_id from private.refunds x where x.id = p_id) for update;
  select * into r from private.refunds x where x.id = p_id for update;
  if r.id is null then
    raise exception 'refund not found' using errcode = 'P0002';
  end if;
  return r;
end
$$;

create function private.hq_refunds()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.hq_refund_required(null);
  return (select coalesce(jsonb_agg(x.item order by x.done, x.at desc), '[]') from (
    select r.status in ('sent', 'cancelled') as done, r.created_at as at, jsonb_build_object('id', r.id,
      'status', r.status, 'tenant_id', t.id, 'tenant', t.name, 'code', o.code, 'amount', r.amount,
      'reported', n.amount, 'reason', r.reason, 'note', r.note, 'requested_on', r.requested_on,
      'created_at', r.created_at, 'created_by', private.support_hq_name(r.created_by),
      'approved_by', private.support_hq_name(r.approved_by), 'approved_at', r.approved_at,
      'self_approved', r.self_approved, 'sent_on', r.sent_on,
      -- Whether the caller may approve this one.
      'own', r.created_by = (select auth.uid()) and exists (select 1 from public.hq_role_assignments a
          join public.hq_role_permissions p on p.role_id = a.role_id
          where p.permission_key = 'hq.refunds.approve' and a.user_id <> r.created_by)) as item
    from private.refunds r
    join public.tenants t on t.id = r.tenant_id
    left join private.transfer_notices n on n.id = r.notice_id
    left join private.transfer_orders o on o.id = n.order_id
    order by r.status in ('sent', 'cancelled'), r.created_at desc limit 200) x);
end
$$;

create function private.hq_open_refund(p_tenant_id uuid, p_notice_id uuid, p_amount bigint, p_reason text,
  p_note text, p_requested_on date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants;
  v_id uuid;
begin
  perform private.hq_refund_required('hq.refunds.open');
  select * into t from public.tenants x where x.id = p_tenant_id for update;
  if t.id is null or (p_notice_id is not null and not exists (
      select 1 from private.transfer_notices n where n.id = p_notice_id and n.tenant_id = t.id)) then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if p_amount is null or p_reason is null or p_requested_on is null
    or p_requested_on > (now() at time zone 'Europe/Istanbul')::date then
    raise exception 'refund' using errcode = '22023';
  end if;
  insert into private.refunds (tenant_id, notice_id, amount, reason, note, requested_on, created_by)
  values (t.id, p_notice_id, p_amount, p_reason, nullif(btrim(p_note), ''), p_requested_on, (select auth.uid()))
  returning id into v_id;
  perform private.log_billing(t, 'İade kaydı açıldı', jsonb_build_object('type', 'refund_opened', 'amount', p_amount));
  return v_id;
end
$$;

create function private.hq_approve_refund(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r private.refunds;
  t public.tenants;
  v_self boolean;
begin
  perform private.hq_refund_required('hq.refunds.approve');
  r := private.hq_refund(p_id);
  if r.status <> 'pending' then
    raise exception 'already handled' using errcode = '55000';
  end if;
  v_self := r.created_by is not distinct from (select auth.uid());
  if v_self and exists (select 1 from public.hq_role_assignments a
      join public.hq_role_permissions p on p.role_id = a.role_id
      where p.permission_key = 'hq.refunds.approve' and a.user_id <> r.created_by) then
    raise exception 'own refund' using errcode = '42501';
  end if;
  update private.refunds set status = 'approved', approved_by = (select auth.uid()), approved_at = now(),
    self_approved = v_self
  where id = r.id;
  select * into t from public.tenants x where x.id = r.tenant_id;
  perform private.log_billing(t, 'İade onaylandı', jsonb_build_object('type', 'refund_approved', 'amount', r.amount));
end
$$;

create function private.hq_cancel_refund(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r private.refunds;
  t public.tenants;
begin
  if not private.hq_has_permission('hq.refunds.approve') then
    perform private.hq_refund_required('hq.refunds.open');
  end if;
  perform private.hq_refund_required(null);
  r := private.hq_refund(p_id);
  if r.status not in ('pending', 'approved') then
    raise exception 'already handled' using errcode = '55000';
  end if;
  update private.refunds set status = 'cancelled', cancelled_by = (select auth.uid()), cancelled_at = now()
  where id = r.id;
  select * into t from public.tenants x where x.id = r.tenant_id;
  perform private.log_billing(t, 'İade kaydı iptal edildi',
    jsonb_build_object('type', 'refund_cancelled', 'amount', r.amount));
end
$$;

-- After the money left the bank. Returns what the mail to the owner needs.
create function private.hq_refund_sent(p_id uuid, p_sent_on date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r private.refunds;
  t public.tenants;
begin
  perform private.hq_refund_required('hq.refunds.approve');
  r := private.hq_refund(p_id);
  if r.status <> 'approved' then
    raise exception 'not approved' using errcode = '55000';
  end if;
  if p_sent_on is null or p_sent_on > (now() at time zone 'Europe/Istanbul')::date
    or p_sent_on < r.requested_on then
    raise exception 'sent on' using errcode = '22023';
  end if;
  update private.refunds set status = 'sent', sent_by = (select auth.uid()), sent_at = now(), sent_on = p_sent_on
  where id = r.id;
  select * into t from public.tenants x where x.id = r.tenant_id;
  perform private.log_billing(t, 'İade gönderildi',
    jsonb_build_object('type', 'refund_sent', 'amount', r.amount));
  return jsonb_build_object('id', r.id, 'tenant', t.name, 'slug', t.slug, 'amount', r.amount, 'sent_on', p_sent_on,
    'email', (select u.email from auth.users u where u.id = t.owner_user_id));
end
$$;

create function public.hq_refunds() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_refunds() $$;
create function public.hq_open_refund(p_tenant_id uuid, p_notice_id uuid, p_amount bigint, p_reason text,
  p_note text, p_requested_on date) returns uuid
language sql security invoker set search_path = ''
as $$ select private.hq_open_refund(p_tenant_id, p_notice_id, p_amount, p_reason, p_note, p_requested_on) $$;
create function public.hq_approve_refund(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_approve_refund(p_id) $$;
create function public.hq_cancel_refund(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_cancel_refund(p_id) $$;
create function public.hq_refund_sent(p_id uuid, p_sent_on date) returns jsonb
language sql security invoker set search_path = '' as $$ select private.hq_refund_sent(p_id, p_sent_on) $$;

revoke all on function private.hq_refund_required(text), private.hq_refund(uuid) from public;
revoke all on function private.hq_refunds(), private.hq_open_refund(uuid, uuid, bigint, text, text, date),
  private.hq_approve_refund(uuid), private.hq_cancel_refund(uuid), private.hq_refund_sent(uuid, date),
  public.hq_refunds(), public.hq_open_refund(uuid, uuid, bigint, text, text, date), public.hq_approve_refund(uuid),
  public.hq_cancel_refund(uuid), public.hq_refund_sent(uuid, date) from public, anon;
grant execute on function private.hq_refunds(), private.hq_open_refund(uuid, uuid, bigint, text, text, date),
  private.hq_approve_refund(uuid), private.hq_cancel_refund(uuid), private.hq_refund_sent(uuid, date),
  public.hq_refunds(), public.hq_open_refund(uuid, uuid, bigint, text, text, date), public.hq_approve_refund(uuid),
  public.hq_cancel_refund(uuid), public.hq_refund_sent(uuid, date) to authenticated;
