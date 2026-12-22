-- Announcement poll (doc §10): one question with 2-10 options on an announcement; one or several choices.
-- * The manager picks secret (default) or named before publishing; it is frozen with the announcement.
-- * Secret: the choice is never stored with the person. announcement_poll_votes only says "voted" (against a second
--   vote), nobody can read those rows, and results stay hidden until 3 people voted.
-- * Named: managers see who chose what (announcement_poll_report).
-- * A recipient votes once and sees the totals after voting. A vote cannot be changed. Archiving closes the poll.
-- * Options are addressed by their number (1..n); a published announcement is frozen, so the numbers are stable.
-- * save_announcement gets p_poll: null leaves the poll as it is (open panel tabs), {} removes it.

create table public.announcement_polls (
  announcement_id uuid primary key,
  tenant_id uuid not null,
  question text not null check (length(btrim(question)) between 1 and 200),
  options text[] not null check (cardinality(options) between 2 and 10),
  multiple boolean not null default false,
  anonymous boolean not null default true,
  counts int[] not null,
  voters int not null default 0,
  check (cardinality(counts) = cardinality(options)),
  foreign key (announcement_id, tenant_id) references public.announcements (id, tenant_id) on delete cascade
);
create index announcement_polls_tenant on public.announcement_polls (tenant_id);

create table public.announcement_poll_votes (
  announcement_id uuid not null references public.announcement_polls (announcement_id) on delete cascade,
  tenant_id uuid not null,
  employee_id uuid not null,
  choices int[], -- null in a secret poll
  primary key (announcement_id, employee_id),
  foreign key (employee_id, tenant_id) references public.employees (id, tenant_id) on delete cascade
);
create index announcement_poll_votes_employee on public.announcement_poll_votes (employee_id, tenant_id);
create index announcement_poll_votes_tenant on public.announcement_poll_votes (tenant_id);

alter table public.announcement_polls enable row level security;
alter table public.announcement_poll_votes enable row level security;
revoke all on public.announcement_polls, public.announcement_poll_votes from anon, authenticated;
-- counts and voters are left out: the RPCs apply the 3-vote rule.
grant select (announcement_id, tenant_id, question, options, multiple, anonymous) on public.announcement_polls to authenticated;
grant select on public.announcement_poll_votes to authenticated;
create policy announcement_polls_manager_read on public.announcement_polls for select to authenticated
  using (private.has_permission(tenant_id, 'announcements.manage'));
create policy announcement_poll_votes_named_read on public.announcement_poll_votes for select to authenticated
  using (choices is not null and private.has_permission(tenant_id, 'announcements.manage'));

