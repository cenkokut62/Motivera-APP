-- Outbox sender, database side (Faz 2, PR F2.7; doc §2.4, §8.4).
-- Decisions 2026-12-21: this PR sends e-mail and SMS; push and webhook rows wait until the mobile app and
-- a webhook settings screen exist. The BFF cron endpoint calls claim_outbox every minute (Hostinger cron).
-- * claim_outbox takes due rows with FOR UPDATE SKIP LOCKED and leases them for 10 minutes by pushing
--   next_attempt_at, so a crashed sender simply gets them again; the idempotency key stays the same.
-- * finish_outbox marks sent, or retries with growing delays (1, 4, 9, 16 minutes), the fifth failure
--   (or a final one: unknown template, no address) marks the row failed. The flow itself never rolls back.
-- * Recipient: {"employee_id"}, {"tenant_owner": true} or a plain address / E.164 number string.
-- * last_error holds a short code only, never an address, a number or a text (CLAUDE.md rule 10).
-- * SMS quota (packages.sms_per_month) is not enforced yet: a tenant has no package link until Polar
--   billing feeds it.

alter table private.outbox add column last_error text check (length(last_error) <= 100);

create function public.claim_outbox(p_limit int default 25)
returns table (id uuid, channel text, template text, data jsonb, attempts int, to_email text, to_phone text,
  to_name text, tenant_slug text, flow_name text, subject_name text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from private.outbox o
    join public.tenants t on t.id = o.tenant_id and t.status in ('trial', 'active')
    where o.status = 'pending' and o.channel in ('email', 'sms') and o.next_attempt_at <= now()
    order by o.next_attempt_at
    limit least(greatest(p_limit, 1), 100)
    for update of o skip locked
  ),
  leased as (
    update private.outbox o set next_attempt_at = now() + interval '10 minutes', attempts = o.attempts + 1
    from due where o.id = due.id
    returning o.*
  )
  select l.id, l.channel, l.template, l.data, l.attempts,
    case when e.id is not null then coalesce(e.work_email, p.personal_email)
      when (l.recipient ->> 'tenant_owner')::boolean then u.email
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' like '%@%' then l.recipient #>> '{}' end,
    case when e.id is not null then p.mobile_phone
      when (l.recipient ->> 'tenant_owner')::boolean then op.mobile_phone
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' ~ '^\+[1-9][0-9]{7,14}$' then l.recipient #>> '{}' end,
    coalesce(e.first_name, oe.first_name),
    t.slug, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), '')
  from leased l
  join public.tenants t on t.id = l.tenant_id
  left join public.employees e on e.id = private.try_uuid(l.recipient ->> 'employee_id') and e.tenant_id = l.tenant_id
  left join public.employee_personal p on p.employee_id = e.id
  left join auth.users u on u.id = t.owner_user_id
  left join public.employees oe on oe.user_id = t.owner_user_id and oe.tenant_id = t.id
  left join public.employee_personal op on op.employee_id = oe.id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id;
end
$$;

-- p_error null = sent. p_final = do not retry (the row can never succeed).
create function public.finish_outbox(p_id uuid, p_error text default null, p_final boolean default false)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.outbox set
    status = case when p_error is null then 'sent' when p_final or attempts >= 5 then 'failed' else 'pending' end,
    sent_at = case when p_error is null then now() end,
    last_error = left(p_error, 100),
    next_attempt_at = case when p_error is null then next_attempt_at else now() + make_interval(mins => attempts * attempts) end
  where id = p_id and status = 'pending'
$$;

revoke all on function public.claim_outbox(int), public.finish_outbox(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_outbox(int), public.finish_outbox(uuid, text, boolean) to service_role;
