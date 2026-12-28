-- Paying by bank transfer (doc §15): HQ keeps Motivera's bank accounts; the firm owner picks a package, gets a
-- reference code, sends the money and reports it with the receipt; HQ matches it with the statement, approves or
-- rejects it, and sends the invoice. Card payments (Polar) are not touched.
-- * Everything the owner does goes through owner-checked functions: a locked firm has no permissions, and it must
--   still be able to fill in its invoice details and pay.
-- * A reported payment waiting for HQ holds the lock back for at most three working days, once per period.
-- * A sole trader's tax number may be their TCKN: encrypted with the firm's key, shown masked.
-- * Receipts and invoices are Motivera's own payment records: they stay when the firm's data is deleted.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values ('hq.bank.manage', 'tenants');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.bank.manage' from public.hq_roles r where r.name = 'Yönetici';

-------------------------------------------------------------------------------
-- Tables
-------------------------------------------------------------------------------
create table private.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  iban text not null unique check (iban ~ '^TR[0-9]{24}$'),
  bank_name text not null check (length(btrim(bank_name)) between 2 and 80),
  branch text check (length(branch) <= 80),
  holder text not null check (length(btrim(holder)) between 2 and 200),
  is_active boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index bank_accounts_created_by on private.bank_accounts (created_by);
alter table private.bank_accounts enable row level security;
revoke all on private.bank_accounts from public, anon, authenticated;
create trigger audit_bank_accounts after insert or update or delete on private.bank_accounts
  for each row execute function private.write_audit_log();

-- What an invoice needs beyond the firm profile; kept apart, since every panel user reads the profile.
create table private.invoice_details (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  billing_email text check (billing_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(billing_email) <= 254),
  -- pgcrypto, the firm's key (private.seal).
  national_id bytea,
  national_id_mask text,
  updated_at timestamptz not null default now()
);
alter table private.invoice_details enable row level security;
revoke all on private.invoice_details from public, anon, authenticated;

create table private.transfer_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- The reference the owner writes on the transfer.
  code text not null unique,
  plan_id uuid references public.plans (id) on delete set null,
  plan_name text not null,
  months int not null check (months in (1, 3, 6, 12)),
  seats int not null check (seats between 1 and 100000),
  -- Kuruş, after the coupon.
  amount bigint not null check (amount > 0),
  discount bigint not null default 0 check (discount >= 0),
  terms_version text not null check (length(terms_version) between 1 and 20),
  created_by uuid references auth.users (id) on delete set null,
  -- Also when the terms were accepted.
  created_at timestamptz not null default clock_timestamp()
);
create index transfer_orders_tenant on private.transfer_orders (tenant_id, created_at desc);
create index transfer_orders_plan on private.transfer_orders (plan_id);
create index transfer_orders_created_by on private.transfer_orders (created_by);
alter table private.transfer_orders enable row level security;
revoke all on private.transfer_orders from public, anon, authenticated;

create table private.transfer_notices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  order_id uuid not null references private.transfer_orders (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'review', 'approved', 'rejected')),
  amount bigint not null check (amount between 1 and 100000000000),
  paid_on date not null,
  paid_time time,
  sender text not null check (length(btrim(sender)) between 2 and 200),
  sending_bank text not null check (length(btrim(sending_bank)) between 2 and 80),
  receipt_path text not null unique,
  code_written boolean not null default false,
  note text check (length(note) <= 500),
  -- The invoice details as they were when the owner paid.
  invoice jsonb not null,
  national_id bytea,
  national_id_mask text,
  submitted_by uuid references auth.users (id) on delete set null,
  submitted_at timestamptz not null default clock_timestamp(),
  -- The period that was running, and until when the lock waits for HQ. Both kept for a second report.
  period_end timestamptz,
  hold_until timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  reject_reason text check (length(reject_reason) <= 300),
  payment_id uuid references private.transfer_payments (id) on delete set null,
  invoice_no text check (length(btrim(invoice_no)) between 3 and 40),
  invoice_path text,
  invoice_sent_at timestamptz
);
-- One open report per firm: a second one would be the same money twice.
create unique index transfer_notices_open on private.transfer_notices (tenant_id) where status in ('pending', 'review');
create index transfer_notices_tenant on private.transfer_notices (tenant_id, submitted_at desc);
create index transfer_notices_order on private.transfer_notices (order_id);
create index transfer_notices_payment on private.transfer_notices (payment_id);
create index transfer_notices_submitted_by on private.transfer_notices (submitted_by);
create index transfer_notices_decided_by on private.transfer_notices (decided_by);
alter table private.transfer_notices enable row level security;
revoke all on private.transfer_notices from public, anon, authenticated;

create function private.forget_invoice_details()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.invoice_details where tenant_id = new.id;
  return null;
end
$$;
create trigger forget_invoice_details after update of status on public.tenants
  for each row when (new.status = 'anonymized') execute function private.forget_invoice_details();

-------------------------------------------------------------------------------
-- Rules
-------------------------------------------------------------------------------
-- The firm's owner, signed in as themself; also while the firm is locked.
create function private.owns_billing(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.tenants t where t.id = p_tenant_id and t.owner_user_id = (select auth.uid())
    and t.status <> 'anonymized') and private.second_factor_ok(p_tenant_id)
$$;