create function private.save_announcement_poll(p_id uuid, p_poll jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  v_options text[];
begin
  if p_poll is null then
    return p_id;
  end if;
  select * into v from public.announcements where id = p_id for update;
  if v.id is null or not private.has_permission(v.tenant_id, 'announcements.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v.status <> 'draft' then
    raise exception 'Yayınlanmış duyuru değiştirilemez' using errcode = '22023';
  end if;
  delete from public.announcement_polls where announcement_id = v.id;
  if p_poll = '{}'::jsonb then
    return p_id;
  end if;
  if jsonb_typeof(p_poll -> 'options') is distinct from 'array' then
    raise exception 'Anket seçenekleri geçersiz' using errcode = '22023';
  end if;
  v_options := array(select btrim(o) from jsonb_array_elements_text(p_poll -> 'options') with ordinality x(o, n) order by n);
  if coalesce(length(btrim(p_poll ->> 'question')), 0) not between 1 and 200 then
    raise exception 'Anket sorusunu yazın (en çok 200 karakter)' using errcode = '22023';
  end if;
  if cardinality(v_options) not between 2 and 10
    or exists (select 1 from unnest(v_options) o where o is null or length(o) not between 1 and 100)
    or (select count(distinct o) from unnest(v_options) o) <> cardinality(v_options) then
    raise exception 'Ankete 2 ile 10 arasında, birbirinden farklı seçenek yazın' using errcode = '22023';
  end if;
  insert into public.announcement_polls (announcement_id, tenant_id, question, options, multiple, anonymous, counts)
  values (v.id, v.tenant_id, btrim(p_poll ->> 'question'), v_options, coalesce((p_poll ->> 'multiple')::boolean, false),
    coalesce((p_poll ->> 'anonymous')::boolean, true), array_fill(0, array[cardinality(v_options)]));
  return p_id;
end
$$;

-- The poll as the caller may see it; null when the announcement has none. counts: null while hidden.
create function private.announcement_poll(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.announcements;
  p public.announcement_polls;
  v_emp uuid;
  v_manager boolean;
  v_vote public.announcement_poll_votes;
begin
  select * into v from public.announcements where id = p_id;
  v_manager := v.id is not null and private.has_permission(v.tenant_id, 'announcements.manage');
  select r.employee_id into v_emp
  from public.announcement_recipients r
  join public.employees e on e.id = r.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where r.announcement_id = v.id and v.status = 'published';
  if v_emp is null and not v_manager then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.announcement_polls where announcement_id = v.id;
  if p.announcement_id is null then
    return null;
  end if;
  select * into v_vote from public.announcement_poll_votes where announcement_id = v.id and employee_id = v_emp;
  return jsonb_build_object('question', p.question, 'options', to_jsonb(p.options), 'multiple', p.multiple,
    'anonymous', p.anonymous, 'can_vote', v_emp is not null and v_vote.employee_id is null,
    'voted', v_vote.employee_id is not null, 'my_choices', to_jsonb(v_vote.choices),
    'voters', case when v_manager or v_vote.employee_id is not null then p.voters end,
    'counts', case when (v_manager or v_vote.employee_id is not null) and (not p.anonymous or p.voters >= 3)
      then to_jsonb(p.counts) end);
end
$$;

create function private.vote_announcement(p_id uuid, p_choices int[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.announcement_polls;
  v_emp uuid;
  v_choices int[] := array(select distinct c from unnest(p_choices) c where c is not null order by c);
begin
  select r.employee_id into v_emp
  from public.announcement_recipients r
  join public.announcements a on a.id = r.announcement_id and a.status = 'published'
  join public.employees e on e.id = r.employee_id and e.user_id = (select auth.uid()) and e.status <> 'left'
  where r.announcement_id = p_id;
  if v_emp is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into p from public.announcement_polls where announcement_id = p_id for update;
  if p.announcement_id is null then
    raise exception 'Bu duyuruda anket yok' using errcode = '22023';
  end if;
  if cardinality(v_choices) = 0 or (not p.multiple and cardinality(v_choices) > 1)
    or v_choices[1] < 1 or v_choices[cardinality(v_choices)] > cardinality(p.options) then
    raise exception 'Seçiminiz geçersiz' using errcode = '22023';
  end if;
  insert into public.announcement_poll_votes (announcement_id, tenant_id, employee_id, choices)
  values (p_id, p.tenant_id, v_emp, case when not p.anonymous then v_choices end)
  on conflict do nothing;
  if not found then
    raise exception 'Oyunuz zaten kayıtlı' using errcode = '22023';
  end if;
  update public.announcement_polls set voters = voters + 1,
    counts = array(select c + (n = any (v_choices))::int from unnest(counts) with ordinality x(c, n) order by n)
  where announcement_id = p_id;
end
$$;

-- Who chose what; named polls only.
create function private.announcement_poll_report(p_id uuid)
returns table (employee_id uuid, full_name text, choices int[])
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.announcement_polls p
      where p.announcement_id = p_id and not p.anonymous and private.has_permission(p.tenant_id, 'announcements.manage')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
  select e.id, e.first_name || ' ' || e.last_name, k.choices
  from public.announcement_poll_votes k join public.employees e on e.id = k.employee_id
  where k.announcement_id = p_id
  order by e.first_name, e.last_name
  limit 2000;
end
$$;

-- public wrappers (security invoker) ------------------------------------------------------------------------
drop function public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean);
create function public.save_announcement(p_tenant_id uuid, p_id uuid, p_title text, p_body text, p_audience text,
  p_departments uuid[], p_employees uuid[], p_require_ack boolean, p_kind text default 'general',
  p_locations uuid[] default null, p_auto_remind boolean default null, p_poll jsonb default null)
returns uuid language sql security invoker set search_path = ''
as $$ select private.save_announcement_poll(private.save_announcement(p_tenant_id, p_id, p_title, p_body, p_audience,
  p_departments, p_employees, p_require_ack, p_kind, p_locations, p_auto_remind), p_poll) $$;
create function public.announcement_poll(p_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.announcement_poll(p_id) $$;
create function public.vote_announcement(p_id uuid, p_choices int[])
returns void language sql security invoker set search_path = ''
as $$ select private.vote_announcement(p_id, p_choices) $$;
create function public.announcement_poll_report(p_id uuid)
returns table (employee_id uuid, full_name text, choices int[])
language sql stable security invoker set search_path = ''
as $$ select * from private.announcement_poll_report(p_id) $$;

revoke all on function
  private.save_announcement_poll(uuid, jsonb), private.announcement_poll(uuid), private.vote_announcement(uuid, int[]),
  private.announcement_poll_report(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean, jsonb),
  public.announcement_poll(uuid), public.vote_announcement(uuid, int[]), public.announcement_poll_report(uuid)
  from public, anon, authenticated;
grant execute on function
  private.save_announcement_poll(uuid, jsonb), private.announcement_poll(uuid), private.vote_announcement(uuid, int[]),
  private.announcement_poll_report(uuid),
  public.save_announcement(uuid, uuid, text, text, text, uuid[], uuid[], boolean, text, uuid[], boolean, jsonb),
  public.announcement_poll(uuid), public.vote_announcement(uuid, int[]), public.announcement_poll_report(uuid)
  to authenticated;
