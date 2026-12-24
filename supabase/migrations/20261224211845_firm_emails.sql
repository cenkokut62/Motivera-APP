-- E-mail from HQ to the owner of a firm (doc §18, decisions 2026-12-25).
-- * The texts are kept in public.firm_email_templates; {{ad}} and {{firma}} are filled in here, never in the browser.
-- * private.outbox is the history too: the text that went out stays in its data until the firm is anonymized.
--   The address is not stored, claim_outbox reads it when the mail leaves.
-- * Setup reminder: days 3 and 7 of the trial while the setup is open, at most these two. HQ may send it by hand as well.
-- * An automation rule may send a template: the same rule to the same firm once in 30 days.

-- sync:hq-permissions:start
insert into public.hq_permissions (key, module) values
  ('hq.tenants.mail', 'tenants');
-- sync:hq-permissions:end

-- "Yönetici" holds every HQ key.
insert into public.hq_role_permissions (role_id, permission_key)
select r.id, 'hq.tenants.mail' from public.hq_roles r where r.name = 'Yönetici';

-- Only {{ad}} and {{firma}} may stand in a text.
create function private.firm_mail_ok(p_subject text, p_body text)
returns boolean
language sql immutable set search_path = ''
as $$
  select length(btrim(p_subject)) between 1 and 150 and p_subject !~ '[\r\n]' and length(btrim(p_body)) between 1 and 4000
    and replace(replace(p_subject || p_body, '{{ad}}', ''), '{{firma}}', '') !~ '\{\{'
$$;

create table public.firm_email_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 60),
  subject text not null,
  body text not null,
  -- The system sends this one by itself; it can be changed but not deleted.
  system_key text unique check (system_key in ('setup_reminder')),
  created_at timestamptz not null default now(),
  check (private.firm_mail_ok(subject, body))
);
insert into public.firm_email_templates (title, subject, body, system_key) values
  ('Kurulum hatırlatması', '{{firma}} kurulumunu birlikte tamamlayalım', E'Merhaba {{ad}},\n\n{{firma}} için Motivera kurulumunda birkaç adım kaldı. Panelinizi açtığınızda kalan adımları sırasıyla görürsünüz, çoğu birkaç dakika sürer.\n\nTakıldığınız bir yer varsa panelinizdeki Destek sayfasından yazın, birlikte tamamlayalım.\n\nMotivera ekibi', 'setup_reminder'),
  ('Hoş geldiniz', 'Motivera''ya hoş geldiniz', E'Merhaba {{ad}},\n\n{{firma}} için Motivera hesabınız hazır. Başlarken en çok işe yarayan üç adım: firma bilgilerinizi girmek, organizasyonunuzu kurmak ve personelinizi Excel ile aktarmak.\n\nSorularınızı panelinizdeki Destek sayfasından yazabilirsiniz.\n\nMotivera ekibi', null),
  ('Yardıma ihtiyacınız var mı?', '{{firma}} hesabınız için yardımcı olabilir miyiz?', E'Merhaba {{ad}},\n\nBir süredir panelinize giriş yapılmadığını gördük. Takıldığınız ya da eksik bulduğunuz bir şey varsa bilmek isteriz.\n\nPanelinizdeki Destek sayfasından birkaç satır yazmanız yeterli, size dönüş yapacağız.\n\nMotivera ekibi', null);

alter table public.firm_email_templates enable row level security;
revoke all on public.firm_email_templates from anon, authenticated;
grant select, insert (id, title, subject, body), update (title, subject, body), delete on public.firm_email_templates to authenticated;
create policy "HQ reads firm templates" on public.firm_email_templates
  for select to authenticated using (
    (select private.hq_has_permission('hq.email_templates.edit')) or (select private.hq_has_permission('hq.tenants.view')));
create policy "hq.email_templates.edit adds firm templates" on public.firm_email_templates
  for insert to authenticated with check ((select private.hq_has_permission('hq.email_templates.edit')));
create policy "hq.email_templates.edit changes firm templates" on public.firm_email_templates
  for update to authenticated using ((select private.hq_has_permission('hq.email_templates.edit')))
  with check ((select private.hq_has_permission('hq.email_templates.edit')));
create policy "hq.email_templates.edit deletes firm templates" on public.firm_email_templates
  for delete to authenticated using (system_key is null and (select private.hq_has_permission('hq.email_templates.edit')));
create trigger audit_firm_email_templates after insert or update or delete on public.firm_email_templates
  for each row execute function private.write_audit_log();

create function private.keep_used_firm_template()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from private.automation_rules r where r.actions ->> 'firm_email' = old.id::text) then
    raise exception 'template is used by an automation' using errcode = '23503';
  end if;
  return old;
