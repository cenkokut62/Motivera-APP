-- One mobile number, one person (decision 2026-12-16). The temporary code goes by SMS to the account's
-- phone, so a wrong number must be caught while the card is typed, and a corrected number must reach
-- the account. Cards of one firm were already unique per (tenant_id, mobile_phone); accounts are unique
-- by auth.users.phone.

-- The card form asks while it is filled in. True when another card of the firm has the number, or an
-- account that is not this card's person (same e-mail, the rule of resolve_account) holds it.
create function public.phone_in_use(p_tenant_id uuid, p_phone text, p_employee_id uuid default null,
  p_email text default null)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (private.has_permission(p_tenant_id, 'employees.create')
      or private.has_permission(p_tenant_id, 'employees.personal.edit'))
    and (
      exists (select 1 from public.employee_personal p
        where p.tenant_id = p_tenant_id and p.mobile_phone = p_phone
          and p.employee_id is distinct from p_employee_id)
      or exists (select 1 from auth.users u
        where u.phone = ltrim(p_phone, '+')
          and u.id is distinct from (select e.user_id from public.employees e where e.id = p_employee_id)
          and (p_email is null or lower(u.email) is distinct from lower(trim(p_email))))
    )
$$;

revoke all on function public.phone_in_use(uuid, text, uuid, text) from public, anon;
grant execute on function public.phone_in_use(uuid, text, uuid, text) to authenticated;

-- A corrected number on the card moves the account's phone while the person still waits for a code,
-- so "Yeni geçici kod gönder" reaches the new number. A number another account holds fails with
-- users_phone_key. shortcut: accounts with a password keep their phone, decide in PR 2.4 (mobile login).
create function private.sync_pending_account_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update auth.users u set phone = ltrim(new.mobile_phone, '+')
  from public.employees e
  join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id
  where e.id = new.employee_id and u.id = e.user_id
    and u.phone is distinct from ltrim(new.mobile_phone, '+');
  return new;
end
$$;

create trigger sync_pending_account_phone after update of mobile_phone on public.employee_personal
  for each row when (old.mobile_phone is distinct from new.mobile_phone)
  execute function private.sync_pending_account_phone();
