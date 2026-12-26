-- An SMS and the approval page are written in the reader's language: claim_outbox adds it to data.
create or replace function public.claim_outbox(p_limit int default 25)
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
    join public.tenants t on t.id = o.tenant_id and (t.status in ('trial', 'active')
      or ((o.template like 'support\_%' or o.template like 'owner\_%'
        or o.template in ('tenant_assigned', 'automation_alert', 'firm_message')) and t.status in ('locked', 'anonymization_ready')))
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
  select l.id, l.channel, l.template,
    -- The reader's chosen language (absent = Turkish), for the SMS and the approval page.
    case when up.locale is null then l.data else coalesce(l.data, '{}') || jsonb_build_object('locale', up.locale) end,
    l.attempts,
    case when e.id is not null then coalesce(e.work_email, p.personal_email)
      when su.id is not null then su.email
      when (l.recipient ->> 'tenant_owner')::boolean then u.email
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' like '%@%' then l.recipient #>> '{}' end,
    case when e.id is not null then p.mobile_phone
      when (l.recipient ->> 'tenant_owner')::boolean then op.mobile_phone
      when jsonb_typeof(l.recipient) = 'string' and l.recipient #>> '{}' ~ '^\+[1-9][0-9]{7,14}$' then l.recipient #>> '{}' end,
    case when su.id is not null then split_part((select up.full_name from public.user_profiles up where up.user_id = su.id), ' ', 1)
      else coalesce(e.first_name, oe.first_name) end,
    t.slug, f.name, nullif(btrim(s.first_name || ' ' || s.last_name), '')
  from leased l
  join public.tenants t on t.id = l.tenant_id
  left join public.employees e on e.id = private.try_uuid(l.recipient ->> 'employee_id') and e.tenant_id = l.tenant_id
  left join public.employee_personal p on p.employee_id = e.id
  left join auth.users su on su.id = private.try_uuid(l.recipient ->> 'user_id')
  left join auth.users u on u.id = t.owner_user_id
  left join public.employees oe on oe.user_id = t.owner_user_id and oe.tenant_id = t.id
  left join public.employee_personal op on op.employee_id = oe.id
  left join public.flow_runs r on r.id = l.run_id
  left join public.flow_versions v on v.id = r.flow_version_id
  left join public.flows f on f.id = v.flow_id
  left join public.employees s on s.id = r.subject_employee_id
  left join public.user_profiles up on up.user_id = coalesce(e.user_id, su.id,
    case when (l.recipient ->> 'tenant_owner')::boolean then t.owner_user_id end);
end
$$;
