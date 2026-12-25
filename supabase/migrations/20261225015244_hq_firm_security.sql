-- HQ firm page, "Güvenlik ve veri": who can open the firm's panel and when they last signed in, firms that look like a
-- second trial of the same company, and the dates of the firm's data (copies taken, lock, anonymization).

create function private.hq_tenant_security(p_tenant_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  t public.tenants;
  v_locked timestamptz;
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  select * into t from public.tenants where id = p_tenant_id;
  if not found then
    return null;
  end if;
  if t.status in ('locked', 'anonymization_ready') then
    v_locked := private.locked_since(t.id);
  end if;
  return jsonb_build_object(
    -- Names and roles only: HQ needs no contact details of the firm's staff here.
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'owner', x.owner, 'roles', x.roles,
        'activated', x.activated, 'last_seen', x.last_seen) order by x.owner desc, x.last_seen desc nulls last, x.name), '[]')
      from (
        select m.id, up.full_name as name, m.id = t.owner_user_id as owner, coalesce(up.activated, true) as activated,
          private.user_last_seen(m.id) as last_seen,
          (select coalesce(jsonb_agg(distinct r.name), '[]') from public.role_assignments ra
            join public.roles r on r.id = ra.role_id where ra.tenant_id = t.id and ra.user_id = m.id) as roles
        from (select user_id as id from public.tenant_members where tenant_id = t.id
          union select t.owner_user_id where t.owner_user_id is not null) m
        left join public.user_profiles up on up.user_id = m.id) x),
    -- The signup form already refuses a phone number or company e-mail domain that was used before.
    'similar', (
      select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'status', x.status,
        'created_at', x.created_at, 'reasons', x.reasons) order by x.created_at desc), '[]')
      from (
        select o.id, o.name, o.status, o.created_at, array_remove(array[
          case when o.owner_user_id = t.owner_user_id then 'owner' end,
          case when op.tax_no = tp.tax_no then 'tax_no' end,
          case when private.site_host(op.website) = private.site_host(tp.website) then 'website' end,
          case when private.firm_key(o.name) = private.firm_key(t.name) then 'name' end], null) as reasons
        from public.tenants o
        left join public.tenant_profiles op on op.tenant_id = o.id
        left join public.tenant_profiles tp on tp.tenant_id = t.id
        where o.id <> t.id and o.status <> 'anonymized' and t.status <> 'anonymized') x
      where cardinality(x.reasons) > 0),
    'exports', (
      select coalesce(jsonb_agg(jsonb_build_object('at', x.created_at, 'sensitive', x.sensitive) order by x.created_at desc), '[]')
      from (select a.created_at, coalesce((a.new_data ->> 'sensitive')::boolean, false) as sensitive
        from public.audit_log a
        where a.tenant_id = t.id and a.action = 'export' and a.table_name = 'tenants'
        order by a.created_at desc limit 5) x),
    'locked_at', v_locked,
    'ready_at', v_locked + interval '30 days',
    'anonymized_at', (select max(e.created_at) from public.tenant_lifecycle_events e
      where e.tenant_id = t.id and e.to_status = 'anonymized'));
end
$$;

-- "https://www.Kaya.com.tr/iletisim" → "kaya.com.tr"
create function private.site_host(p_url text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(lower(substring(p_url from '^https?://([^/:?#]+)')), '^www\.', ''), '')
$$;

-- "KAYA Tekstil San. ve Tic. A.Ş." and "Kaya Tekstil" are the same firm: Turkish letters and company words fall away.
create function private.firm_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(regexp_replace(regexp_replace(
    translate(lower(translate(p_name, 'İIÇĞÖŞÜ', 'iicgosu')), 'ıçğöşü', 'icgosu'),
    '\m(a\.? ?s|ltd|limited|sti|sirketi|anonim|san|sanayi|tic|ticaret|ve|dis|ic)\M\.?', ' ', 'g'), '[^a-z0-9]+', '', 'g'), '')
$$;

create function public.hq_tenant_security(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_tenant_security(p_tenant_id) $$;

revoke all on function private.site_host(text), private.firm_key(text) from public, anon, authenticated;
revoke all on function private.hq_tenant_security(uuid), public.hq_tenant_security(uuid) from public, anon, authenticated;
grant execute on function private.hq_tenant_security(uuid), public.hq_tenant_security(uuid) to authenticated;

-- Unchanged but for the code of "the period changed": PostgREST may repeat a call that answers 40001 by itself.
create or replace function private.hq_record_transfer(p_tenant_id uuid, p_plan_id uuid, p_seats int, p_interval text, p_from date,
  p_until date, p_amount bigint, p_paid_on date, p_note text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, 'Havale ödemesi');
  s public.tenant_subscriptions;
  v_plan public.plans;
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
begin
  select * into s from public.tenant_subscriptions x where x.tenant_id = t.id for update;
  if s.provider = 'polar' and s.status in ('active', 'trialing', 'past_due') then
    raise exception 'a card subscription is running' using errcode = '55000';
  end if;
  if p_from is distinct from private.transfer_from(t.id) then
    raise exception 'the period changed meanwhile' using errcode = '55000';
  end if;
  select * into v_plan from public.plans p where p.id = p_plan_id and (p.is_active or p.id = s.plan_id);
  if v_plan.id is null or p_seats is null or p_seats not between greatest(v_plan.min_seats, private.staff_count(t.id), 1) and 100000
    or p_interval is null or p_interval not in ('month', 'year')
    or p_until is null or p_until < v_today or p_until < p_from or p_until > v_today + 1830
    or p_amount is null or p_amount not between 1 and 100000000000
    or p_paid_on is null or p_paid_on not between v_today - 366 and v_today then
    raise exception 'invalid transfer' using errcode = '22023';
  end if;

  insert into private.transfer_payments (tenant_id, amount, paid_on, plan_name, seats, from_on, until_on, note, recorded_by, before)
  values (t.id, p_amount, p_paid_on, v_plan.name, p_seats, p_from, p_until, nullif(btrim(p_note), ''), (select auth.uid()),
    jsonb_build_object('status', t.status, 'subscription', case when s.tenant_id is not null then to_jsonb(s) end));

  insert into public.tenant_subscriptions as x (tenant_id, provider, plan_id, billing_interval, seats, status, current_period_end)
  values (t.id, 'transfer', v_plan.id, p_interval, p_seats, 'active', private.day_end(p_until))
  on conflict (tenant_id) do update set provider = 'transfer', polar_subscription_id = null, polar_modified_at = null,
    plan_id = excluded.plan_id, billing_interval = excluded.billing_interval, seats = excluded.seats, status = 'active',
    current_period_end = excluded.current_period_end, cancel_at_period_end = false, locks_at = null, next_seats = null, updated_at = now();

  perform private.log_billing(t, 'Havale ödemesi girildi', jsonb_build_object('type', 'transfer', 'amount', p_amount,
    'plan', v_plan.name, 'seats', p_seats, 'until', p_until));
  if t.status <> 'active' then
    update public.tenants set status = 'active' where id = t.id;
    insert into public.tenant_lifecycle_events (tenant_id, actor_user_id, from_status, to_status, reason)
    values (t.id, (select auth.uid()), t.status, 'active', 'Havale ödemesi alındı');
  end if;
end
$$;

-- The firm list computes the setup steps itself since 2026-12-24.
drop function public.hq_setup_progress();
drop function private.hq_setup_progress();
