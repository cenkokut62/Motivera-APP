-- Card subscriptions in HQ (doc §15, decisions 2026-12-24): the payments a firm made through Polar, and ending a card
-- subscription at the end of the paid period or taking that back. Payments and reasons stay in Polar and are read live;
-- only the subscription ids are kept, because the firm's row holds the current one only.

create table private.polar_subscriptions (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  subscription_id text not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key (tenant_id, subscription_id)
);
alter table private.polar_subscriptions enable row level security;
revoke all on private.polar_subscriptions from anon, authenticated;

insert into private.polar_subscriptions (tenant_id, subscription_id)
select s.tenant_id, s.polar_subscription_id from public.tenant_subscriptions s where s.polar_subscription_id is not null;

create function private.keep_polar_subscription()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into private.polar_subscriptions (tenant_id, subscription_id) values (new.tenant_id, new.polar_subscription_id)
  on conflict do nothing;
  return new;
end
$$;
create trigger keep_polar_subscription after insert or update of polar_subscription_id on public.tenant_subscriptions
  for each row when (new.polar_subscription_id is not null) execute function private.keep_polar_subscription();

-- For the BFF only. ids: every card subscription the firm had, newest first. current: the one it pays with now.
create function public.card_subscriptions(p_tenant_id uuid)
returns table (ids text[], current_id text, status text, canceling boolean)
language sql stable security definer set search_path = ''
as $$
  select coalesce((select array_agg(x.subscription_id order by x.created_at desc) from private.polar_subscriptions x
      where x.tenant_id = p_tenant_id), '{}'),
    s.polar_subscription_id, s.status, s.cancel_at_period_end
  from (select 1) one
  left join public.tenant_subscriptions s on s.tenant_id = p_tenant_id and s.provider = 'polar'
$$;

-- Who ended a card subscription or took that back, and why. The BFF calls it as that person, after Polar did it.
create function private.hq_log_card_end(p_tenant_id uuid, p_end boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.tenants := private.billing_tenant(p_tenant_id, p_reason);
  v_end timestamptz;
begin
  select s.current_period_end into v_end from public.tenant_subscriptions s
  where s.tenant_id = t.id and s.provider = 'polar' and s.status in ('active', 'trialing') and s.cancel_at_period_end = p_end;
  if not found then
    raise exception 'the subscription does not stand like that' using errcode = '55000';
  end if;
  perform private.log_billing(t, p_reason, jsonb_build_object('type', case when p_end then 'end' else 'resume' end,
    'until', (v_end at time zone 'Europe/Istanbul')::date));
end
$$;
create function public.hq_log_card_end(p_tenant_id uuid, p_end boolean, p_reason text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_log_card_end(p_tenant_id, p_end, p_reason) $$;

revoke all on function private.keep_polar_subscription(), public.card_subscriptions(uuid),
  private.hq_log_card_end(uuid, boolean, text), public.hq_log_card_end(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.card_subscriptions(uuid) to service_role;
grant execute on function private.hq_log_card_end(uuid, boolean, text), public.hq_log_card_end(uuid, boolean, text) to authenticated;