end
$$;
create trigger keep_used_firm_template before delete on public.firm_email_templates
  for each row execute function private.keep_used_firm_template();

-- Puts one mail to the owner in the queue. False: nobody to write to. The same key never sends twice.
create function private.queue_firm_mail(p_key text, p_tenant_id uuid, p_subject text, p_body text, p_data jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_firm text;
  v_name text;
begin
  select t.name, coalesce(nullif(btrim(e.first_name), ''), 'değerli yetkilimiz') into v_firm, v_name
  from public.tenants t
  join auth.users u on u.id = t.owner_user_id and u.email is not null
  left join public.employees e on e.tenant_id = t.id and e.user_id = t.owner_user_id
  where t.id = p_tenant_id and t.status <> 'anonymized';
  if not found or p_subject is null or p_body is null then
    return false;
  end if;
  insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
  values (p_tenant_id, p_key, 'email', 'firm_message', '{"tenant_owner": true}', jsonb_strip_nulls(p_data) || jsonb_build_object(
    'subject', regexp_replace(replace(replace(btrim(p_subject), '{{ad}}', v_name), '{{firma}}', v_firm), '\s+', ' ', 'g'),
    'body', replace(replace(btrim(p_body), '{{ad}}', v_name), '{{firma}}', v_firm)))
  on conflict (idempotency_key) do nothing;
  return true;
end
$$;

create function private.firm_mail_sender(p_data jsonb)
returns text
language sql stable security definer set search_path = ''
as $$
  select case p_data ->> 'source' when 'automation' then 'Otomasyon' when 'setup' then 'Otomatik hatırlatma'
    else private.support_hq_name(private.try_uuid(p_data ->> 'by')) end
$$;

create function private.hq_firm_mails(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- As queue_firm_mail fills them in, for the preview.
    'name', (select coalesce(nullif(btrim(e.first_name), ''), 'değerli yetkilimiz') from public.tenants t
      left join public.employees e on e.tenant_id = t.id and e.user_id = t.owner_user_id where t.id = p_tenant_id),
    'mails', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'title', m.data ->> 'title',
        'subject', m.data ->> 'subject', 'body', m.data ->> 'body', 'source', m.data ->> 'source',
        'by', private.firm_mail_sender(m.data), 'rule', m.data ->> 'rule_name',
        'at', m.created_at, 'status', m.status) order by m.created_at desc), '[]')
      from (select * from private.outbox o where o.tenant_id = p_tenant_id and o.template = 'firm_message'
        order by o.created_at desc limit 100) m));
end
$$;

