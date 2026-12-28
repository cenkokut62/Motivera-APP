-- A new IBAN, or a changed one, waits for a second person (doc §15). Until then firms keep seeing what they saw.
-- Edits that keep the IBAN, and closing an account, stay immediate.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.bank.approve', 'tenants');
-- sync:hq-permissions:end
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.bank.approve' from public.hq_roles r where r.name = 'Yönetici';

create table private.bank_account_changes (
  id uuid primary key default gen_random_uuid(),
  -- Null: a new account.
  account_id uuid references private.bank_accounts (id) on delete cascade,
  iban text not null check (iban ~ '^TR[0-9]{24}$'),
  bank_name text not null check (length(btrim(bank_name)) between 2 and 80),
  branch text check (length(branch) <= 80),
  holder text not null check (length(btrim(holder)) between 2 and 200),
  is_active boolean not null default true,
  status text not null default 'pending' check (status in ('pending', 'approved', 'withdrawn')),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default clock_timestamp(),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  -- Asked and approved by the same person, because nobody else could approve.
  self_approved boolean not null default false
);
-- One waiting request per account and per IBAN. A newer one replaces it under a new id.
create unique index bank_account_changes_account on private.bank_account_changes (account_id) where status = 'pending';
create unique index bank_account_changes_iban on private.bank_account_changes (iban) where status = 'pending';
create index bank_account_changes_account_all on private.bank_account_changes (account_id);
create index bank_account_changes_requested_by on private.bank_account_changes (requested_by);
create index bank_account_changes_decided_by on private.bank_account_changes (decided_by);
alter table private.bank_account_changes enable row level security;
revoke all on private.bank_account_changes from public, anon, authenticated;
create trigger audit_bank_account_changes after insert or update or delete on private.bank_account_changes
  for each row execute function private.write_audit_log();

create or replace function private.hq_bank_accounts()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (private.hq_has_permission('hq.bank.manage') or private.hq_has_permission('hq.bank.approve')) then
    perform private.hq_billing_required();
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'iban', b.iban, 'bank_name', b.bank_name,
      'branch', b.branch, 'holder', b.holder, 'active', b.is_active, 'updated_at', b.updated_at) order by b.created_at), '[]')
    from private.bank_accounts b);
end
$$;

create function private.hq_bank_changes()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (private.hq_has_permission('hq.bank.manage') or private.hq_has_permission('hq.bank.approve')) then
    raise exception 'hq.bank required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'account_id', c.account_id, 'iban', c.iban,
      'bank_name', c.bank_name, 'branch', c.branch, 'holder', c.holder,
      'requested_by', private.support_hq_name(c.requested_by), 'requested_at', c.requested_at,
      -- Whether the caller may approve this one.
      'can_approve', private.hq_has_permission('hq.bank.approve')
        and (c.requested_by is distinct from (select auth.uid()) or not private.hq_other_bank_approver(c.requested_by)))
      order by c.requested_at), '[]')
    from private.bank_account_changes c where c.status = 'pending');
end
$$;

create function private.hq_other_bank_approver(p_user uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.hq_role_assignments a
    join public.hq_role_permissions p on p.role_id = a.role_id and p.permission_key = 'hq.bank.approve'
    join public.hq_staff s on s.user_id = a.user_id
    where a.user_id is distinct from p_user)
$$;

