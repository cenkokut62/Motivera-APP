-- HQ works on many firms at once and sees changes of colleagues at once (doc §18, firm roadmap 6).
-- * Who looks after a firm, tags, follow-up tasks and mail for the chosen firms; the same permissions as for one firm.
--   Status changes and anonymizing stay one firm at a time.
-- * Open HQ pages reload the firm list and the open firm when a firm changes.

-- Tags are added and taken away one by one on the current row, so a stale page never drops a colleague's tag.
create function private.hq_bulk_tenant_care(p_tenant_ids uuid[], p_set_owner boolean, p_owner_id uuid,
  p_add_tag text, p_remove_tag text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  c private.tenant_care;
begin
  perform private.check_bulk_firms(p_tenant_ids);
  -- One order for everybody, so two people never wait for each other.
  for v_id in select distinct x from unnest(p_tenant_ids) x order by x loop
    perform private.require_tenant_care(v_id);
    insert into private.tenant_care (tenant_id) values (v_id) on conflict do nothing;
    select * into c from private.tenant_care k where k.tenant_id = v_id for update;
    perform private.hq_set_tenant_care(v_id, case when p_set_owner then p_owner_id else c.owner_id end,
      array(select g.tag from unnest(c.tags) with ordinality g (tag, pos)
        where p_remove_tag is null or lower(g.tag) <> lower(btrim(p_remove_tag)) order by g.pos)
      || case when p_add_tag is not null then array[p_add_tag] else '{}' end);
  end loop;
end
$$;

create function private.hq_bulk_tenant_task(p_tenant_ids uuid[], p_title text, p_due_on date, p_assignee_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.check_bulk_firms(p_tenant_ids);
  perform private.hq_save_tenant_task(x.id, null, p_title, p_due_on, p_assignee_id)
  from (select distinct u as id from unnest(p_tenant_ids) u) x;
end
$$;

-- p_key: one per window, so a retry never writes to a firm twice. Returns how many get it and how many were left out:
-- no owner to write to, or nothing left to remind of.
create function private.hq_bulk_firm_mail(p_key uuid, p_tenant_ids uuid[], p_template_id uuid, p_subject text, p_body text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  l public.firm_email_templates;
  v_id uuid;
  v_sent integer := 0;
  v_skipped integer := 0;
begin
  if not private.hq_has_permission('hq.tenants.mail') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.mail and hq.tenants.view required' using errcode = '42501';
  end if;
  perform private.check_bulk_firms(p_tenant_ids);
  if p_key is null or private.firm_mail_ok(p_subject, p_body) is not true then
    raise exception 'invalid mail' using errcode = '22023';
  end if;
  select * into l from public.firm_email_templates x where x.id = p_template_id;
  for v_id in select distinct x from unnest(p_tenant_ids) x loop
    if (l.system_key is distinct from 'setup_reminder' or exists (select 1 from private.setup_state(v_id) s where not s.done))
      and private.queue_firm_mail('firm-mail:' || p_key || ':' || v_id, v_id, p_subject, p_body, jsonb_build_object(
        'title', l.title, 'template_key', l.system_key, 'source', 'staff', 'by', (select auth.uid()))) then
      v_sent := v_sent + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  return jsonb_build_object('sent', v_sent, 'skipped', v_skipped);
end
$$;

create function private.check_bulk_firms(p_tenant_ids uuid[])
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(cardinality(p_tenant_ids), 0) not between 1 and 500 or array_position(p_tenant_ids, null) is not null then
    raise exception 'choose 1 to 500 firms' using errcode = '22023';
  end if;
end
$$;

-- Who can look after a firm or take a task.
create function private.hq_care_staff()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
    from (select x.id, private.support_hq_name(x.id) as name from private.care_staff() x (id)) s);
end
$$;

create function public.hq_bulk_tenant_care(p_tenant_ids uuid[], p_set_owner boolean, p_owner_id uuid,
  p_add_tag text, p_remove_tag text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_bulk_tenant_care(p_tenant_ids, p_set_owner, p_owner_id, p_add_tag, p_remove_tag) $$;
create function public.hq_bulk_tenant_task(p_tenant_ids uuid[], p_title text, p_due_on date, p_assignee_id uuid)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_bulk_tenant_task(p_tenant_ids, p_title, p_due_on, p_assignee_id) $$;
create function public.hq_bulk_firm_mail(p_key uuid, p_tenant_ids uuid[], p_template_id uuid, p_subject text, p_body text)
returns jsonb language sql security invoker set search_path = ''
as $$ select private.hq_bulk_firm_mail(p_key, p_tenant_ids, p_template_id, p_subject, p_body) $$;
create function public.hq_care_staff()
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_care_staff() $$;

------------------------------------------------------------------------------
-- Realtime: one private topic for HQ. The message carries only the table name and goes once per transaction,
-- however many firms change in it.
------------------------------------------------------------------------------
create function private.tell_hq_firms()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if current_setting('motivera.hq_told', true) = 'yes' then
    return null;
  end if;
  perform set_config('motivera.hq_told', 'yes', true);
  perform realtime.send(jsonb_build_object('table', tg_table_name), 'changed', 'hq:tenants', true);
  return null;
end
$$;
create trigger tell_hq_firms after insert or update or delete on public.tenants
  for each row execute function private.tell_hq_firms();
create trigger tell_hq_firms after insert or update or delete on public.tenant_profiles
  for each row execute function private.tell_hq_firms();
create trigger tell_hq_firms after insert or update or delete on public.tenant_subscriptions
  for each row execute function private.tell_hq_firms();
create trigger tell_hq_firms after insert or update or delete on private.tenant_care
  for each row execute function private.tell_hq_firms();
create trigger tell_hq_firms after insert or update or delete on private.tenant_notes
  for each row execute function private.tell_hq_firms();
create trigger tell_hq_firms after insert or update or delete on private.tenant_tasks
  for each row execute function private.tell_hq_firms();

create function private.can_join_hq_tenants_topic(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$ select p_topic = 'hq:tenants' and private.hq_has_permission('hq.tenants.view') $$;

create policy "hq receives firm changes"
  on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_join_hq_tenants_topic((select realtime.topic())));

revoke all on function private.check_bulk_firms(uuid[]), private.tell_hq_firms() from public, anon, authenticated;
revoke all on function private.hq_bulk_tenant_care(uuid[], boolean, uuid, text, text),
  public.hq_bulk_tenant_care(uuid[], boolean, uuid, text, text),
  private.hq_bulk_tenant_task(uuid[], text, date, uuid), public.hq_bulk_tenant_task(uuid[], text, date, uuid),
  private.hq_bulk_firm_mail(uuid, uuid[], uuid, text, text), public.hq_bulk_firm_mail(uuid, uuid[], uuid, text, text),
  private.hq_care_staff(), public.hq_care_staff(), private.can_join_hq_tenants_topic(text) from public, anon;
grant execute on function private.hq_bulk_tenant_care(uuid[], boolean, uuid, text, text),
  public.hq_bulk_tenant_care(uuid[], boolean, uuid, text, text),
  private.hq_bulk_tenant_task(uuid[], text, date, uuid), public.hq_bulk_tenant_task(uuid[], text, date, uuid),
  private.hq_bulk_firm_mail(uuid, uuid[], uuid, text, text), public.hq_bulk_firm_mail(uuid, uuid[], uuid, text, text),
  private.hq_care_staff(), public.hq_care_staff(), private.can_join_hq_tenants_topic(text) to authenticated;
