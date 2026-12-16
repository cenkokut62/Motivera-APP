-- SMS delivery reports (decision doc §2.5, 2026-12-16). The account notice SMS keeps the provider's
-- order id on the temporary code; İleti Merkezi's webhook (BFF) then marks it delivered or undelivered,
-- and the card shows "SMS ulaşmadı". The webhook carries the text (the code), so nothing but the
-- status is stored. A new code clears both columns through mark_temp_code_notified.

alter table private.temp_codes
  add column sms_order_id text,
  add column sms_status text check (sms_status in ('accepted', 'delivered', 'undelivered'));
create index temp_codes_sms_order_idx on private.temp_codes (sms_order_id) where sms_order_id is not null;

-- Same call as before plus the order id of the SMS, if one went out.
drop function public.mark_temp_code_notified(uuid, text);
create function public.mark_temp_code_notified(p_user_id uuid, p_error text, p_sms_order_id text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.temp_codes set
    notified_at = case when p_error is null then now() end,
    notify_error = p_error,
    sms_order_id = p_sms_order_id,
    sms_status = case when p_sms_order_id is not null then 'accepted' end
  where user_id = p_user_id
$$;

-- A report for an order no code holds (Supabase hook OTPs, an older code) changes nothing.
-- Only the first final report counts; a late "accepted" never undoes it.
create function public.record_sms_delivery(p_order_id text, p_status text)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.temp_codes set sms_status = p_status
  where sms_order_id = p_order_id and sms_status = 'accepted'
    and p_status in ('delivered', 'undelivered')
$$;

revoke all on function public.mark_temp_code_notified(uuid, text, text),
  public.record_sms_delivery(text, text) from public, anon, authenticated;
grant execute on function public.mark_temp_code_notified(uuid, text, text),
  public.record_sms_delivery(text, text) to service_role;

-- The card also shows the SMS status (new last column).
drop function public.employee_account(uuid);
create function public.employee_account(p_employee_id uuid)
returns table (has_account boolean, password_set boolean, code_expires_at timestamptz,
  notified_at timestamptz, notify_error text, sms_status text)
language sql
stable
security definer
set search_path = ''
as $$
  select e.user_id is not null, e.user_id is not null and c.user_id is null,
    c.expires_at, c.notified_at, c.notify_error, c.sms_status
  from public.employees e
  left join private.temp_codes c on c.user_id = e.user_id and c.employee_id = e.id
  where e.id = p_employee_id and private.can_on_employee(e.id, 'employees.view')
$$;

revoke all on function public.employee_account(uuid) from public, anon;
grant execute on function public.employee_account(uuid) to authenticated;
