-- Policy templates and rule sentences (usability PR U2a, decision 2026-12-17, doc §7).
-- A firm starts a policy from a Motivera template (first: Avans Yönetmeliği, 26 rules from
-- docs/referans/avans-yonetmeligi-ornek.md) and fills values inside plain sentences; it can still add
-- its own rules. Each rule gets a topic, a sentence with a {value} slot, a help text and, for choice
-- rules, display labels of the stored option values (e.g. indefinite → "Belirsiz süreli").

alter table public.policy_parameters
  add column topic text check (length(btrim(topic)) between 1 and 80),
  add column sentence text check (length(btrim(sentence)) between 1 and 300),
  add column help text check (length(help) <= 600),
  add column option_labels jsonb check (option_labels is null or jsonb_typeof(option_labels) = 'object');

alter table public.policies add column template_key text;

-- Templates are kept by Motivera; only migrations write them.
create table public.policy_templates (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null check (length(btrim(name)) between 1 and 100),
  summary text not null check (length(btrim(summary)) between 1 and 300),
  body text not null default '',
  sort int not null default 0
);

create table public.policy_template_parameters (
  template_key text not null references public.policy_templates (key) on delete cascade,
  code text not null check (code ~ '^[A-Za-z][A-Za-z0-9_-]{0,31}$'),
  label text not null check (length(btrim(label)) between 1 and 200),
  topic text not null check (length(btrim(topic)) between 1 and 80),
  sentence text not null check (length(btrim(sentence)) between 1 and 300),
  help text check (length(help) <= 600),
  type text not null check (type in ('number', 'boolean', 'choice', 'multi_choice', 'range', 'date_range')),
  unit text check (length(unit) between 1 and 30),
  options jsonb,
  option_labels jsonb,
  value jsonb not null,
  sort int not null default 0,
  primary key (template_key, code)
);

alter table public.policy_templates enable row level security;
alter table public.policy_template_parameters enable row level security;
revoke all on public.policy_templates, public.policy_template_parameters from anon, authenticated;
grant select on public.policy_templates, public.policy_template_parameters to authenticated;
grant update (topic, sentence, help, option_labels) on public.policy_parameters to authenticated;
create policy "everyone reads policy templates" on public.policy_templates for select to authenticated
  using (true);
create policy "everyone reads template rules" on public.policy_template_parameters for select to authenticated
  using (true);

-- A sentence has at most one {value} slot; without one the value is shown after the sentence.
create function private.check_rule_sentence()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sentence is not null and (length(new.sentence) - length(replace(new.sentence, '{value}', ''))) > 7 then
    raise exception 'Kural cümlesinde değer yeri ({value}) en çok bir kez geçer' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger check_rule_sentence before insert or update on public.policy_parameters
  for each row execute function private.check_rule_sentence();
create trigger check_rule_sentence before insert or update on public.policy_template_parameters
  for each row execute function private.check_rule_sentence();

