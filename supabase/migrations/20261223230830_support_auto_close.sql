-- Support: a solved ticket closes by itself after some days without a new message, and HQ gets a report.
-- * HQ chooses the days (or switches it off); hq.support.manage changes, hq.support.view reads.
-- * A message of the firm reopens a solved ticket as before, so the days start again when it is solved again.

create table public.support_settings (
  -- One row for the whole team.
  id boolean primary key default true check (id),
  -- null: a solved ticket stays open to new messages until somebody closes it.
  auto_close_days integer default 7 check (auto_close_days in (3, 7, 14, 30))
);
insert into public.support_settings default values;
alter table public.support_settings enable row level security;
revoke all on public.support_settings from anon, authenticated;
grant select, update (auto_close_days) on public.support_settings to authenticated;
create policy "support team reads settings" on public.support_settings
  for select to authenticated using (
    (select private.hq_has_permission('hq.support.view')) or (select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage changes settings" on public.support_settings
  for update to authenticated using ((select private.hq_has_permission('hq.support.manage')))
  with check ((select private.hq_has_permission('hq.support.manage')));
create trigger audit_support_settings after update on public.support_settings
  for each row execute function private.write_audit_log();

-- When it was solved, or closed without being solved first; null while it goes on.
alter table private.support_tickets add column resolved_at timestamptz;
update private.support_tickets t set resolved_at = coalesce(
    (select max(m.created_at) from private.support_messages m
      where m.ticket_id = t.id and m.event = 'status' and m.body = 'resolved'),
    (select max(m.created_at) from private.support_messages m
      where m.ticket_id = t.id and m.event = 'status' and m.body = 'closed'),
    t.last_message_at)
  where t.status in ('resolved', 'closed');
create index support_tickets_resolved on private.support_tickets (resolved_at) where status = 'resolved';
create index support_tickets_created on private.support_tickets (created_at);

create function private.support_resolved_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.resolved_at := case new.status
    when 'resolved' then clock_timestamp()
    when 'closed' then coalesce(old.resolved_at, clock_timestamp()) end;
  return new;
end
$$;
create trigger support_resolved_at before update of status on private.support_tickets
  for each row when (new.status is distinct from old.status) execute function private.support_resolved_at();

create function private.support_auto_close()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t private.support_tickets;
begin
  for t in
    select x.* from private.support_tickets x, public.support_settings s
    where x.status = 'resolved' and x.resolved_at < now() - make_interval(days => s.auto_close_days)
    order by x.resolved_at limit 500 for update of x skip locked
  loop
    update private.support_tickets set status = 'closed' where id = t.id;
    perform private.support_note(t, true, false, 'status', 'auto_closed');
    perform private.support_emit(t, 'change', true, true);
  end loop;
end
$$;
select cron.schedule('support-auto-close', '10 * * * *', 'select private.support_auto_close()');

/** The days, for the sentence a firm reads under a solved ticket; null when it is off. */
create function private.support_auto_close_days()
returns integer
language sql stable security definer
set search_path = ''
as $$ select s.auto_close_days from public.support_settings s $$;

/**
 * Tickets opened in the last p_days: how fast the first answer came and the ticket was solved (medians, in seconds,
 * by the clock and not by working hours), and what the firms thought. No names of people.
 */
create function private.hq_support_report(p_days integer)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not private.support_hq(false) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 366 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  return (
    with x as materialized (
      select t.tenant_id, t.category, t.status, t.rating,
        extract(epoch from a.at - t.created_at) as answer, extract(epoch from t.resolved_at - t.created_at) as solve
      from private.support_tickets t
      cross join lateral (select min(m.created_at) as at from private.support_messages m
        where m.ticket_id = t.id and m.hq and not m.internal and m.event is null) a
      where t.created_at >= now() - make_interval(days => p_days)
    )
    select jsonb_build_object(
      'opened', count(*),
      'solved', count(*) filter (where status in ('resolved', 'closed')),
      'unanswered', count(*) filter (where answer is null and status in ('open', 'waiting')),
      'answer', round(percentile_cont(0.5) within group (order by answer)),
      'solve', round(percentile_cont(0.5) within group (order by solve)),
      'rating', round(avg(rating), 1),
      'ratings', jsonb_build_array(count(*) filter (where rating = 1), count(*) filter (where rating = 2),
        count(*) filter (where rating = 3), count(*) filter (where rating = 4), count(*) filter (where rating = 5)),
      'categories', (select coalesce(jsonb_agg(to_jsonb(c) order by c.opened desc, c.category), '[]') from (
        select category, count(*) as opened, round(percentile_cont(0.5) within group (order by answer)) as answer,
          round(avg(rating), 1) as rating from x group by category) c),
      'firms', (select coalesce(jsonb_agg(to_jsonb(f) order by f.opened desc, f.name), '[]') from (
        select n.name, count(*) as opened, round(percentile_cont(0.5) within group (order by answer)) as answer,
          round(avg(rating), 1) as rating
        from x join public.tenants n on n.id = x.tenant_id group by n.id, n.name
        order by count(*) desc, n.name limit 10) f))
    from x);
end
$$;

create function public.support_auto_close_days() returns integer
language sql stable set search_path = '' as $$ select private.support_auto_close_days() $$;
create function public.hq_support_report(p_days integer) returns jsonb
language sql stable set search_path = '' as $$ select private.hq_support_report(p_days) $$;

revoke all on function private.support_resolved_at(), private.support_auto_close(),
  private.support_auto_close_days(), public.support_auto_close_days(),
  private.hq_support_report(integer), public.hq_support_report(integer) from public, anon, authenticated;
grant execute on function private.support_auto_close_days(), public.support_auto_close_days(),
  private.hq_support_report(integer), public.hq_support_report(integer) to authenticated;