-- p_key: made by the browser when the window opens, so a second click or a retry does not send twice.
create function private.hq_send_firm_mail(p_key uuid, p_tenant_id uuid, p_template_id uuid, p_subject text, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  l public.firm_email_templates;
begin
  if not private.hq_has_permission('hq.tenants.mail') or not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.mail and hq.tenants.view required' using errcode = '42501';
  end if;
  if p_key is null or private.firm_mail_ok(p_subject, p_body) is not true then
    raise exception 'invalid mail' using errcode = '22023';
  end if;
  select * into l from public.firm_email_templates x where x.id = p_template_id;
  if l.system_key = 'setup_reminder' and not exists (select 1 from private.setup_state(p_tenant_id) s where not s.done) then
    raise exception 'setup is complete' using errcode = '55000';
  end if;
  if not private.queue_firm_mail('firm-mail:' || p_key, p_tenant_id, p_subject, p_body, jsonb_build_object(
      'title', l.title, 'template_key', l.system_key, 'source', 'staff', 'by', (select auth.uid()))) then
    raise exception 'no owner to write to' using errcode = 'P0002';
  end if;
end
$$;

-- Daily. A missed run is made up the next day; a firm that was reminded by hand in the last two days is left alone.
create function private.remind_setup()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  l public.firm_email_templates;
  f record;
begin
  select * into l from public.firm_email_templates x where x.system_key = 'setup_reminder';
  for f in
    select t.id, case when d.age < 7 then 3 else 7 end as step
    from public.tenants t
    cross join lateral (select (now() at time zone 'Europe/Istanbul')::date
      - (t.created_at at time zone 'Europe/Istanbul')::date as age) d
    where t.status = 'trial' and t.trial_ends_at > now() and t.setup_hidden_at is null and d.age in (3, 4, 7, 8)
      and exists (select 1 from private.setup_state(t.id) s where not s.done)
      and not exists (select 1 from private.outbox o where o.tenant_id = t.id and o.template = 'firm_message'
        and o.data ->> 'template_key' = 'setup_reminder' and o.created_at > now() - interval '2 days')
  loop
    perform private.queue_firm_mail('firm-mail:setup:' || f.id || ':' || f.step, f.id, l.subject, l.body,
      jsonb_build_object('title', l.title, 'template_key', l.system_key, 'source', 'setup'));
  end loop;
end
$$;
-- 10:00 in Istanbul.
select cron.schedule('setup-reminders', '0 7 * * *', 'select private.remind_setup()');

create function public.hq_firm_mails(p_tenant_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_firm_mails(p_tenant_id) $$;
create function public.hq_send_firm_mail(p_key uuid, p_tenant_id uuid, p_template_id uuid, p_subject text, p_body text)
returns void language sql security invoker set search_path = ''
as $$ select private.hq_send_firm_mail(p_key, p_tenant_id, p_template_id, p_subject, p_body) $$;

revoke all on function private.firm_mail_ok(text, text), private.keep_used_firm_template(),
  private.queue_firm_mail(text, uuid, text, text, jsonb), private.firm_mail_sender(jsonb), private.remind_setup(),
  private.hq_firm_mails(uuid), private.hq_send_firm_mail(uuid, uuid, uuid, text, text),
  public.hq_firm_mails(uuid), public.hq_send_firm_mail(uuid, uuid, uuid, text, text)
  from public, anon, authenticated;
-- firm_mail_ok: the check constraint runs as the person who writes the template.
grant execute on function private.firm_mail_ok(text, text),
  private.hq_firm_mails(uuid), private.hq_send_firm_mail(uuid, uuid, uuid, text, text),
  public.hq_firm_mails(uuid), public.hq_send_firm_mail(uuid, uuid, uuid, text, text) to authenticated;

-- Unchanged but for the mail to the firm.
create or replace function private.run_automation(r private.automation_rules, p_tenant_id uuid, p_key text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_run uuid;
  v_owner uuid;
  v_new uuid;
  v_tags text[];
  v_tag text := btrim(r.actions ->> 'tag');
  v_task jsonb := r.actions -> 'task';
  v_mail jsonb := r.actions -> 'email';
  v_to uuid;
  v_people uuid[];
  v_letter public.firm_email_templates;
  v_results jsonb := '{}';
begin
  insert into private.automation_runs (rule_id, rule_name, tenant_id, key) values (r.id, r.name, p_tenant_id, p_key)
  returning id into v_run;
  begin
    if r.actions ? 'assign' then
      -- As at signup: two at once must not both take the same turn.
      perform pg_advisory_xact_lock(hashtextextended('tenant-assign', 0));
    end if;
    select c.owner_id, c.tags into v_owner, v_tags from private.tenant_care c where c.tenant_id = p_tenant_id;
    v_tags := coalesce(v_tags, '{}');

    if r.actions ? 'assign' then
      if v_owner is not null then
        v_results := v_results || '{"assign": "kept"}';
      else
        if r.actions ->> 'assign' = 'turn' then
          select q.user_id into v_new from private.auto_assign_queue() q where q.turn = 1;
        else
          select x.id into v_new from private.care_staff() x (id) where x.id = (r.actions ->> 'assign')::uuid;
        end if;
        if v_new is null then
          v_results := v_results || '{"assign": "nobody"}';
        else
          insert into private.tenant_care (tenant_id, owner_id) values (p_tenant_id, v_new)
          on conflict (tenant_id) do update set owner_id = excluded.owner_id;
          perform private.log_tenant_owner(p_tenant_id, v_new, true);
          v_owner := v_new;
          v_results := v_results || '{"assign": "done"}';
        end if;
      end if;
    end if;

    if r.actions ? 'tag' then
      if exists (select 1 from unnest(v_tags) x (tag) where lower(x.tag) = lower(v_tag)) then
        v_results := v_results || '{"tag": "kept"}';
      elsif cardinality(v_tags) >= 10 then
        v_results := v_results || '{"tag": "full"}';
      else
        insert into private.tenant_care (tenant_id, tags) values (p_tenant_id, array[v_tag])
        on conflict (tenant_id) do update set tags = private.tenant_care.tags || excluded.tags;
        v_results := v_results || '{"tag": "done"}';
      end if;
    end if;

    if v_task is not null then
      if v_task ->> 'to' = 'owner' then
        v_to := v_owner;
      elsif v_task ->> 'to' <> 'none' then
        v_to := (v_task ->> 'to')::uuid;
      end if;
      -- Left the team or may not open firms any more: the task stays, without a person.
      select x.id into v_to from private.care_staff() x (id) where x.id = v_to;
      insert into private.tenant_tasks (tenant_id, title, due_on, assignee_id)
      values (p_tenant_id, btrim(v_task ->> 'title'),
        (now() at time zone 'Europe/Istanbul')::date + (v_task ->> 'days')::int, v_to);
      v_results := v_results || jsonb_build_object('task',
        case when v_to is null and v_task ->> 'to' <> 'none' then 'unassigned' else 'done' end);
    end if;

    if v_mail is not null then
      select coalesce(array_agg(x.id), '{}') into v_people from private.care_staff() x (id)
      where ((v_mail ->> 'owner')::boolean and x.id = v_owner) or exists (
        select 1 from public.hq_role_assignments ra
        where ra.user_id = x.id and (v_mail -> 'roles') ? ra.role_id::text);
      -- Who just got the firm is already told by tenant_assigned.
      insert into private.outbox (tenant_id, idempotency_key, channel, template, recipient, data)
      select t.id, 'automation:' || v_run || ':' || p.id, 'email', 'automation_alert', jsonb_build_object('user_id', p.id),
        jsonb_build_object('firm_id', t.id, 'tenant_name', t.name, 'rule_name', r.name, 'event', r.event, 'threshold', r.threshold)
      from public.tenants t, unnest(v_people) p (id)
      where t.id = p_tenant_id and p.id is distinct from v_new;
      v_results := v_results || jsonb_build_object('email', cardinality(v_people));
    end if;

    if r.actions ? 'firm_email' then
      select * into v_letter from public.firm_email_templates x where x.id = (r.actions ->> 'firm_email')::uuid;
      v_results := v_results || jsonb_build_object('firm_email', case
        when exists (select 1 from private.automation_runs a where a.rule_id = r.id and a.tenant_id = p_tenant_id
          and a.results ->> 'firm_email' = 'done' and a.created_at > now() - interval '30 days') then 'recent'
        when private.queue_firm_mail('firm-mail:run:' || v_run, p_tenant_id, v_letter.subject, v_letter.body,
          jsonb_build_object('title', v_letter.title, 'template_key', v_letter.system_key, 'source', 'automation',
            'rule_name', r.name)) then 'done'
        else 'nobody' end);
    end if;
    update private.automation_runs set results = v_results where id = v_run;
  exception when others then
    update private.automation_runs set error = sqlstate where id = v_run;
  end;
end
$$;

create or replace function private.check_automation(p jsonb)
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  c jsonb := p -> 'conditions';
  a jsonb := p -> 'actions';
  v_n int := (p ->> 'threshold')::int;
  ok boolean;
begin
  ok := length(btrim(p ->> 'name')) between 1 and 80
    and case p ->> 'event'
      when 'trial_ending' then v_n between 1 and 30
      when 'setup_open' then v_n between 1 and 60
      when 'low_rating' then v_n between 1 and 4
      when 'new_firm' then v_n is null when 'at_risk' then v_n is null when 'payment_failed' then v_n is null
      else false end
    and jsonb_typeof(c) = 'object' and jsonb_typeof(a) = 'object' and a <> '{}'
    and c - array['plans', 'sectors', 'ranges', 'tags', 'owner'] = '{}'
    and a - array['assign', 'tag', 'task', 'email', 'firm_email'] = '{}'
    and (not c ? 'owner' or c ->> 'owner' in ('none', 'some'));
  ok := ok and not exists (select 1 from jsonb_each(c - 'owner') x
    where jsonb_typeof(x.value) <> 'array' or jsonb_array_length(x.value) not between 1 and 50);
  if ok and a ? 'assign' then
    ok := a ->> 'assign' = 'turn' or (a ->> 'assign')::uuid in (select private.care_staff());
  end if;
  if ok and a ? 'tag' then
    ok := length(btrim(a ->> 'tag')) between 1 and 30;
  end if;
  if ok and a ? 'task' then
    ok := length(btrim(a #>> '{task,title}')) between 3 and 200 and (a #>> '{task,days}')::int between 0 and 60
      and (a #>> '{task,to}' in ('owner', 'none') or (a #>> '{task,to}')::uuid in (select private.care_staff()));
  end if;
  if ok and a ? 'email' then
    ok := jsonb_typeof(a #> '{email,owner}') = 'boolean' and jsonb_typeof(a #> '{email,roles}') = 'array'
      and ((a #>> '{email,owner}')::boolean or jsonb_array_length(a #> '{email,roles}') between 1 and 50);
  end if;
  if ok and a ? 'firm_email' then
    ok := exists (select 1 from public.firm_email_templates x where x.id = (a ->> 'firm_email')::uuid);
  end if;
  if ok is not true then
    raise exception 'invalid automation' using errcode = '22023';
  end if;
end
$$;

create or replace function private.hq_automations()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_automations();
  return jsonb_build_object(
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'event', r.event,
        'threshold', r.threshold, 'conditions', r.conditions, 'actions', r.actions, 'enabled', r.enabled_at is not null,
        'runs', x.runs, 'failed', x.failed, 'last_at', x.last_at) order by r.created_at), '[]')
      from private.automation_rules r
      cross join lateral (select count(*) as runs, max(a.created_at) as last_at,
          count(*) filter (where a.error is not null and a.created_at > now() - interval '7 days') as failed
        from private.automation_runs a where a.rule_id = r.id and not a.skipped) x),
    'runs', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'rule_id', a.rule_id, 'rule', a.rule_name,
        'firm_id', a.tenant_id, 'firm', a.firm, 'at', a.created_at, 'results', a.results, 'failed', a.error is not null)
        order by a.created_at desc), '[]')
      from (select y.*, t.name as firm from private.automation_runs y join public.tenants t on t.id = y.tenant_id
        where not y.skipped order by y.created_at desc limit 100) a),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]')
      from (select x.id, private.support_hq_name(x.id) as name from private.care_staff() x (id)) s),
    -- People of the role who would get a mail.
    'roles', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'people', (
        select count(*) from public.hq_role_assignments ra
        where ra.role_id = r.id and ra.user_id in (select private.care_staff()))) order by r.name), '[]')
      from public.hq_roles r),
    'letters', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'name', l.title) order by l.title), '[]')
      from public.firm_email_templates l),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]') from public.plans p),
    'tags', (select coalesce(jsonb_agg(distinct g.tag), '[]')
      from private.tenant_care c cross join lateral unnest(c.tags) g (tag)),
    'turn', exists (select 1 from private.auto_assign_queue()));