-- Turkish tax number (VKN), 10 digits with a check digit. Mirrors isValidTaxNo in packages/shared.
create function private.valid_tax_no(p text)
returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  v_sum int := 0;
  t int;
  m int;
begin
  if p is null or p !~ '^[0-9]{10}$' then
    return false;
  end if;
  for i in 0..8 loop
    t := (substr(p, i + 1, 1)::int + 9 - i) % 10;
    m := (t * (2 ^ (9 - i))::int) % 9;
    v_sum := v_sum + case when t <> 0 and m = 0 then 9 else m end;
  end loop;
  return (10 - v_sum % 10) % 10 = substr(p, 10, 1)::int;
end
$$;

-- What is missing or wrong for an invoice; empty: a payment may start.
create function private.invoice_problems(p_tenant_id uuid)
returns text[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(x.field order by x.n), '{}')
  from public.tenant_profiles p
  left join private.invoice_details d on d.tenant_id = p.tenant_id
  cross join lateral (values
    (1, 'legal_name', coalesce(length(btrim(p.legal_name)), 0) < 2),
    (2, 'tax_no', not (private.valid_tax_no(p.tax_no)
      or (p.company_type is not distinct from 'sole' and d.national_id is not null))),
    (3, 'tax_office', coalesce(length(btrim(p.tax_office)), 0) < 2),
    (4, 'billing_email', d.billing_email is null),
    (5, 'province', coalesce(length(btrim(p.province)), 0) < 2),
    (6, 'district', coalesce(length(btrim(p.district)), 0) < 2),
    (7, 'address', coalesce(length(btrim(p.address)), 0) < 10)
  ) x (n, field, bad)
  where p.tenant_id = p_tenant_id and x.bad
$$;

-- The last day of p_months months starting p_from. Mirrors lastPaidDay in packages/shared.
create function private.last_paid_day(p_from date, p_months int)
returns date
language sql immutable set search_path = ''
as $$
  select case when extract(day from p_from) > extract(day from m.last) then m.last
    else m.first + (extract(day from p_from)::int - 2) end
  from (select (date_trunc('month', p_from) + make_interval(months => p_months))::date as first,
    (date_trunc('month', p_from) + make_interval(months => p_months + 1))::date - 1 as last) m
$$;

-- What the firm's coupon takes off, in kuruş. Mirrors transferDiscount in packages/shared.
create function private.transfer_discount(p_tenant_id uuid, p_amount bigint, p_months int, p_from date)
returns bigint
language plpgsql stable security definer set search_path = ''
as $$
declare
  c record;
  v_covered int := p_months;
begin
  select * into c from private.tenant_coupon(p_tenant_id) x where x.state in ('waiting', 'transfer');
  if not found then
    return 0;
  end if;
  if c.duration = 'months' then
    v_covered := 0;
    while v_covered < p_months and case when c.until is not null
        then private.last_paid_day(p_from, v_covered + 1) <= c.until else v_covered < c.months end loop
      v_covered := v_covered + 1;
    end loop;
  end if;
  return round(p_amount::numeric * c.percent * v_covered / (100 * p_months));
end
$$;

create function private.card_running(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.tenant_subscriptions s where s.tenant_id = p_tenant_id and s.provider = 'polar'
    and s.status in ('active', 'trialing', 'past_due'))
$$;

create function private.transfer_waiting(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.transfer_notices n where n.tenant_id = p_tenant_id
    and n.status in ('pending', 'review'))
$$;

create function private.transfer_held(p_tenant_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.transfer_notices n where n.tenant_id = p_tenant_id
    and n.status in ('pending', 'review') and n.hold_until > now())
$$;

-- The end of the p_days-th working day after p_after: weekends and full holidays do not count.
create function private.working_days_after(p_after timestamptz, p_days int)
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_day date := (p_after at time zone 'Europe/Istanbul')::date;
  v_left int := p_days;
begin
  while v_left > 0 loop
    v_day := v_day + 1;
    if extract(isodow from v_day) < 6
      and not exists (select 1 from public.holidays h where h.day = v_day and not h.half_day) then
      v_left := v_left - 1;
    end if;
  end loop;
  return private.day_end(v_day);
end
$$;

