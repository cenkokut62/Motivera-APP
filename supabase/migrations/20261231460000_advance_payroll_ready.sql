-- Advances ready for payroll: every deduction carries its pay period and source, one private function does the
-- deducting (the screen now, payroll later), an installment can be postponed, and closing a travel advance with
-- several requests is one transaction.

alter table public.advance_installments
  -- The month first planned, when the row was postponed or split off a partly deducted one.
  add column original_month date check (extract(day from original_month) = 1),
  add column moved_reason text check (length(moved_reason) <= 200),
  add column deducted_period date check (extract(day from deducted_period) = 1),
  add column deducted_source text check (deducted_source in ('manual', 'payroll'));

alter table public.advance_installments disable trigger audit_advance_installments;
update public.advance_installments set deducted_period = month, deducted_source = 'manual' where deducted_on is not null;
alter table public.advance_installments enable trigger audit_advance_installments;

alter table public.advance_installments add constraint advance_installments_deduction check (
  (deducted_on is null) = (deducted_source is null) and (deducted_on is null) = (deducted_period is null));

-- A split inserts a row, so inserts are logged too.
drop trigger audit_advance_installments on public.advance_installments;
create trigger audit_advance_installments after insert or update on public.advance_installments
  for each row execute function private.write_audit_log_redacted();

-- Takes p_amount of one installment for the pay period. A smaller amount leaves the rest as a new installment in the
-- following month, so the total never changes. A second call for the same row does nothing. Callers check the
-- permission and lock the advance row.
create function private.deduct_installment(p_id uuid, p_amount numeric, p_period date, p_source text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  i public.advance_installments;
begin
  select * into i from public.advance_installments where id = p_id for update;
  if i.id is null or i.deducted_on is not null then
    return false;
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > i.amount or p_amount <> round(p_amount, 2) or p_period is null then
    raise exception 'Kesinti tutarı taksiti aşamaz' using errcode = '22023';
  end if;
  if p_amount < i.amount then
    insert into public.advance_installments (tenant_id, advance_id, employee_id, seq, month, amount, original_month)
    select i.tenant_id, i.advance_id, i.employee_id, max(x.seq) + 1,
      (date_trunc('month', p_period) + interval '1 month')::date, i.amount - p_amount, coalesce(i.original_month, i.month)
    from public.advance_installments x where x.advance_id = i.advance_id;
  end if;
  update public.advance_installments set amount = p_amount, deducted_on = current_date, deducted_by = (select auth.uid()),
    deducted_period = date_trunc('month', p_period)::date, deducted_source = p_source
  where id = p_id;
  return true;
end
$$;
revoke all on function private.deduct_installment(uuid, numeric, date, text) from public, anon, authenticated;

create or replace function private.deduct_advance_installments(p_ids uuid[], p_done boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_advances uuid[];
  v_n int;
begin
  if coalesce(cardinality(p_ids), 0) not between 1 and 1000 or p_done is null then
    raise exception 'Taksit seçin' using errcode = '22023';
  end if;
  select array_agg(distinct i.advance_id) into v_advances from public.advance_installments i where i.id = any (p_ids);
  perform 1 from public.advances where id = any (v_advances) order by id for update;
  if v_advances is null or exists (select 1 from public.advance_installments i
    where i.id = any (p_ids) and not private.can_on_employee(i.employee_id, 'advances.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.advances where id = any (v_advances) and closed_reason is not null) then
    raise exception 'Elle kapatılan avansın taksiti değiştirilemez' using errcode = '55000';
  end if;
  if p_done then
    select count(*) filter (where private.deduct_installment(i.id, i.amount, i.month, 'manual')) into v_n
    from public.advance_installments i where i.id = any (p_ids);
  else
    -- What payroll took is corrected by payroll, not from the screen.
    if exists (select 1 from public.advance_installments where id = any (p_ids) and deducted_source = 'payroll') then
      raise exception 'Bordroda kesilen taksit buradan geri alınamaz' using errcode = '55000';
    end if;
    update public.advance_installments set deducted_on = null, deducted_by = null, deducted_period = null,
      deducted_source = null
    where id = any (p_ids) and deducted_on is not null;
    get diagnostics v_n = row_count;
  end if;
  update public.advances a set status = case when exists (select 1 from public.advance_installments i
      where i.advance_id = a.id and i.deducted_on is null) then 'paid' else 'closed' end
  where a.id = any (v_advances) and a.status in ('paid', 'closed');
  return v_n;
end
$$;

create function private.postpone_advance_installment(p_id uuid, p_month date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.advances;
  i public.advance_installments;
begin
  select a.* into v from public.advances a
    join public.advance_installments x on x.advance_id = a.id where x.id = p_id for update of a;
  if v.id is null or not private.can_on_employee(v.employee_id, 'advances.manage')
    or private.is_my_employee(v.employee_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into i from public.advance_installments where id = p_id for update;
  if v.status <> 'paid' or v.closed_reason is not null or i.deducted_on is not null then
    raise exception 'Bu taksit ertelenemez' using errcode = '55000';
  end if;
  if p_month is null or extract(day from p_month) <> 1 or p_month <= i.month
    or p_month > i.month + interval '36 months' then
    raise exception 'Daha sonraki bir ay seçin' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then
    raise exception 'Erteleme nedeni yazın' using errcode = '22023';
  end if;
  update public.advance_installments set month = p_month, original_month = coalesce(original_month, month),
    moved_reason = btrim(p_reason)
  where id = p_id;
end
$$;
create function public.postpone_advance_installment(p_id uuid, p_month date, p_reason text)
returns void
language sql security invoker set search_path = ''
as $$ select private.postpone_advance_installment(p_id, p_month, p_reason) $$;
revoke all on function private.postpone_advance_installment(uuid, date, text),
  public.postpone_advance_installment(uuid, date, text) from public, anon, authenticated;
grant execute on function private.postpone_advance_installment(uuid, date, text),
  public.postpone_advance_installment(uuid, date, text) to authenticated;

-- Several expense requests and cash in one go: all of it or none. Requests left over once the advance is covered
-- stay usable.
create function public.settle_advance_many(p_advance_id uuid, p_run_ids uuid[], p_cash numeric, p_note text)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_run uuid;
begin
  if coalesce(cardinality(p_run_ids), 0) > 50 or (coalesce(cardinality(p_run_ids), 0) = 0 and p_cash is null) then
    raise exception 'Masraf talebi ya da geri verilen tutar seçin' using errcode = '22023';
  end if;
  foreach v_run in array coalesce(p_run_ids, '{}') loop
    exit when exists (select 1 from public.advances where id = p_advance_id and status = 'closed');
    perform private.settle_advance(p_advance_id, v_run, null, p_note);
  end loop;
  if p_cash is not null then
    perform private.settle_advance(p_advance_id, null, p_cash, p_note);
  end if;
end
$$;
revoke all on function public.settle_advance_many(uuid, uuid[], numeric, text) from public, anon, authenticated;
grant execute on function public.settle_advance_many(uuid, uuid[], numeric, text) to authenticated;