-- p_id null: a new account. Returns whether an IBAN now waits for approval.
create or replace function private.hq_save_bank_account(p_id uuid, p_iban text, p_bank_name text, p_branch text,
  p_holder text, p_active boolean)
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
  if p_id is not null then
    select b.iban into v_old from private.bank_accounts b where b.id = p_id for update;
    if v_old is null then
      raise exception 'account not found' using errcode = 'P0002';
    end if;
  end if;
  if v_old = v_iban then
    update private.bank_accounts b set bank_name = btrim(p_bank_name), branch = nullif(btrim(p_branch), ''),
      holder = btrim(p_holder), is_active = coalesce(p_active, b.is_active), updated_at = clock_timestamp()
    where b.id = p_id;
    return false;
  end if;
  if exists (select 1 from private.bank_accounts b where b.iban = v_iban)
    or exists (select 1 from private.bank_account_changes c
      where c.status = 'pending' and c.iban = v_iban and (p_id is null or c.account_id is distinct from p_id)) then
    raise exception 'exists' using errcode = '23505';
  end if;
  if p_id is not null then
    -- Closing does not wait, even when it comes with a new IBAN.
    if p_active is false then
      update private.bank_accounts b set is_active = false, updated_at = clock_timestamp() where b.id = p_id;
    end if;
    update private.bank_account_changes c set status = 'withdrawn', decided_by = (select auth.uid()),
      decided_at = clock_timestamp()
    where c.account_id = p_id and c.status = 'pending';
  end if;
  insert into private.bank_account_changes (account_id, iban, bank_name, branch, holder, is_active, requested_by)
  values (p_id, v_iban, btrim(p_bank_name), nullif(btrim(p_branch), ''), btrim(p_holder), coalesce(p_active, true),
    (select auth.uid()));
  return true;
end
$$;

create function private.hq_approve_bank_change(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  c private.bank_account_changes;
  v_self boolean;
begin
  if not private.hq_has_permission('hq.bank.approve') then
    raise exception 'hq.bank.approve required' using errcode = '42501';
  end if;
  select * into c from private.bank_account_changes x where x.id = p_id for update;
  if c.id is null then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if c.status <> 'pending' then
    raise exception 'handled' using errcode = '55000';
  end if;
  v_self := c.requested_by is not distinct from (select auth.uid());
  if v_self and private.hq_other_bank_approver(c.requested_by) then
    raise exception 'own' using errcode = '42501';
  end if;
  if c.account_id is null then
    insert into private.bank_accounts (iban, bank_name, branch, holder, is_active, created_by)
    values (c.iban, c.bank_name, c.branch, c.holder, c.is_active, c.requested_by);
  else
    -- Open or closed stays as it is now: it may have changed while this waited.
    update private.bank_accounts b set iban = c.iban, bank_name = c.bank_name, branch = c.branch, holder = c.holder,
      updated_at = clock_timestamp()
    where b.id = c.account_id;
  end if;
  update private.bank_account_changes x set status = 'approved', decided_by = (select auth.uid()),
    decided_at = clock_timestamp(), self_approved = v_self
  where x.id = c.id;
  return jsonb_build_object('bank_name', c.bank_name, 'iban_end', right(c.iban, 4),
    'requested_by', private.support_hq_name(c.requested_by));
end
$$;

create function private.hq_withdraw_bank_change(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not (private.hq_has_permission('hq.bank.manage') or private.hq_has_permission('hq.bank.approve')) then
    raise exception 'hq.bank required' using errcode = '42501';
  end if;
  update private.bank_account_changes x set status = 'withdrawn', decided_by = (select auth.uid()),
    decided_at = clock_timestamp()
  where x.id = p_id and x.status = 'pending';
  if not found then
    raise exception 'handled' using errcode = '55000';
  end if;
end
$$;

create function public.hq_bank_changes() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.hq_bank_changes() $$;
create function public.hq_approve_bank_change(p_id uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select private.hq_approve_bank_change(p_id) $$;
create function public.hq_withdraw_bank_change(p_id uuid) returns void
language sql security invoker set search_path = '' as $$ select private.hq_withdraw_bank_change(p_id) $$;

revoke all on function private.hq_bank_changes(), private.hq_other_bank_approver(uuid),
  private.hq_approve_bank_change(uuid), private.hq_withdraw_bank_change(uuid), public.hq_bank_changes(),
  public.hq_approve_bank_change(uuid), public.hq_withdraw_bank_change(uuid) from public, anon, authenticated;
grant execute on function private.hq_bank_changes(), private.hq_approve_bank_change(uuid),
  private.hq_withdraw_bank_change(uuid), public.hq_bank_changes(), public.hq_approve_bank_change(uuid),
  public.hq_withdraw_bank_change(uuid) to authenticated;