-------------------------------------------------------------------------------
-- The owner
-------------------------------------------------------------------------------
create function private.my_transfer(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.owns_billing(p_tenant_id) then
    raise exception 'owner only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'banks', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'iban', b.iban, 'bank_name', b.bank_name,
        'branch', b.branch, 'holder', b.holder) order by b.created_at), '[]')
      from private.bank_accounts b where b.is_active),
    'invoice', (select jsonb_build_object('company_type', p.company_type, 'legal_name', p.legal_name, 'tax_no', p.tax_no,
        'tax_office', p.tax_office, 'billing_email', d.billing_email, 'province', p.province, 'district', p.district,
        'address', p.address, 'national_id_mask', d.national_id_mask)
      from public.tenant_profiles p left join private.invoice_details d on d.tenant_id = p.tenant_id
      where p.tenant_id = p_tenant_id),
    'problems', to_jsonb(private.invoice_problems(p_tenant_id)),
    'card_running', private.card_running(p_tenant_id),
    'blocked', public.tenant_blocked(p_tenant_id),
    'next_from', private.transfer_from(p_tenant_id),
    'staff', private.staff_count(p_tenant_id),
    -- The newest order still waiting for its money, so the same code is shown after coming back from the bank.
    'order', (select jsonb_build_object('id', o.id, 'code', o.code, 'plan_id', o.plan_id, 'months', o.months,
        'seats', o.seats, 'amount', o.amount, 'discount', o.discount)
      from private.transfer_orders o
      where o.tenant_id = p_tenant_id and o.created_at > now() - interval '30 days'
        and not private.transfer_waiting(p_tenant_id) and not exists (select 1 from private.transfer_notices n
        where n.order_id = o.id and n.status <> 'rejected')
      order by o.created_at desc limit 1),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'order_id', n.order_id, 'status', n.status, 'code', o.code,
        'plan', o.plan_name, 'months', o.months, 'seats', o.seats, 'expected', o.amount, 'amount', n.amount,
        'paid_on', n.paid_on, 'submitted_at', n.submitted_at, 'decided_at', n.decided_at,
        'reject_reason', n.reject_reason, 'hold_until', n.hold_until, 'invoice_no', n.invoice_no,
        'invoice_path', n.invoice_path, 'voided', y.voided_at is not null) order by n.submitted_at desc), '[]')
      from private.transfer_notices n
      join private.transfer_orders o on o.id = n.order_id
      left join private.transfer_payments y on y.id = n.payment_id
      where n.tenant_id = p_tenant_id));
end
$$;

