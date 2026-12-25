-- Quiet hours (doc §12, decision 2026-12-25): at night phone notifications wait for the morning, 22:00-08:00 unless the
-- firm chooses other hours or none. What somebody has to act on goes out at once: approvals, the offer to ask for an
-- exception (it has a deadline) and every kind without a group (stopped flow, support visit, account, ownership, test).
-- The notification in the app is never delayed.
alter table public.tenants
  add column quiet_from time default '22:00',
  add column quiet_until time default '08:00',
  add constraint tenants_quiet_hours_check
    check ((quiet_from is null and quiet_until is null) or (quiet_from is not null and quiet_until is not null and quiet_from <> quiet_until));
grant select (quiet_from, quiet_until), update (quiet_from, quiet_until) on public.tenants to authenticated;

-- When the quiet hours that p_at falls in end; null outside them. They usually pass midnight.
create function private.quiet_end(p_from time, p_until time, p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when case when p_from < p_until then l.t::time >= p_from and l.t::time < p_until
      else l.t::time >= p_from or l.t::time < p_until end
    then (l.t::date + p_until + case when l.t::time < p_until then interval '0' else interval '1 day' end) at time zone 'Europe/Istanbul' end
  from (select p_at at time zone 'Europe/Istanbul' as t) l
$$;
revoke all on function private.quiet_end(time, time, timestamptz) from public, anon, authenticated;

-- Quiet hours, and policy_id: the push of a published policy could not open it.
create or replace function private.queue_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join private.push_tokens pt on pt.user_id = e.user_id
    where e.id = new.employee_id
      and not exists (select 1 from private.push_mutes m
        where m.user_id = e.user_id and m.topic = private.push_topic(new.kind)))
    -- Many colleagues write on the same day: one push an hour, every one of them stays in the app.
    and (new.kind <> 'congratulation' or not exists (select 1 from private.outbox o
      where o.tenant_id = new.tenant_id and o.channel = 'push' and o.template = 'congratulation'
        and o.recipient ->> 'employee_id' = new.employee_id::text and o.created_at > now() - interval '1 hour')) then
    insert into private.outbox (tenant_id, run_id, idempotency_key, channel, template, recipient, data, next_attempt_at)
    values (new.tenant_id, new.run_id,
      -- The hour in the key stops two that arrive at the same moment.
      case when new.kind = 'congratulation'
        then 'push:congratulation:' || new.employee_id || ':' || floor(extract(epoch from now()) / 3600)
        else 'push:' || new.id end, 'push', new.kind,
      jsonb_build_object('employee_id', new.employee_id),
      jsonb_strip_nulls(jsonb_build_object('decision', new.data -> 'decision', 'title', new.data -> 'title',
        'announcement_id', new.data -> 'announcement_id', 'policy_id', new.data -> 'policy_id',
        'celebration', new.data -> 'celebration', 'task_id', new.data -> 'task_id', 'own', new.data -> 'own')),
      coalesce(case when private.push_topic(new.kind) is not null and new.kind <> 'exception_offered'
        then (select private.quiet_end(t.quiet_from, t.quiet_until, now()) from public.tenants t where t.id = new.tenant_id) end,
        now()))
    on conflict (idempotency_key) do nothing;
  end if;
  return new;
end
$$;

-- Unchanged but for the due time: a push that waits for the morning does not call the sender.
create or replace function private.call_push_sender()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('motivera.push_called', true), '') = ''
    and exists (select 1 from added where channel = 'push' and status = 'pending' and next_attempt_at <= now()) then
    perform net.http_post(
      url := 'https://api.motivera.app/v1/cron/push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
        (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'push_key')),
      timeout_milliseconds := 5000);
    perform set_config('motivera.push_called', '1', true);
  end if;
  return null;
exception when others then
  -- Never at the cost of the request or announcement itself; the cron sends the push.
  raise warning 'push sender not called: %', sqlstate;
  return null;
end
$$;

-- What a firm must be told about a data breach (docs/veri-ihlali-proseduru.md), ready to fill in and send from HQ.
insert into public.firm_email_templates (title, subject, body) values
  ('Veri ihlali bildirimi', 'Önemli: {{firma}} verilerini ilgilendiren bir güvenlik olayı', E'Merhaba {{ad}},\n\n{{firma}} adına işlediğimiz kişisel verileri ilgilendiren bir güvenlik olayı tespit ettik. Bunu veri işleyen olarak size gecikmeden bildiriyoruz.\n\nNe oldu: [DOLDURUN: olayın özeti]\nNe zaman oldu: [DOLDURUN: başlangıç ve bitiş]\nNe zaman öğrendik: [DOLDURUN: tarih ve saat]\nEtkilenen veriler: [DOLDURUN: kişisel veriler ve ayrıca özel nitelikli veriler]\nEtkilenen kişiler: [DOLDURUN: kişi grubu ve tahmini sayı]\nOlası sonuçlar: [DOLDURUN]\nAldığımız önlemler: [DOLDURUN]\nSizin yapmanızı önerdiklerimiz: [DOLDURUN]\n\nVeri sorumlusu firmanızdır. İhlali öğrendiğiniz andan itibaren gecikmeden ve en geç 72 saat içinde Kişisel Verileri Koruma Kuruluna bildirim yapmanız, etkilenen kişileri de makul olan en kısa sürede bilgilendirmeniz gerekir. İki bildirim için gereken bilgiyi biz sağlarız. Bilmediğimiz noktalar netleştikçe size yeniden yazacağız.\n\nSorularınız için: kvkk@motivera.app\n\nMotivera ekibi');

-- The first address list (51,000 rows) did not fit in the API's 8 seconds; the API takes the limit from the function.
alter function public.save_reference(text, jsonb, text) set statement_timeout = '120s';
-- Read again at the next hourly run instead of a day later.
update private.reference_sources set attempted_at = null where error is not null;
