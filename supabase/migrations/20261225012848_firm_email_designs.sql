-- Designs for the mails HQ writes to firm owners (doc §18, 2026-12-25).
-- * firm_email_templates.html: a page with the slots {{konu}}, {{metin}}, {{ad}}, {{firma}}, {{panel}}; null keeps the plain look.
--   The text is written once: it fills {{metin}} and is the plain-text part.
-- * A mail takes the design of its template from here, never from the browser: hq.tenants.mail alone cannot send HTML.
-- * The BFF fills the slots, escaped, when the mail leaves (firmMailHtml). The page goes into the outbox row with the
--   values, so the history shows what was sent even after the template changes.

-- The same rules as firmHtmlProblems: no scripts, forms or embeds, links only to https, mail, phone or the panel.
create function private.firm_html_ok(p_html text)
returns boolean
language sql immutable set search_path = ''
as $$
  select length(p_html) <= 50000 and p_html like '%{{metin}}%'
    and regexp_replace(p_html, '\{\{(konu|metin|ad|firma|panel)\}\}', '', 'g') !~ '\{\{'
    and p_html !~* '<\s*/?\s*(script|form|input|button|select|textarea|iframe|frame|object|embed|base|link|svg|math)\y'
    and p_html !~* '<[^>]*[\s/"'']on[a-z]+\s*='
    and p_html !~* 'http-equiv\s*=\s*["'']?\s*refresh'
    and p_html !~* '(href|src)\s*=\s*(["''](?!https://|mailto:|tel:|#|\{\{panel\}\})|(?!["''\s]|https://|mailto:|tel:|#|\{\{panel\}\}))'
$$;
revoke all on function private.firm_html_ok(text) from public, anon, authenticated;
-- The check constraint runs as the person who writes the template.
grant execute on function private.firm_html_ok(text) to authenticated;

alter table public.firm_email_templates add column html text check (private.firm_html_ok(html));
grant insert (html), update (html) on public.firm_email_templates to authenticated;

-- The six below are unchanged but for the design.
create or replace function private.queue_firm_mail(p_key text, p_tenant_id uuid, p_subject text, p_body text, p_data jsonb)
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
  values (p_tenant_id, p_key, 'email', 'firm_message', '{"tenant_owner": true}', jsonb_strip_nulls(p_data) || jsonb_build_object('name', v_name, 'firm', v_firm,
    'subject', regexp_replace(replace(replace(btrim(p_subject), '{{ad}}', v_name), '{{firma}}', v_firm), '\s+', ' ', 'g'),
    'body', replace(replace(btrim(p_body), '{{ad}}', v_name), '{{firma}}', v_firm)))
  on conflict (idempotency_key) do nothing;
  return true;
end
$$;

create or replace function private.hq_send_firm_mail(p_key uuid, p_tenant_id uuid, p_template_id uuid, p_subject text, p_body text)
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
      'title', l.title, 'template_key', l.system_key, 'html', l.html, 'source', 'staff', 'by', (select auth.uid()))) then
    raise exception 'no owner to write to' using errcode = 'P0002';
  end if;
end
$$;

create or replace function private.hq_bulk_firm_mail(p_key uuid, p_tenant_ids uuid[], p_template_id uuid, p_subject text, p_body text)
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
        'title', l.title, 'template_key', l.system_key, 'html', l.html, 'source', 'staff', 'by', (select auth.uid()))) then
      v_sent := v_sent + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
  end loop;
  return jsonb_build_object('sent', v_sent, 'skipped', v_skipped);
end
$$;

create or replace function private.remind_setup()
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
      jsonb_build_object('title', l.title, 'template_key', l.system_key, 'html', l.html, 'source', 'setup'));
  end loop;
end
$$;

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
          jsonb_build_object('title', v_letter.title, 'template_key', v_letter.system_key, 'html', v_letter.html, 'source', 'automation',
            'rule_name', r.name)) then 'done'
        else 'nobody' end);
    end if;
    update private.automation_runs set results = v_results where id = v_run;
  exception when others then
    update private.automation_runs set error = sqlstate where id = v_run;
  end;