-- p_data: legal_name, tax_no, tax_office, billing_email, province, district, address; company_type and national_id
-- may be left out. national_id: left out keeps the stored one, '' removes it.
create function private.save_invoice_info(p_tenant_id uuid, p_data jsonb)
returns text[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_national text := p_data ->> 'national_id';
  v_tax text := nullif(btrim(p_data ->> 'tax_no'), '');
begin
  if not private.owns_billing(p_tenant_id) then
    raise exception 'owner only' using errcode = '42501';
  end if;
  if v_tax is not null and not private.valid_tax_no(v_tax) then
    raise exception 'tax_no' using errcode = '22023';
  end if;
  if v_national <> '' and not coalesce(private.valid_national_id(v_national), false) then
    raise exception 'national_id' using errcode = '22023';
  end if;
  update public.tenant_profiles p set
    company_type = coalesce(nullif(p_data ->> 'company_type', ''), p.company_type),
    legal_name = nullif(btrim(p_data ->> 'legal_name'), ''),
    tax_no = v_tax,
    tax_office = nullif(btrim(p_data ->> 'tax_office'), ''),
    province = nullif(btrim(p_data ->> 'province'), ''),
    district = nullif(btrim(p_data ->> 'district'), ''),
    address = nullif(btrim(p_data ->> 'address'), '')
  where p.tenant_id = p_tenant_id;
  insert into private.invoice_details as d (tenant_id, billing_email, national_id, national_id_mask)
  values (p_tenant_id, nullif(lower(btrim(p_data ->> 'billing_email')), ''),
    private.seal(p_tenant_id, nullif(v_national, '')), '*********' || right(nullif(v_national, ''), 2))
  on conflict (tenant_id) do update set billing_email = excluded.billing_email, updated_at = now(),
    national_id = case when v_national is null then d.national_id else excluded.national_id end,
    national_id_mask = case when v_national is null then d.national_id_mask else excluded.national_id_mask end;
  return private.invoice_problems(p_tenant_id);
end
$$;

create function private.create_transfer_order(p_tenant_id uuid, p_plan_id uuid, p_months int, p_seats int,
  p_terms_version text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants;
  v_plan public.plans;
  v_full bigint;
  v_discount bigint;
  v_order private.transfer_orders;
  v_code text;
begin
  if not private.owns_billing(p_tenant_id) then
    raise exception 'owner only' using errcode = '42501';
  end if;
  select * into t from public.tenants x where x.id = p_tenant_id for update;
  if public.tenant_blocked(p_tenant_id) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  if private.card_running(p_tenant_id) then
    raise exception 'card' using errcode = '55000';
  end if;
  if private.transfer_waiting(p_tenant_id) then
    raise exception 'waiting' using errcode = '55000';
  end if;
  if cardinality(private.invoice_problems(p_tenant_id)) > 0 then
    raise exception 'invoice' using errcode = '22023';
  end if;
  select * into v_plan from public.plans p where p.id = p_plan_id and (p.is_active
    or p.id = (select s.plan_id from public.tenant_subscriptions s where s.tenant_id = p_tenant_id));
  if v_plan.id is null or p_months is null or p_months not in (1, 3, 6, 12) or p_seats is null
    or p_seats not between greatest(v_plan.min_seats, private.staff_count(p_tenant_id), 1) and 100000 then
    raise exception 'order' using errcode = '22023';
  end if;
  if not exists (select 1 from private.bank_accounts b where b.is_active) then
    raise exception 'no bank' using errcode = '55000';
  end if;
  -- A year has its own price.
  v_full := (case when p_months = 12 then v_plan.yearly_price else v_plan.monthly_price * p_months end)::bigint * p_seats;
  v_discount := private.transfer_discount(p_tenant_id, v_full, p_months, private.transfer_from(p_tenant_id));

  -- The same choice again keeps its code.
  select * into v_order from private.transfer_orders o where o.tenant_id = p_tenant_id and o.plan_id = v_plan.id
    and o.months = p_months and o.seats = p_seats and o.amount = v_full - v_discount and o.terms_version = p_terms_version
    and not exists (select 1 from private.transfer_notices n where n.order_id = o.id)
    order by o.created_at desc limit 1;
  if v_order.id is null then
    for attempt in 1..20 loop
      -- Four digits; five when those keep colliding.
      v_code := 'MTR-' || to_char(now() at time zone 'Europe/Istanbul', 'YYYY') || '-' || case when attempt < 6
        then lpad(floor(random() * 10000)::int::text, 4, '0') else lpad(floor(random() * 100000)::int::text, 5, '0') end;
      insert into private.transfer_orders (tenant_id, code, plan_id, plan_name, months, seats, amount, discount,
        terms_version, created_by)
      values (p_tenant_id, v_code, v_plan.id, v_plan.name, p_months, p_seats, v_full - v_discount, v_discount,
        p_terms_version, (select auth.uid()))
      on conflict (code) do nothing returning * into v_order;
      exit when v_order.id is not null;
    end loop;
  end if;
  return jsonb_build_object('id', v_order.id, 'code', v_order.code, 'amount', v_order.amount,
    'discount', v_order.discount);
end
$$;

-- Receipt and invoice files: "<tenant id>/receipt|invoice/<random id>.<ext>"; the tenant of one, or null.
create function private.billing_file_tenant(p_name text, p_kind text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case when p_name ~ ('^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/' || p_kind || '/[0-9a-f-]{36}\.(pdf|jpg|png)$')
    then split_part(p_name, '/', 1)::uuid end
$$;

create function private.submit_transfer_notice(p_order_id uuid, p_amount bigint, p_sender text, p_bank text,
  p_paid_on date, p_paid_time time, p_receipt_path text, p_code_written boolean, p_note text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o private.transfer_orders;
  t public.tenants;
  s public.tenant_subscriptions;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_period timestamptz;
  v_lock timestamptz;
  v_hold timestamptz;
  v_id uuid;
begin
  select * into o from private.transfer_orders x where x.id = p_order_id;
  if o.id is null or not private.owns_billing(o.tenant_id) then
    raise exception 'owner only' using errcode = '42501';
  end if;
  select * into t from public.tenants x where x.id = o.tenant_id for update;
  if public.tenant_blocked(t.id) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  if private.card_running(t.id) then
    raise exception 'card' using errcode = '55000';
  end if;
  if private.transfer_waiting(t.id) then
    raise exception 'waiting' using errcode = '55000';
  end if;
  if exists (select 1 from private.transfer_notices n where n.order_id = o.id and n.status = 'approved') then
    raise exception 'order paid' using errcode = '55000';
  end if;
  if cardinality(private.invoice_problems(t.id)) > 0 then
    raise exception 'invoice' using errcode = '22023';
  end if;
  -- The same limits as HQ's own entry, so that what arrives can be approved.
  if p_amount is null or p_amount not between 1 and 100000000000
    or p_paid_on is null or p_paid_on not between v_today - 366 and v_today
    or p_receipt_path is null or private.billing_file_tenant(p_receipt_path, 'receipt') is distinct from t.id
    or not exists (select 1 from storage.objects f where f.bucket_id = 'billing-files' and f.name = p_receipt_path) then
    raise exception 'notice' using errcode = '22023';
  end if;

  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id and x.provider = 'transfer';
  if t.status = 'trial' then
    v_period := t.trial_ends_at;
    v_lock := t.trial_ends_at;
  elsif t.status = 'active' and s.status in ('active', 'past_due') then
    v_period := s.current_period_end;
    v_lock := case when s.status = 'past_due' then s.locks_at
      when s.cancel_at_period_end then s.current_period_end else s.current_period_end + interval '7 days' end;
  end if;
  if v_period is not null then
    select n.hold_until into v_hold from private.transfer_notices n
    where n.tenant_id = t.id and n.period_end = v_period order by n.submitted_at limit 1;
    v_hold := coalesce(v_hold, private.working_days_after(greatest(now(), v_lock), 3));
  end if;

  insert into private.transfer_notices (tenant_id, order_id, amount, paid_on, paid_time, sender, sending_bank,
    receipt_path, code_written, note, invoice, national_id, national_id_mask, submitted_by, period_end, hold_until)
  select t.id, o.id, p_amount, p_paid_on, p_paid_time, btrim(p_sender), btrim(p_bank), p_receipt_path,
    coalesce(p_code_written, false), nullif(btrim(p_note), ''),
    jsonb_build_object('legal_name', p.legal_name, 'tax_no', p.tax_no, 'tax_office', p.tax_office,
      'billing_email', d.billing_email, 'province', p.province, 'district', p.district, 'address', p.address),
    d.national_id, d.national_id_mask, (select auth.uid()), v_period, v_hold
  from public.tenant_profiles p join private.invoice_details d on d.tenant_id = p.tenant_id
  where p.tenant_id = t.id
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', o.code, 'amount', p_amount, 'tenant', t.name, 'slug', t.slug,
    'email', (select u.email from auth.users u where u.id = t.owner_user_id), 'hold_until', v_hold);
end
$$;

-------------------------------------------------------------------------------
-- HQ
-------------------------------------------------------------------------------
create function private.hq_billing_required()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.billing.manage') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.billing.manage and hq.tenants.view required' using errcode = '42501';
  end if;
end
$$;

create function private.hq_transfers(p_status text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.hq_billing_required();
  return jsonb_build_object(
    'counts', (select jsonb_build_object(
        'open', count(*) filter (where n.status in ('pending', 'review')),
        'approved', count(*) filter (where n.status = 'approved'),
        'rejected', count(*) filter (where n.status = 'rejected'),
        'uninvoiced', count(*) filter (where n.status = 'approved' and n.invoice_sent_at is null))
      from private.transfer_notices n),
    'items', (select coalesce(jsonb_agg(x.item order by x.at desc), '[]') from (
      select n.submitted_at as at, jsonb_build_object('id', n.id, 'status', n.status, 'tenant_id', t.id,
        'tenant', t.name, 'slug', t.slug, 'code', o.code, 'plan', o.plan_name, 'months', o.months, 'seats', o.seats,
        'expected', o.amount, 'discount', o.discount, 'amount', n.amount, 'paid_on', n.paid_on, 'paid_time', n.paid_time,
        'sender', n.sender, 'sending_bank', n.sending_bank, 'receipt_path', n.receipt_path,
        'code_written', n.code_written, 'note', n.note, 'invoice', n.invoice, 'national_id_mask', n.national_id_mask,
        'submitted_at', n.submitted_at, 'hold_until', n.hold_until, 'decided_at', n.decided_at,
        'decided_by', private.support_hq_name(n.decided_by), 'reject_reason', n.reject_reason,
        'invoice_no', n.invoice_no, 'invoice_path', n.invoice_path, 'invoice_sent_at', n.invoice_sent_at,
        'voided', y.voided_at is not null, 'card_running', private.card_running(t.id),
        'next_from', private.transfer_from(t.id), 'staff', private.staff_count(t.id)) as item
      from private.transfer_notices n
      join private.transfer_orders o on o.id = n.order_id
      join public.tenants t on t.id = n.tenant_id
      left join private.transfer_payments y on y.id = n.payment_id
      where case p_status when 'open' then n.status in ('pending', 'review') else n.status = p_status end
      order by n.submitted_at desc limit 200) x));
end
$$;

-- The notice with its firm locked, in that order everywhere; refuses who may not.
create function private.hq_notice(p_notice_id uuid)
returns private.transfer_notices
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices;
begin
  perform private.hq_billing_required();
  perform 1 from public.tenants t
    where t.id = (select x.tenant_id from private.transfer_notices x where x.id = p_notice_id) for update;
  select * into n from private.transfer_notices x where x.id = p_notice_id for update;
  if n.id is null then
    raise exception 'notice not found' using errcode = 'P0002';
  end if;
  return n;
end
$$;

-- What the mails about a notice need.
create function private.notice_mail(p_notice_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', n.id, 'tenant_id', t.id, 'tenant', t.name, 'slug', t.slug, 'code', o.code,
    'amount', n.amount, 'email', (select u.email from auth.users u where u.id = t.owner_user_id),
    'invoice_email', n.invoice ->> 'billing_email', 'invoice_no', n.invoice_no, 'invoice_path', n.invoice_path,
    'reason', n.reject_reason,
    'until', (select y.until_on from private.transfer_payments y where y.id = n.payment_id))
  from private.transfer_notices n
  join private.transfer_orders o on o.id = n.order_id
  join public.tenants t on t.id = n.tenant_id
  where n.id = p_notice_id
$$;

create function private.hq_review_transfer(p_notice_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
begin
  if n.status <> 'pending' then
    raise exception 'already handled' using errcode = '55000';
  end if;
  update private.transfer_notices set status = 'review' where id = n.id;
end
$$;

-- p_from: the first day HQ saw, so that a payment entered by hand meanwhile does not extend the firm twice.
create function private.hq_approve_transfer(p_notice_id uuid, p_from date)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
  o private.transfer_orders;
begin
  if n.status not in ('pending', 'review') then
    raise exception 'already handled' using errcode = '55000';
  end if;
  select * into o from private.transfer_orders x where x.id = n.order_id;
  -- Staff may have grown since the order: the period covers everybody.
  perform private.hq_record_transfer(n.tenant_id, o.plan_id,
    greatest(o.seats, private.staff_count(n.tenant_id), (select p.min_seats from public.plans p where p.id = o.plan_id)),
    case when o.months = 12 then 'year' else 'month' end, p_from, private.last_paid_day(p_from, o.months),
    n.amount, n.paid_on, o.code);
  update private.transfer_notices set status = 'approved', decided_by = (select auth.uid()), decided_at = now(),
    payment_id = (select y.id from private.transfer_payments y where y.tenant_id = n.tenant_id
      order by y.created_at desc limit 1)
  where id = n.id;
  return private.notice_mail(n.id);
end
$$;

create function private.hq_reject_transfer(p_notice_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
  t public.tenants;
begin
  if n.status not in ('pending', 'review') then
    raise exception 'already handled' using errcode = '55000';
  end if;
  if p_reason is null or length(btrim(p_reason)) not between 3 and 300 then
    raise exception 'reason needed' using errcode = '22023';
  end if;
  update private.transfer_notices set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(),
    reject_reason = btrim(p_reason)
  where id = n.id;
  select * into t from public.tenants x where x.id = n.tenant_id;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', 'transfer_rejected', 'amount', n.amount));
  return private.notice_mail(n.id);
end
$$;

-- The invoice Motivera cut for an approved payment; again to replace a wrong file.
create function private.hq_transfer_invoice(p_notice_id uuid, p_number text, p_path text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
begin
  if n.status <> 'approved' then
    raise exception 'not approved' using errcode = '55000';
  end if;
  if p_number is null or length(btrim(p_number)) not between 3 and 40
    or p_path is null or private.billing_file_tenant(p_path, 'invoice') is distinct from n.tenant_id or p_path !~ '\.pdf$'
    or not exists (select 1 from storage.objects f where f.bucket_id = 'billing-files' and f.name = p_path) then
    raise exception 'invoice' using errcode = '22023';
  end if;
  update private.transfer_notices set invoice_no = btrim(p_number), invoice_path = p_path, invoice_sent_at = null
  where id = n.id;
  return private.notice_mail(n.id);
end
$$;

-- The mail with the invoice left.
create function private.hq_transfer_invoice_sent(p_notice_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
begin
  update private.transfer_notices set invoice_sent_at = now() where id = n.id and invoice_path is not null;
end
$$;

-- A sole trader's TCKN, for writing the invoice; every look is on the firm's timeline.
create function private.hq_transfer_national_id(p_notice_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  n private.transfer_notices := private.hq_notice(p_notice_id);
  t public.tenants;
begin
  if n.national_id is null then
    return null;
  end if;
  select * into t from public.tenants x where x.id = n.tenant_id;
  perform private.log_billing(t, 'Fatura için TCKN görüntülendi', jsonb_build_object('type', 'national_id'));
  return private.unseal(n.tenant_id, n.national_id);
end
$$;

create function private.hq_bank_accounts()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.bank.manage') then
    perform private.hq_billing_required();
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'iban', b.iban, 'bank_name', b.bank_name,
      'branch', b.branch, 'holder', b.holder, 'active', b.is_active, 'updated_at', b.updated_at) order by b.created_at), '[]')
    from private.bank_accounts b);
end
$$;

-- p_id null: a new account. Returns whether the money now goes to a different IBAN.
create function private.hq_save_bank_account(p_id uuid, p_iban text, p_bank_name text, p_branch text, p_holder text,
  p_active boolean)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_iban text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'));
  v_old text;
begin
  if not private.hq_has_permission('hq.bank.manage') then
    raise exception 'hq.bank.manage required' using errcode = '42501';
  end if;
  if not coalesce(private.valid_iban(v_iban), false) then
    raise exception 'iban' using errcode = '22023';
  end if;
  if p_id is null then
    insert into private.bank_accounts (iban, bank_name, branch, holder, is_active, created_by)
    values (v_iban, btrim(p_bank_name), nullif(btrim(p_branch), ''), btrim(p_holder), coalesce(p_active, true),
      (select auth.uid()));
    return true;
  end if;
  select b.iban into v_old from private.bank_accounts b where b.id = p_id for update;
  if v_old is null then
    raise exception 'account not found' using errcode = 'P0002';
  end if;
  update private.bank_accounts b set iban = v_iban, bank_name = btrim(p_bank_name), branch = nullif(btrim(p_branch), ''),
    holder = btrim(p_holder), is_active = coalesce(p_active, b.is_active), updated_at = clock_timestamp()
  where b.id = p_id;
  return v_old <> v_iban;
end
$$;

-- For the BFF: who at Motivera hears of it.
create function public.hq_emails_with(p_key text)
returns setof text
language sql stable security definer set search_path = ''
as $$
  select distinct u.email::text
  from public.hq_role_assignments a
  join public.hq_role_permissions p on p.role_id = a.role_id and p.permission_key = p_key
  join public.hq_staff s on s.user_id = a.user_id
  join auth.users u on u.id = a.user_id
  where u.email is not null
$$;

-------------------------------------------------------------------------------
-- Files
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('billing-files', 'billing-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png']);
create policy "owner and hq billing read billing files" on storage.objects for select to authenticated
  using (bucket_id = 'billing-files' and (private.owns_billing(coalesce(private.billing_file_tenant(name, 'receipt'),
      private.billing_file_tenant(name, 'invoice'))) or (select private.hq_has_permission('hq.billing.manage'))));
create policy "owner uploads receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'billing-files' and private.owns_billing(private.billing_file_tenant(name, 'receipt')));
create policy "hq billing uploads invoices" on storage.objects for insert to authenticated
  with check (bucket_id = 'billing-files' and private.billing_file_tenant(name, 'invoice') is not null
    and (select private.hq_has_permission('hq.billing.manage')));

-------------------------------------------------------------------------------
-- Changed: a reported payment holds the lock back, and no reminder asks to pay meanwhile.
-------------------------------------------------------------------------------
create or replace function private.run_tenant_lifecycle()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
  v_status text;
begin
  for t in
    select id from public.tenants
    where status = 'trial' and trial_ends_at <= now() and not private.transfer_held(id)
    for update skip locked
  loop
    update public.tenants set status = 'locked' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, null, 'trial', 'locked', 'Deneme süresi doldu');
  end loop;

  -- Paid by transfer: the period ends, seven days to pay, then the lock. One that HQ ended gets no extra days.
  for t in
    select x.id, x.status, s.status as paid, s.cancel_at_period_end
    from public.tenant_subscriptions s join public.tenants x on x.id = s.tenant_id
    where s.provider = 'transfer' and x.status <> 'anonymized'
      and (s.status = 'active' and s.current_period_end <= now() or s.status = 'past_due' and s.locks_at <= now())
      -- Only the steps that lock wait; the seven days start as usual.
      and not ((s.status = 'past_due' or s.cancel_at_period_end) and private.transfer_held(x.id))
    for update skip locked
  loop
    v_status := case when t.paid = 'past_due' then 'unpaid' when t.cancel_at_period_end then 'canceled' else 'past_due' end;
    update public.tenant_subscriptions s set status = v_status, updated_at = now(),
      -- Seven whole days, also when this job ran late.
      locks_at = case when v_status = 'past_due' then greatest(s.current_period_end, now() - interval '1 day') + interval '7 days' end
    where s.tenant_id = t.id;
    if v_status <> 'past_due' and t.status = 'active' then
      update public.tenants set status = 'locked' where id = t.id;
      insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
      values (t.id, null, 'active', 'locked',
        case v_status when 'unpaid' then 'Havale ödemesi gelmedi' else 'Havale aboneliği sona erdi' end);
    end if;
  end loop;

  for t in
    select id from public.tenants
    where status = 'locked' and private.locked_since(id) <= now() - interval '30 days'
      and not private.transfer_waiting(id)
    for update skip locked
  loop
    update public.tenants set status = 'anonymization_ready' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, null, 'locked', 'anonymization_ready', '30 gün kilitli kaldı');
  end loop;
end
$$;

create or replace function public.claim_tenant_notices()
returns table (
  tenant_id uuid,
  tenant_name text,
  slug text,
  owner_email text,
  kind text,
  ref timestamptz,
  day integer,
  deadline timestamptz
)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select t.id, t.name, t.slug, u.email::text as email, 'trial'::text as kind, t.trial_ends_at as ref,
      15 - ceil(extract(epoch from t.trial_ends_at - now()) / 86400)::int as day,
      t.trial_ends_at as deadline
    from public.tenants t join auth.users u on u.id = t.owner_user_id
    where t.status = 'trial' and t.trial_ends_at > now() and not private.transfer_waiting(t.id)
    union all
    select t.id, t.name, t.slug, u.email::text, 'locked', s.since,
      floor(extract(epoch from now() - s.since) / 86400)::int + 1,
      s.since + interval '30 days'
    from public.tenants t
    join auth.users u on u.id = t.owner_user_id
    cross join lateral (select private.locked_since(t.id) as since) s
    where t.status = 'locked' and s.since is not null and not private.transfer_waiting(t.id)
    union all
    select t.id, t.name, t.slug, u.email::text, case s.status when 'active' then 'transfer' else 'transfer_due' end,
      s.current_period_end,
      case s.status when 'active' then ceil(extract(epoch from s.current_period_end - now()) / 86400)::int else 0 end,
      case s.status when 'active' then s.current_period_end else s.locks_at end
    from public.tenant_subscriptions s
    join public.tenants t on t.id = s.tenant_id
    join auth.users u on u.id = t.owner_user_id
    where s.provider = 'transfer' and t.status = 'active' and not s.cancel_at_period_end
      and not private.transfer_waiting(t.id)
      and (s.status = 'active' and s.current_period_end > now() or s.status = 'past_due' and s.locks_at > now())
  ),
  claimed as (
    insert into private.tenant_notices (tenant_id, kind, ref, day)
    select d.id, d.kind, d.ref, d.day from due d
    where d.email is not null
      and ((d.kind = 'trial' and d.day in (7, 11, 13, 14)) or (d.kind = 'locked' and d.day in (1, 15, 25, 29))
        or (d.kind = 'transfer' and d.day in (14, 7, 1)) or d.kind = 'transfer_due')
    on conflict do nothing
    returning tenant_notices.tenant_id, tenant_notices.kind, tenant_notices.ref, tenant_notices.day
  )
  select d.id, d.name, d.slug, d.email, d.kind, d.ref, d.day, d.deadline
  from claimed c join due d on d.id = c.tenant_id and d.kind = c.kind and d.ref = c.ref and d.day = c.day
$$;

-------------------------------------------------------------------------------
-- Public wrappers and grants
-------------------------------------------------------------------------------
create function public.my_transfer(p_tenant_id uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.my_transfer(p_tenant_id) $$;
create function public.save_invoice_info(p_tenant_id uuid, p_data jsonb) returns text[]
language sql security invoker set search_path = '' as $$ select private.save_invoice_info(p_tenant_id, p_data) $$;
create function public.create_transfer_order(p_tenant_id uuid, p_plan_id uuid, p_months int, p_seats int, p_terms_version text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.create_transfer_order(p_tenant_id, p_plan_id, p_months, p_seats, p_terms_version) $$;
create function public.submit_transfer_notice(p_order_id uuid, p_amount bigint, p_sender text, p_bank text, p_paid_on date,
  p_paid_time time, p_receipt_path text, p_code_written boolean, p_note text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.submit_transfer_notice(p_order_id, p_amount, p_sender, p_bank, p_paid_on, p_paid_time,
  p_receipt_path, p_code_written, p_note) $$;
create function public.invoice_problems(p_tenant_id uuid) returns text[]
language sql stable security definer set search_path = '' as $$ select private.invoice_problems(p_tenant_id) $$;
create function public.transfer_waiting(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$ select private.transfer_waiting(p_tenant_id) $$;
create function public.hq_transfers(p_status text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_transfers(p_status) $$;
create function public.hq_review_transfer(p_notice_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_review_transfer(p_notice_id) $$;
create function public.hq_approve_transfer(p_notice_id uuid, p_from date) returns jsonb
language sql security invoker set search_path = '' as $$ select private.hq_approve_transfer(p_notice_id, p_from) $$;
create function public.hq_reject_transfer(p_notice_id uuid, p_reason text) returns jsonb
language sql security invoker set search_path = '' as $$ select private.hq_reject_transfer(p_notice_id, p_reason) $$;
create function public.hq_transfer_invoice(p_notice_id uuid, p_number text, p_path text) returns jsonb
language sql security invoker set search_path = ''
as $$ select private.hq_transfer_invoice(p_notice_id, p_number, p_path) $$;
create function public.hq_transfer_invoice_sent(p_notice_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_transfer_invoice_sent(p_notice_id) $$;
create function public.hq_transfer_national_id(p_notice_id uuid) returns text
language sql security invoker set search_path = '' as $$ select private.hq_transfer_national_id(p_notice_id) $$;
create function public.hq_bank_accounts() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_bank_accounts() $$;
create function public.hq_save_bank_account(p_id uuid, p_iban text, p_bank_name text, p_branch text, p_holder text, p_active boolean)
returns boolean language sql security invoker set search_path = ''
as $$ select private.hq_save_bank_account(p_id, p_iban, p_bank_name, p_branch, p_holder, p_active) $$;

revoke all on function private.forget_invoice_details(), private.owns_billing(uuid), private.valid_tax_no(text),
  private.invoice_problems(uuid),
  private.last_paid_day(date, int), private.transfer_discount(uuid, bigint, int, date), private.card_running(uuid),
  private.transfer_waiting(uuid), private.transfer_held(uuid), private.working_days_after(timestamptz, int),
  private.my_transfer(uuid), private.save_invoice_info(uuid, jsonb),
  private.create_transfer_order(uuid, uuid, int, int, text), private.billing_file_tenant(text, text),
  private.submit_transfer_notice(uuid, bigint, text, text, date, time, text, boolean, text),
  private.hq_billing_required(), private.hq_transfers(text), private.hq_notice(uuid), private.notice_mail(uuid),
  private.hq_review_transfer(uuid), private.hq_approve_transfer(uuid, date), private.hq_reject_transfer(uuid, text),
  private.hq_transfer_invoice(uuid, text, text), private.hq_transfer_invoice_sent(uuid),
  private.hq_transfer_national_id(uuid), private.hq_bank_accounts(),
  private.hq_save_bank_account(uuid, text, text, text, text, boolean), public.hq_emails_with(text),
  public.my_transfer(uuid), public.save_invoice_info(uuid, jsonb),
  public.create_transfer_order(uuid, uuid, int, int, text),
  public.submit_transfer_notice(uuid, bigint, text, text, date, time, text, boolean, text),
  public.invoice_problems(uuid), public.transfer_waiting(uuid), public.hq_transfers(text),
  public.hq_review_transfer(uuid), public.hq_approve_transfer(uuid, date), public.hq_reject_transfer(uuid, text),
  public.hq_transfer_invoice(uuid, text, text), public.hq_transfer_invoice_sent(uuid),
  public.hq_transfer_national_id(uuid), public.hq_bank_accounts(),
  public.hq_save_bank_account(uuid, text, text, text, text, boolean)
  from public, anon, authenticated;
-- The storage policies call these two.
grant execute on function private.owns_billing(uuid), private.billing_file_tenant(text, text) to authenticated;
grant execute on function private.my_transfer(uuid), private.save_invoice_info(uuid, jsonb),
  private.create_transfer_order(uuid, uuid, int, int, text),
  private.submit_transfer_notice(uuid, bigint, text, text, date, time, text, boolean, text),
  private.hq_transfers(text), private.hq_review_transfer(uuid), private.hq_approve_transfer(uuid, date),
  private.hq_reject_transfer(uuid, text), private.hq_transfer_invoice(uuid, text, text),
  private.hq_transfer_invoice_sent(uuid), private.hq_transfer_national_id(uuid), private.hq_bank_accounts(),
  private.hq_save_bank_account(uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.my_transfer(uuid), public.save_invoice_info(uuid, jsonb),
  public.create_transfer_order(uuid, uuid, int, int, text),
  public.submit_transfer_notice(uuid, bigint, text, text, date, time, text, boolean, text),
  public.hq_transfers(text), public.hq_review_transfer(uuid), public.hq_approve_transfer(uuid, date),
  public.hq_reject_transfer(uuid, text), public.hq_transfer_invoice(uuid, text, text),
  public.hq_transfer_invoice_sent(uuid), public.hq_transfer_national_id(uuid), public.hq_bank_accounts(),
  public.hq_save_bank_account(uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.hq_emails_with(text), public.invoice_problems(uuid), public.transfer_waiting(uuid)
  to service_role;
