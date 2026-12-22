-- Automatic messages (user request 2026-12-23): what a firm reads right after it opens a support ticket.
-- * HQ writes, orders, switches and deletes them; hq.support.manage changes, hq.support.view reads.
-- * They are lines of the ticket (event 'auto'), not answers: the ticket keeps waiting for the team, nothing is unread
--   and no e-mail goes out. Both sides see that nobody wrote them.

create table public.support_auto_messages (
  id uuid primary key default gen_random_uuid(),
  -- {{ad}}, {{numara}}, {{konu}} and {{firma}} are filled in when it is sent.
  body text not null check (length(btrim(body)) between 1 and 1000),
  enabled boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
insert into public.support_auto_messages (position, body) values
  (1, 'Merhaba {{ad}}, talebinizi aldık. Kayıt numaranız #{{numara}}. Destek ekibimiz size bu ekrandan yanıt verecek.'),
  (2, 'Beklerken ekran görüntüsü veya hata metni ekleyebilirsiniz. Lütfen TCKN, IBAN, maaş ve sağlık bilgisi yazmayın.');

alter table public.support_auto_messages enable row level security;
revoke all on public.support_auto_messages from anon, authenticated;
grant select, insert (id, body, enabled, position), update (body, enabled, position), delete
  on public.support_auto_messages to authenticated;
create policy "support team reads automatic messages" on public.support_auto_messages
  for select to authenticated using (
    (select private.hq_has_permission('hq.support.view')) or (select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage adds automatic messages" on public.support_auto_messages
  for insert to authenticated with check ((select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage changes automatic messages" on public.support_auto_messages
  for update to authenticated using ((select private.hq_has_permission('hq.support.manage')))
  with check ((select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage deletes automatic messages" on public.support_auto_messages
  for delete to authenticated using ((select private.hq_has_permission('hq.support.manage')));
create trigger audit_support_auto_messages after insert or update or delete on public.support_auto_messages
  for each row execute function private.write_audit_log();

alter table private.support_messages drop constraint support_messages_event_check;
alter table private.support_messages add constraint support_messages_event_check
  check (event in ('status', 'priority', 'assigned', 'auto'));

create function private.support_auto_text(p_body text, t private.support_tickets)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- The subject comes last: a placeholder typed into it stays as it is.
  select left(replace(replace(replace(replace(p_body,
    '{{ad}}', coalesce((select e.first_name from public.employees e
      where e.tenant_id = t.tenant_id and e.user_id = t.opened_by limit 1), 'değerli kullanıcımız')),
    '{{numara}}', t.number::text),
    '{{firma}}', (select x.name from public.tenants x where x.id = t.tenant_id)),
    '{{konu}}', t.subject), 4000)
$$;
revoke execute on function private.support_auto_text(text, private.support_tickets) from public, anon, authenticated;

-- As in 20261222203626, plus the automatic messages.
create or replace function private.support_open(p_id uuid, p_tenant_id uuid, p_category text, p_priority text, p_subject text,
  p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := (select auth.uid());
  v_subject text := btrim(coalesce(p_subject, ''));
  v_body text := btrim(coalesce(p_body, ''), E' \t\r\n');
  t private.support_tickets;
  v_text text;
begin
  if not private.has_permission(p_tenant_id, 'panel.access') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from private.support_tickets x where x.id = p_id and x.opened_by = v_me) then
    return;
  end if;
  if length(v_subject) not between 3 and 150 then
    raise exception 'Konu 3 ile 150 karakter arasında olmalı' using errcode = '22023';
  end if;
  if length(v_body) not between 1 and 4000 then
    raise exception 'Açıklama 1 ile 4000 karakter arasında olmalı' using errcode = '22023';
  end if;
  if (select count(*) from private.support_tickets x
      where x.tenant_id = p_tenant_id and x.created_at > now() - interval '1 day') >= 50 then
    raise exception 'Bugün çok sayıda destek kaydı açıldı. Açık kayıtlarınızdan yazabilirsiniz.' using errcode = '22023';
  end if;
  insert into private.support_tickets (id, tenant_id, opened_by, subject, category, priority)
  values (p_id, p_tenant_id, v_me, v_subject, p_category, p_priority) returning * into t;
  insert into private.support_messages (id, tenant_id, ticket_id, author_id, hq, body)
  values (gen_random_uuid(), t.tenant_id, t.id, v_me, false, v_body);
  perform private.support_auto_assign(t);
  -- One by one, so that each gets its own time and they stay in order.
  for v_text in select a.body from public.support_auto_messages a where a.enabled order by a.position, a.id loop
    insert into private.support_messages (id, tenant_id, ticket_id, hq, event, body)
    values (gen_random_uuid(), t.tenant_id, t.id, true, 'auto', private.support_auto_text(v_text, t));
  end loop;
  perform private.support_emit(t, 'message', false, true);
end
$$;
