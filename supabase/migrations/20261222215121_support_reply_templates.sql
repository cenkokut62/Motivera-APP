-- Reply templates (user request 2026-12-23): texts the support team puts into its answer by typing "/".
-- Shared by the whole team; hq.support.manage writes them, hq.support.view reads. The browser fills in {{ad}},
-- {{numara}}, {{konu}} and {{firma}}, and the person may change the text before sending: a sent answer is an ordinary one.

create table public.support_reply_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 60),
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
insert into public.support_reply_templates (title, body) values
  ('İnceliyoruz', 'Merhaba {{ad}}, bildiriminiz için teşekkür ederiz. Konuyu inceliyoruz, sonucu bu kayıttan yazacağız.'),
  ('Ek bilgi iste', E'Merhaba {{ad}}, sorunu inceleyebilmemiz için şunları yazar mısınız?\n- Hangi sayfada oluyor?\n- Ne yaptığınızda oluyor?\n- Ne zaman başladı?'),
  ('Ekran görüntüsü iste', 'Merhaba {{ad}}, sorunun göründüğü ekranın görüntüsünü bu kayda ekler misiniz? Görüntüde TCKN, IBAN, maaş ya da sağlık bilgisi varsa lütfen kapatın.'),
  ('Destek erişimi iste', 'Merhaba {{ad}}, sorunu panelinizde görmemiz gerekiyor. Panelinizdeki "Destek erişimi" sayfasından bize süreli erişim açabilir misiniz? Erişimi istediğiniz an kapatabilirsiniz.'),
  ('Çözüldü', 'Merhaba {{ad}}, sorun giderildi. Kontrol edip sonucu bu kayıttan yazar mısınız? Her şey yolundaysa "Sorunum çözüldü" düğmesine basabilirsiniz.'),
  ('Öneri alındı', 'Merhaba {{ad}}, öneriniz için teşekkür ederiz. Ürün ekibimize ilettik.');

alter table public.support_reply_templates enable row level security;
revoke all on public.support_reply_templates from anon, authenticated;
grant select, insert (id, title, body), update (title, body), delete on public.support_reply_templates to authenticated;
create policy "support team reads reply templates" on public.support_reply_templates
  for select to authenticated using (
    (select private.hq_has_permission('hq.support.view')) or (select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage adds reply templates" on public.support_reply_templates
  for insert to authenticated with check ((select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage changes reply templates" on public.support_reply_templates
  for update to authenticated using ((select private.hq_has_permission('hq.support.manage')))
  with check ((select private.hq_has_permission('hq.support.manage')));
create policy "hq.support.manage deletes reply templates" on public.support_reply_templates
  for delete to authenticated using ((select private.hq_has_permission('hq.support.manage')));
create trigger audit_support_reply_templates after insert or update or delete on public.support_reply_templates
  for each row execute function private.write_audit_log();