end
$$;

create or replace function private.hq_firm_mails(p_tenant_id uuid)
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
        'subject', m.data ->> 'subject', 'body', m.data ->> 'body', 'designed', m.data ? 'html', 'source', m.data ->> 'source',
        'by', private.firm_mail_sender(m.data), 'rule', m.data ->> 'rule_name',
        'at', m.created_at, 'status', m.status) order by m.created_at desc), '[]')
      from (select * from private.outbox o where o.tenant_id = p_tenant_id and o.template = 'firm_message'
        order by o.created_at desc limit 100) m));
end
$$;

-- The page of one sent mail; the list only says that there is one.
create function private.hq_firm_mail_html(p_tenant_id uuid, p_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.hq_has_permission('hq.tenants.view') then
    raise exception 'hq.tenants.view required' using errcode = '42501';
  end if;
  return (select jsonb_build_object('html', o.data ->> 'html', 'name', o.data ->> 'name', 'firm', o.data ->> 'firm')
    from private.outbox o where o.id = p_id and o.tenant_id = p_tenant_id and o.template = 'firm_message');
end
$$;
create function public.hq_firm_mail_html(p_tenant_id uuid, p_id uuid)
returns jsonb language sql stable security invoker set search_path = ''
as $$ select private.hq_firm_mail_html(p_tenant_id, p_id) $$;
revoke all on function private.hq_firm_mail_html(uuid, uuid), public.hq_firm_mail_html(uuid, uuid) from public, anon, authenticated;
grant execute on function private.hq_firm_mail_html(uuid, uuid), public.hq_firm_mail_html(uuid, uuid) to authenticated;

-- The ready texts get a ready design (packages/shared/src/firm-mail-designs.ts); their words stay as HQ left them.
update public.firm_email_templates set html = $mail$<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <meta name="color-scheme" content="light">
  <title>{{konu}}</title>
  <style>
    @media (max-width: 600px) {
      .bosluk { padding-left: 24px !important; padding-right: 24px !important; }
      .baslik { font-size: 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#F4F4F7;font-family:'IBM Plex Sans',Arial,sans-serif;color:#06123C">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:8px;overflow:hidden">
        <tr><td class="bosluk" style="background:#06123C;padding:36px 44px 40px">
          <img src="https://motivera.app/eposta/motivera-logo-acik.png" width="120" height="26" alt="Motivera" style="display:block;border:0;font-size:18px;font-weight:600;color:#FFFFFF">
          <h1 class="baslik" style="margin:44px 0 0;font-size:30px;line-height:1.2;font-weight:600;letter-spacing:-0.02em;color:#FFFFFF">{{konu}}</h1>
        </td></tr>
        <tr><td style="height:4px;background:#6956E5;font-size:0;line-height:0">&nbsp;</td></tr>
        <tr><td class="bosluk" style="padding:36px 44px 0;font-size:16px;line-height:1.65">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:28px 44px 40px">
            <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#6956E5;border-radius:6px">
              <a href="{{panel}}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none">Panele git</a>
            </td></tr></table>
        </td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;background:#FAFAFC;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">Bu e-posta {{firma}} hesabının sahibine gönderildi. Bu adrese gelen yanıtlar okunmaz; bize panelinizdeki Destek sayfasından yazabilirsiniz.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
$mail$
where system_key = 'setup_reminder';
update public.firm_email_templates set html = $mail$<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <meta name="color-scheme" content="light">
  <title>{{konu}}</title>
  <style>
    @media (max-width: 600px) {
      .bosluk { padding-left: 24px !important; padding-right: 24px !important; }
      .baslik { font-size: 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#F4F4F7;font-family:'IBM Plex Sans',Arial,sans-serif;color:#06123C">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:8px;overflow:hidden">
        <tr><td class="bosluk" style="padding:36px 44px 0">
          <img src="https://motivera.app/eposta/motivera-logo-koyu.png" width="120" height="26" alt="Motivera" style="display:block;border:0;font-size:18px;font-weight:600;color:#06123C">
          <h1 class="baslik" style="margin:32px 0 0;font-size:28px;line-height:1.25;font-weight:600;letter-spacing:-0.02em">{{konu}}</h1>
        </td></tr>
        <tr><td class="bosluk" style="padding:16px 44px 0;font-size:16px;line-height:1.65">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 0">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #E7E6F0">
            <tr>
              <td width="48" valign="top" style="padding:16px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="32" height="32" align="center" style="background:#ECE9FC;border-radius:16px;font-size:15px;font-weight:600;color:#3C2B87">1</td></tr></table></td>
              <td style="padding:16px 0;border-bottom:1px solid #E7E6F0;font-size:15px;line-height:1.5;color:#5B6178"><strong style="font-size:16px;color:#06123C">Firma bilgileriniz</strong><br>Unvan, vergi bilgisi ve logonuz.</td>
            </tr>
            <tr>
              <td width="48" valign="top" style="padding:16px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="32" height="32" align="center" style="background:#ECE9FC;border-radius:16px;font-size:15px;font-weight:600;color:#3C2B87">2</td></tr></table></td>
              <td style="padding:16px 0;border-bottom:1px solid #E7E6F0;font-size:15px;line-height:1.5;color:#5B6178"><strong style="font-size:16px;color:#06123C">Organizasyonunuz</strong><br>Bölümler, ekipler ve yöneticiler.</td>
            </tr>
            <tr>
              <td width="48" valign="top" style="padding:16px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td width="32" height="32" align="center" style="background:#ECE9FC;border-radius:16px;font-size:15px;font-weight:600;color:#3C2B87">3</td></tr></table></td>
              <td style="padding:16px 0;border-bottom:1px solid #E7E6F0;font-size:15px;line-height:1.5;color:#5B6178"><strong style="font-size:16px;color:#06123C">Personeliniz</strong><br>Listenizi Excel ile tek seferde aktarın.</td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="bosluk" style="padding:28px 44px 40px">
            <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#6956E5;border-radius:6px">
              <a href="{{panel}}" style="display:inline-block;padding:13px 24px;font-size:16px;font-weight:600;color:#FFFFFF;text-decoration:none">Kuruluma devam et</a>
            </td></tr></table>
        </td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;background:#FAFAFC;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">Bu e-posta {{firma}} hesabının sahibine gönderildi. Bu adrese gelen yanıtlar okunmaz; bize panelinizdeki Destek sayfasından yazabilirsiniz.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
$mail$
where system_key is null and title = 'Hoş geldiniz';
update public.firm_email_templates set html = $mail$<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <meta name="color-scheme" content="light">
  <title>{{konu}}</title>
  <style>
    @media (max-width: 600px) {
      .bosluk { padding-left: 24px !important; padding-right: 24px !important; }
      .baslik { font-size: 24px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#FFFFFF;font-family:'IBM Plex Sans',Arial,sans-serif;color:#06123C">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 12px">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:8px;overflow:hidden">
        <tr><td class="bosluk" style="padding:24px 44px 24px;border-bottom:1px solid #E7E6F0">
          <img src="https://motivera.app/eposta/motivera-logo-koyu.png" width="120" height="26" alt="Motivera" style="display:block;border:0;font-size:18px;font-weight:600;color:#06123C">
        </td></tr>
        <tr><td class="bosluk" style="padding:32px 44px 0;font-size:17px;line-height:1.7">{{metin}}</td></tr>
        <tr><td class="bosluk" style="padding:24px 44px 36px;font-size:16px"><a href="{{panel}}" style="color:#5846C0;font-weight:600">Panelinizi açın</a></td></tr>
        <tr><td class="bosluk" style="padding:20px 44px 28px;border-top:1px solid #E7E6F0;font-size:13px;line-height:1.5;color:#5B6178">Bu e-posta {{firma}} hesabının sahibine gönderildi. Bu adrese gelen yanıtlar okunmaz; bize panelinizdeki Destek sayfasından yazabilirsiniz.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
$mail$
where system_key is null and title = 'Yardıma ihtiyacınız var mı?';