end
$$;

create or replace function private.hq_tenant_timeline(p_tenant_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_support boolean := private.support_hq(false);
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', x.kind, 'at', x.at, 'by', x.by, 'text', x.text,
      'from', x.f, 'to', x.t, 'until', x.until, 'ref', x.ref, 'data', x.data) order by x.at desc), '[]')
    from (
      select * from (
        select 'created' as kind, t.created_at as at, null::text as by, null::text as text,
          null::text as f, null::text as t, null::timestamptz as until, null::uuid as ref, null::jsonb as data
          from public.tenants t where t.id = p_tenant_id
        union all
        select e.event, e.created_at, private.support_hq_name(e.actor_user_id), e.reason,
          e.from_status::text, e.to_status::text, e.trial_ends_at, null, e.data
          from public.tenant_lifecycle_events e where e.tenant_id = p_tenant_id
        union all
        select 'assigned', g.created_at, case when g.automatic then 'Otomatik atama' else private.support_hq_name(g.actor_id) end,
          private.support_hq_name(g.owner_id), null, null, null, null, null
          from private.tenant_assignments g where g.tenant_id = p_tenant_id
        union all
        select 'automation', a.created_at, 'Otomasyon', a.rule_name, null, null, null, null, null
          from private.automation_runs a where a.tenant_id = p_tenant_id and not a.skipped and a.error is null
        union all
        select 'mail', o.created_at, private.firm_mail_sender(o.data), o.data ->> 'subject', null, null, null, null, null
          from private.outbox o where o.tenant_id = p_tenant_id and o.template = 'firm_message'
        union all
        select 'visit', s.started_at, s.user_name, s.reason, null, null, null, null, null
          from private.support_sessions s where s.tenant_id = p_tenant_id
        union all
        select 'note', n.created_at, private.support_hq_name(n.author_id), n.body, null, null, null, null, null
          from private.tenant_notes n where n.tenant_id = p_tenant_id
        union all
        select 'task', k.done_at, private.support_hq_name(k.done_by), k.title, null, null, null, null, null
          from private.tenant_tasks k where k.tenant_id = p_tenant_id and k.done_at is not null
        union all
        select 'ticket', i.created_at, null, i.subject, null, null, null, i.id, null
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id
        union all
        select 'solved', i.resolved_at, null, i.subject, null, null, null, i.id, null
          from private.support_tickets i where v_support and i.tenant_id = p_tenant_id and i.resolved_at is not null
      ) a order by a.at desc limit 200
    ) x);
end
$$;

-- Unchanged but for firm_message: a locked firm's owner can still be written to.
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
  select l.id, l.channel, l.template, l.data, l.attempts,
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
  left join public.employees s on s.id = r.subject_employee_id;
end
$$;