-- Starts a policy from a template: the policy, its draft with the template's text and rules.
create function public.create_policy_from_template(p_tenant_id uuid, p_template text, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tpl public.policy_templates;
  v_policy uuid;
  v_draft uuid;
begin
  if not private.has_permission(p_tenant_id, 'policies.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_tpl from public.policy_templates where key = p_template;
  if v_tpl.key is null then
    raise exception 'Şablon bulunamadı' using errcode = '22023';
  end if;
  insert into public.policies (tenant_id, name, template_key)
  values (p_tenant_id, coalesce(nullif(btrim(p_name), ''), v_tpl.name), v_tpl.key)
  returning id into v_policy;
  insert into public.policy_versions (tenant_id, policy_id, body)
  values (p_tenant_id, v_policy, v_tpl.body)
  returning id into v_draft;
  insert into public.policy_parameters (tenant_id, policy_version_id, code, label, topic, sentence, help,
    type, unit, options, option_labels, value, sort)
  select p_tenant_id, v_draft, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort
  from public.policy_template_parameters where template_key = v_tpl.key;
  return v_policy;
exception when unique_violation then
  raise exception 'Bu adla bir yönetmelik zaten var' using errcode = '23505';
end
$$;
revoke all on function public.create_policy_from_template(uuid, text, text) from public, anon;
grant execute on function public.create_policy_from_template(uuid, text, text) to authenticated;

-- The draft copy now carries the sentence fields too.
create or replace function public.create_policy_draft(p_policy_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_policy public.policies;
  v_pub public.policy_versions;
  v_draft uuid;
begin
  select * into v_policy from public.policies where id = p_policy_id for update;
  if v_policy.id is null or not private.has_permission(v_policy.tenant_id, 'policies.manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select id into v_draft from public.policy_versions where policy_id = p_policy_id and status = 'draft';
  if v_draft is not null then
    return v_draft;
  end if;
  select * into v_pub from public.policy_versions where policy_id = p_policy_id and status = 'published';
  insert into public.policy_versions (tenant_id, policy_id, body)
  values (v_policy.tenant_id, p_policy_id, coalesce(v_pub.body, ''))
  returning id into v_draft;
  if v_pub.id is not null then
    with copied as (
      insert into public.policy_parameters (tenant_id, policy_version_id, code, label, topic, sentence, help,
        type, unit, options, option_labels, value, sort)
      select tenant_id, v_draft, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort
      from public.policy_parameters where policy_version_id = v_pub.id
      returning id, code
    )
    insert into public.policy_parameter_overrides (parameter_id, organization_id, tenant_id, value)
    select c.id, o.organization_id, o.tenant_id, o.value
    from copied c
    join public.policy_parameters p on p.policy_version_id = v_pub.id and p.code = c.code
    join public.policy_parameter_overrides o on o.parameter_id = p.id;
  end if;
  return v_draft;
end
$$;

insert into public.policy_templates (key, name, summary, body, sort) values
('advance', 'Avans Yönetmeliği',
 'Maaş, iş/seyahat ve acil durum avansının şartları, limitleri, onay ve geri ödeme kuralları. 26 kural.',
 $body$## 1. Amaç
Bu yönetmelik, çalışanların maaş avansı, iş/seyahat avansı ve acil durum avansı taleplerinin hangi şartlarla, hangi limitlerle ve hangi onay süreciyle karşılanacağını belirler.

## 2. Kapsam
Kapsamdaki sözleşme türleriyle çalışan personeli kapsar. Kapsamdaki sözleşme türleri, bu yönetmeliğin kurallar bölümünde yazar.

## 3. Avans türleri
- **Maaş avansı:** Hak edilmiş veya edilecek net ücretten peşin ödeme.
- **İş / seyahat avansı:** Görev kapsamındaki masraflar için verilen, sonradan belgeyle kapatılan avans.
- **Acil durum avansı:** Sağlık, vefat, doğal afet gibi olağanüstü durumlarda verilen avans.

## 4. Kurallar
Başvuru şartları, limitler, onay, ödeme ve geri ödeme kuralları Motivera'da bu yönetmeliğin kurallar bölümünde, güncel değerleriyle gösterilir. Başlamış bir talep, başladığı andaki değerlerle sonuçlanır.

## 5. Yürürlük
Bu yönetmelik yayınlandığı tarihte yürürlüğe girer. Değişiklikler tüm çalışanlara duyuru ile bildirilir.
$body$, 1);

insert into public.policy_template_parameters
  (template_key, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort) values
('advance', 'P-01', 'Kapsamdaki sözleşme türleri', 'Kimler avans isteyebilir',
 'Avans isteyebilecek sözleşme türleri: {value}.',
 'Personel kartındaki sözleşme türüne bakılır. Seçilmeyen türdeki çalışan avans isteyemez.',
 'multi_choice', null, '["indefinite", "fixed_term", "part_time", "intern", "consultant"]',
 '{"indefinite": "Belirsiz süreli", "fixed_term": "Belirli süreli", "part_time": "Kısmi süreli", "intern": "Stajyer", "consultant": "Danışman"}',
 '["indefinite", "fixed_term"]', 1),
('advance', 'P-02', 'Asgari çalışma süresi', 'Kimler avans isteyebilir',
 'İşe girişten bu yana en az {value} geçmiş olmalı.',
 'İşe giriş tarihinden bugüne geçen takvim günü sayılır.',
 'number', 'gün', null, null, '90', 2),
('advance', 'P-03', 'Deneme süresi kontrolü', 'Kimler avans isteyebilir',
 'Deneme süresi bitmemiş çalışan avans isteyemesin: {value}.',
 'Evet seçilirse personel kartındaki deneme süresi bitiş tarihi geçmemiş çalışanın talebi reddedilir.',
 'boolean', null, null, null, 'true', 3),
('advance', 'P-04', 'Açık avans varken yeni avans', 'Kimler avans isteyebilir',
 'Geri ödemesi süren bir avansı varken yeni avans isteyebilsin: {value}.',
 'Hayır seçilirse önceki avansı kapanmamış çalışan yeni maaş avansı isteyemez.',
 'boolean', null, null, null, 'false', 4),
('advance', 'P-05', 'Disiplin kontrolü süresi', 'Kimler avans isteyebilir',
 'Son {value} içinde disiplin cezası alan çalışan avans isteyemez.',
 'Personel kartının Disiplin bölümündeki kayıtlara bakılır.',
 'number', 'ay', null, null, '12', 5),
('advance', 'P-06', 'Azami tutar oranı', 'Tutar ve sıklık',
 'Tek seferde istenen tutar net maaşın {value} oranını geçemez.',
 'Net maaş, Ücret bölümündeki geçerli maaştır. Maaş hesapta kullanılır, akışta saklanmaz.',
 'number', '%', null, null, '50', 6),
('advance', 'P-07', 'Yıllık azami talep', 'Tutar ve sıklık',
 'Bir çalışan bir yılda en çok {value} avans isteyebilir.',
 'Reddedilen ve iptal edilen talepler sayılmaz.',
 'number', 'kez', null, null, '3', 7),
('advance', 'P-08', 'Talepler arası süre', 'Tutar ve sıklık',
 'İki avans talebi arasında en az {value} olmalı.',
 null, 'number', 'gün', null, null, '60', 8),
('advance', 'P-09', 'Asgari tutar', 'Tutar ve sıklık',
 'Bir avans en az {value} olabilir.',
 'Bu tutarın altındaki talep formda kabul edilmez.',
 'number', 'TL', null, null, '1000', 9),
('advance', 'P-10', 'Talep penceresi', 'Tutar ve sıklık',
 'Avans, ayın {value} arasında istenebilir.',
 'Pencere dışında gelen talep bir sonraki ayın ödeme takvimine aktarılır.',
 'range', 'günleri', null, null, '{"min": 1, "max": 20}', 10),
('advance', 'P-11', 'Otomatik onay eşiği', 'Onay',
 'Net maaşın {value} oranına kadar olan talepler, şartlar sağlanıyorsa kendiliğinden onaylanır.',
 'Tutar müdür onay eşiğini aşıyorsa oran ne olursa olsun otomatik onay uygulanmaz.',
 'number', '%', null, null, '25', 11),
('advance', 'P-12', 'Müdür onay eşiği', 'Onay',
 '{value} üzerindeki taleplerde yöneticiden sonra departman müdürü de onaylar.',
 null, 'number', 'TL', null, null, '10000', 12),
('advance', 'P-13', 'Onay süresi', 'Onay',
 'Her onaylayıcının yanıt süresi {value}.',
 'Süre dolunca talep bir sonraki kurala göre aktarılır.',
 'number', 'saat', null, null, '48', 13),
('advance', 'P-14', 'Süre dolunca aktarılacak kişi', 'Onay',
 'Onay süresi dolarsa talep şuna aktarılır: {value}.',
 'Onaylayıcı izindeyse sistemde tanımlı vekili onaylar.',
 'choice', null, '["manager_of_approver", "hr", "general_manager"]',
 '{"manager_of_approver": "Onaylayıcının bir üst yöneticisi", "hr": "İnsan Kaynakları", "general_manager": "Genel müdür"}',
 '"manager_of_approver"', 14),
('advance', 'P-15', 'Süre ikinci kez dolunca', 'Onay',
 'Süre ikinci kez dolarsa: {value}.',
 'Talep kendiliğinden reddedilmez.',
 'choice', null, '["notify_hr_and_hold", "notify_hr_and_escalate"]',
 '{"notify_hr_and_hold": "İK''ya bildirilir ve talep bekletilir", "notify_hr_and_escalate": "İK''ya bildirilir ve bir üst yöneticiye aktarılır"}',
 '"notify_hr_and_hold"', 15),
('advance', 'P-16', 'Ödeme süresi', 'Ödeme ve geri ödeme',
 'Onaylanan avans {value} içinde ödenir.',
 'Firmanın çalışma takvimi ve resmi tatiller dikkate alınır.',
 'number', 'iş günü', null, null, '5', 16),
('advance', 'P-17', 'Azami taksit', 'Ödeme ve geri ödeme',
 'Maaş avansı eşit taksitlerle, en çok {value} hâlinde geri ödenir.',
 'Çalışan isterse tek seferde de ödeyebilir.',
 'number', 'taksit', null, null, '3', 17),
('advance', 'P-18', 'Aylık azami kesinti', 'Ödeme ve geri ödeme',
 'Bir ayda maaştan kesilen tutar net maaşın {value} oranını geçemez.',
 'Kalan tutar sonraki aylara yayılır.',
 'number', '%', null, null, '25', 18),
('advance', 'P-19', 'Seyahat avansı üst sınırı', 'İş / seyahat avansı',
 'Bir iş/seyahat avansı en çok {value} olabilir.',
 'Görev onayı alınmış olması şarttır.',
 'number', 'TL', null, null, '25000', 19),
('advance', 'P-20', 'Kapatma süresi', 'İş / seyahat avansı',
 'Avans, görev dönüşünden itibaren {value} içinde masraf belgeleriyle kapatılır.',
 null, 'number', 'gün', null, null, '15', 20),
('advance', 'P-21', 'Hatırlatma aralığı', 'İş / seyahat avansı',
 'Süresinde kapatılmayan avans için çalışana ve yöneticisine {value} arayla hatırlatma gider.',
 null, 'number', 'gün', null, null, '3', 21),
('advance', 'P-22', 'Maaş avansına dönüşüm', 'İş / seyahat avansı',
 'Kapatılmayan bakiye, dönüşten {value} sonra maaş avansına dönüşür.',
 'Dönüşen bakiye maaş avansı gibi geri ödenir.',
 'number', 'gün', null, null, '30', 22),
('advance', 'P-26', 'Dönüşümde şart ve limit kontrolü', 'İş / seyahat avansı',
 'Dönüşümde maaş avansının şart ve limitleri aransın: {value}.',
 'Hayır seçilirse dönüşüm engellenmez; limit aşılıyorsa kayıt işaretlenir ve yöneticiye, İK''ya ve Finans''a bildirim gider.',
 'boolean', null, null, null, 'false', 23),
('advance', 'P-23', 'Acil durum avansı üst sınırı', 'Acil durum avansı',
 'Acil durum avansı net maaşın en çok {value} olabilir.',
 'Kıdem şartı aranmaz. Genel müdür veya vekili onaylar.',
 'number', 'katı', null, null, '1', 24),
('advance', 'P-24', 'Sonradan belge süresi', 'Acil durum avansı',
 'Belge sonradan yüklenecekse süre {value}.',
 'Rapor, tutanak gibi bir belge zorunludur.',
 'number', 'gün', null, null, '7', 25),
('advance', 'P-25', 'Acil durum avansı taksiti', 'Acil durum avansı',
 'Acil durum avansı en çok {value} hâlinde geri ödenir.',
 null, 'number', 'taksit', null, null, '6', 26);
