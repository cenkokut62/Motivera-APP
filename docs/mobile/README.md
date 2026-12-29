# Motivera mobil teknik dokümanı

Expo uygulaması (`motivera-mobile` deposu) için backend sözleşmesi. Backend'deki her değişiklik bu klasörü aynı PR'da günceller (CLAUDE.md kural 6).

## Mobil ekip için yapılacaklar (2026-12-30)

`motivera-mobile` `main` (`8fcc636`) kodu bu depodaki sözleşmeyle karşılaştırılarak çıkarıldı; hiçbiri cihazda denenmedi. Ayrıntı ilgili bölümlerdedir. Sunucu işi gerekmez, hepsi geriye uyumlu.

**Önce bunlar (çalışan bugün telefonda yapamıyor)**

1. **Yazılı savunma:** `my_discipline_cases`, `my_discipline_case`, `submit_defence`, özel depo `discipline`, bildirim `defence_requested` ("Yazılı savunma").
2. **Çok soruluk anket:** `my_survey_forms`, `answer_survey_form`, bildirim `survey_reminder` ("Çalışan anketi"). Uygulama bugün yalnızca tek soruluk tavsiye anketini gösterir.
3. **Bildirim metni ve dokununca açılacak ekran** (push `data` içinde `case_id`, `survey_id`, `period_id` yoktur: push dokununca ilgili listeyi açın; `request_message` için `runId` vardır. Uygulama içi satırda `data.case_id` / `data.survey_id` kullanılabilir): `defence_requested` (savunma ekranı), `survey_reminder` (anketler), `request_message` (talep ayrıntısı), `policy_reminder` (push `data.policyId`), `performance_reminder` (performans). `policy_review`, `chat_reminder`, `chat_task` yalnızca yetkililere gider: metin yeter, ekran açmayın. Bugün hepsi "Yeni bildirim: Talep" diye görünür.
4. **Hatırlatma metni:** `approval_reminder` içinde `data.manual: true` ise "süresi doluyor" denmez.
5. **Ortak görev etiketi:** "İK ortak görevi" sabit metni kaldırılır, `owner_name` kullanılır ("Süreçler: görevlerim").

**Sonra**

6. **Talep ayrıntısı:** `request_detail` (`can_message`, `can_remind`, `budget`), `request_messages`, `send_request_message`, `remind_request`.
7. **Duyuru ayrıntısı:** `announcement_details` (yayınlayan, en çok 5 dosya, bağlantılar) ve `my_announcements.pinned`. Bugün yalnızca ilk dosya açılıyor.
8. **Evrak sürüm notu:** `my_documents.note`; `version` > 1 ise "Bu sürümde değişen: …".
9. **Performans:** `perf_ack` ("okudum"), `perf_view` yeni alanları `exempt`, `manager_name`, `acknowledged_on`, `plan`, `history`; puan yoksa 0 gösterilmez ("Performans").

**Yeni (2026-12-30; sunucu PR'ları birleşip migration'lar uygulanmadan canlıda değildir)**

10. **Kimlik kartım:** `my_id_card`, dikey iki yüzlü kart ve QR ("Dijital kimlik kartı").
11. **Önemli evrak etiketi:** `my_document_marks`; evrak ve yönetmelik listesi ile detayında etiket ("Önemli evrak etiketi").

**İsteğe bağlı**

- Vekile devir (`my_delegation`, `set_delegation`), gönderim öncesi şart kontrolü (`check_request`), sunucu taslağı (`request_drafts` tablosu; uygulama taslağı yalnızca cihazda tutuyor), sekme rozetleri (`my_waiting`).
- Onay kutusunda süre, geçmiş kararlar ve fotoğraf (`my_approval_dues`, `my_decisions`, `approval_photos`).
- Kartta `employee_personal.neighborhood`, `school_department` ve firmanın özel kart alanları (`custom_fields`; `kind = 'file'` atlanır).

**Henüz başlamayın:** ekip içi sohbet (yalnızca `panel.access` yetkilileri; sözleşme "Ekip içi sohbet" bölümünde). İki adımlı doğrulama isteyen firmada nasıl açılacağı karara bağlanmadı.

## Mobil uygulamaya başlarken (2026-12-16)

Bu bölüm `motivera-mobile` deposunu açacak oturum içindir. Ayrıntı bu dosyanın kalanında ve karar dokümanındadır; çelişkide karar dokümanı geçerlidir.

- **Kimin için:** Personel kartı olan herkes, yetkililer dahil (CLAUDE.md kural 5). Kişi başına tek hesap; giriş telefon + şifre, SMS yalnızca ilk girişte ve şifre unutulunca.
- **Teknoloji:** Expo (React Native, TypeScript), `@supabase/supabase-js` yalnızca yayınlanabilir anahtarla. `service_role` ve diğer gizli anahtarlar mobile asla girmez. Oturumun cihazın güvenli deposunda tutulması önerilir (ör. `expo-secure-store`); kütüphane seçimi mobil depoda onaylanır.
- **Arayüz:** Kaynak dil Türkçe, arayüz beş dilli ("Dil seçimi"), kod İngilizce. Renk ve yazı tipleri `brand/` ve `design-system/motivera/MASTER.md`'den gelir; açık ve koyu tema, `prefers-reduced-motion` karşılığı (Reduce Motion) desteklenir. CLAUDE.md'deki "yapay zeka tasarımı" yasakları mobil için de geçerlidir.
- **Hazır olan backend:** giriş, ilk giriş kodu ve şifre belirleme, kodu tekrar gönderme, şifremi unuttum (aşağıda "Giriş"); kendi kartını görme ve acil durum kişisi, dil, sertifika düzenleme ("Kendi kartım"); firma seçimi (`tenants`), yetkiler (`my_permissions`) ve anlık yetki kanalı; özel nitelikli veri rızası.
- **Modüller:** izin, avans, talep, duyuru, belge ve diğerleri hazırdır; her biri aşağıda kendi başlığında anlatılır.
- **İlk ekranlar için öneri sırası:** açılış ve Turnstile WebView → telefon + şifre/kod girişi → şifre belirleme → firma seçimi (birden çok firma varsa) → aydınlatma ve rıza metinleri → boş ana sayfa (yetkiye göre menü).
- **Kural:** Backend'de mobili etkileyen her değişiklik bu dosyayı aynı PR'da günceller; mobil API sürümlü ve geriye uyumludur (CLAUDE.md kural 6).

## Raporlar (2026-12-27)

Panelin Raporlar sayfası yenilendi (`report_exports`, `saved_reports.view`). Mobil uygulama rapor sunmadığı için mobil sözleşme değişmedi. Aynı gün eklenen sekiz rapor fonksiyonu (`movement_report`, `panel_user_report` vb.) ve sonraki dokuz rapor fonksiyonu (`request_report`, `approval_time_report`, `discipline_report` vb.) da yalnızca panel içindir.

## Bağlantı

- Supabase URL: `https://ldjvptizivbtorntlgio.supabase.co`, yalnızca yayınlanabilir (publishable) anahtar. `service_role` mobilde asla bulunmaz.
- BFF: `https://api.motivera.app/v1/...`. Sağlık kontrolü: `GET /health` → `{ "ok": true }`.

## Sürüm kontrolü (PR 2.4f)

Uygulama her açılışta, girişten önce sorar. Oturum ve Turnstile gerekmez.

- `GET /v1/mobile/config?platform=ios&version=1.2.3&runtime=…&update=…`
  - `platform` (zorunlu): `ios` veya `android`.
  - `version` (zorunlu): uygulamanın `x.y.z` sürümü.
  - `runtime` (isteğe bağlı): `Updates.runtimeVersion`. En çok 128 karakter; harf, rakam ve `. _ : + -`. Yalnızca biçimi denetlenir, saklanmaz.
  - `update` (isteğe bağlı): çalışan uzaktan güncellemenin **grup** kimliği (`Updates.manifest?.metadata?.updateGroup`, küçük harfli UUID). Mağaza paketiyle gelen kod çalışıyorsa `embedded`. `Updates.updateId` göndermeyin: o platforma özeldir ve kayıtla eşleşmez.
  - İsteğe bağlı değerin biçimi hatalıysa cevap değişmez; istek "bilinmeyen" olarak sayılır.
- `200 { "platform", "minVersion", "latestVersion", "storeUrl", "update", "note"? }`. `storeUrl` boş olabilir. `note` yeni sürümde ne olduğunu anlatan metindir (en çok 200 karakter); yazılmadıysa alan hiç gelmez. Güncelleme ekranında gösterilir.
  - `update: "required"`: sürüm minimumun altında. Uygulama kullanılmaz; tam ekran "Güncelleme gerekli" gösterilir, düğme `storeUrl`'e gider.
  - `update: "available"`: son sürüm daha yeni. Kapatılabilir bir öneri gösterilir.
  - `update: "none"`: bir şey gösterilmez.
- `400 { "error": "validation" }` platform veya sürüm biçimi hatalı; `429 { "error": "rate_limited" }` aynı adresten dakikada 300'den çok istek; `503` sunucu hazır değil. Ağ hatası, `429` veya `503`'te uygulama açılmaya devam eder (kullanıcı kilitlenmez).
- Cevap 60 saniye önbelleğe alınır. HQ minimumu yükseltince en geç bir dakika içinde geçerli olur.
- Sunucu günlük toplam tutar: gün, platform, sürüm, güncelleme, adet. Kişi, cihaz kimliği ve IP yazılmaz. Sayı "istek"tir, kişi değildir.

### Uzaktan güncellemeyi bildirme (yayın komutu)

EAS Update'in webhook'u yoktur. Yayın komutu `eas update` bittikten sonra her platform için bir kez yazar:

- `POST /v1/mobile/releases`, başlık `Authorization: Bearer <MOBILE_RELEASE_SECRET>`. Anahtar yalnızca yayın yapılan ortamda durur, uygulama paketine girmez.
- Gövde: `{ "updateGroupId", "platform", "runtimeVersion", "channel", "message", "commit" }`. `message` (en çok 500 karakter, fazlası kesilir) ve `commit` (7–64 küçük harfli hex) isteğe bağlıdır.
- iOS ve Android'in `runtimeVersion` değeri farklıysa (`fingerprint`) tek `eas update` iki ayrı grup üretir. Her platform için kendi grup kimliğini ve `runtimeVersion` değerini gönderin.
- HQ'da "Son uzaktan güncelleme" yalnızca `production` kanalını gösterir; diğer kanallar sürüm geçmişinde görünür.
- `200 { "ok": true, "duplicate": false }`. Aynı grup ve platform yeniden gelirse `duplicate: true` döner, ikinci kayıt açılmaz.
- `400 validation`, `401 unauthorized`, `500 failed` (yeniden deneyin), `503 not_configured` (anahtar sunucuda yok).

### EAS webhook'ları

`POST /v1/webhooks/eas` biten derlemeleri ve mağaza gönderimlerini alır. İmza: `expo-signature: sha1=<ham gövdenin HMAC-SHA1'i>`; hatalıysa `401`. Expo projesinde bir kez, her olay için ayrı kurulur (anahtar en az 16 karakter, sunucudaki `EAS_WEBHOOK_SECRET` ile aynı):

`eas webhook:create --event BUILD --url https://api.motivera.app/v1/webhooks/eas` ve aynısı `--event SUBMIT` ile.

Biten derleme ya da gönderim `latestVersion`'ı değiştirmez; HQ ekibi "Mağazada yayında" der.

## Belge tasarımı (2026-12-26)

Firmanın PDF çerçevesi `tenant_document_styles` tablosunda durur ve yalnızca web paneli okur (`panel.access`). Mobil uygulamada değişiklik yok: yayınlanan evraklar hazır PDF dosyası olarak indirilmeye devam eder.

## Talep ayrıntısı (2026-12-26)

Web panelinin yeni Onay kutusu ve Taleplerim ekranları için üç salt okuma fonksiyonu eklendi; mobil isterse kullanabilir. `my_approvals` ve `my_requests` değişmedi.

- `request_detail(p_run_id)` → `{ input, fields, flow_id, rules[{label,ok}], upcoming[[{kind}]], approvals[{name,status,auto}], people{id:ad}, decider }`. `approvals` iptal edilenleri içermez; `people` formdaki kişi alanlarının adlarıdır. Talebin sahibi ve onaylayıcıları çağırabilir, başkasına `42501` döner. `decider` yalnızca onaylayıcıya doludur: `position`, `department`, aynı akıştaki son 5 talep (`previous`; girdiden yalnızca tarih aralığı ve tutar alanları) ve aynı bölümde aynı tarihlerde onaylı izni olanlar (`team_off`: ad ve tarih, neden yok). Onaylayıcı açıklamaları hiçbir zaman dönmez.
- `my_approval_dues(p_tenant_id)` → `id, due_at`: bekleyen onaylarımın süresi.
- `my_decisions(p_tenant_id)` → verdiğim son 100 karar, kendi notumla.

## Talep yazışması, hatırlatma, devir ve taslak (2026-12-27)

Hepsi isteğe bağlıdır; mevcut çağrıların davranışı değişmedi.

- `request_detail` yeni alanlar döner: `can_message` (formla açılan taleplerde `true`), `can_remind` (talep edene, bekleyen ve son 24 saatte hatırlatılmamış onaylayıcı varsa `true`) ve `budget` (`null` ya da `{budget, spent, this, month}`; yalnızca onaylayıcıya, bölüm bütçesi olan masraf talebinde).
- `request_messages(p_run_id)` → `id, author_name, mine, body, created_at`. Talebin sahibi ve onaylayıcıları okur, başkası `42501` alır.
- `send_request_message(p_run_id, p_body)` → 1–1000 karakter, saatte en çok 30. Yalnızca formla açılan talep.
- `remind_request(p_run_id)` → hatırlatılan kişi sayısı. Yalnızca talep sahibi; kişi başına 24 saatte bir (`22023`).
- `my_delegation(p_tenant_id)` → `{deputy: ad ya da null, on}`; `set_delegation(p_tenant_id, p_on)`. Açıkken **yeni** onay ve görevler karttaki vekile gider, bekleyenler kişide kalır. Vekil zincirlenmez, kimse kendi talebini onaylamaz, süre aşımında devredilmez.
- `check_request(p_tenant_id, p_flow_id, p_input)` → `{rules[{label,ok}], approvers[ad]}` ya da `null`. Hiçbir şey kaydetmez.
- `request_drafts` tablosu (`tenant_id, employee_id, flow_id, input`): kişi yalnızca kendi taslağını okur ve yazar. Dosya yolu ve onay kutusu saklanmaz; 30 gün dokunulmayan silinir.
- Bildirim: yeni tür `request_message` (`data.run_id`; talep sahibine gidende `own: true`; push "talepler" konusunda, mesaj metni taşımaz). `approval_reminder` talep edenin isteğiyle geldiğinde `data.manual: true` olur; metni "süre doluyor" demez.

## Ekip içi sohbet (yalnızca `panel.access`, 2026-12-27)

Yalnızca `panel.access` yetkisi olan kişiler; modül `my_features` içinde `chat`. Tablolara doğrudan erişim yok, her şey RPC. Mobilde de yalnızca yetkililere yapılacak; iki adımlı doğrulama isteyen firmada nasıl açılacağı karara bağlanınca başlanır.

**Liste ve konuşma**

- `chat_people(p_tenant_id)` → `user_id, name, detail, avatar_path`.
- `chat_list(p_tenant_id)` → `id, title, direct, last_message_at, last, unread, muted, manageable, members, about, photo_path, send_admins_only, info_admins_only, add_admins_only`. `members`: `{user_id, name, avatar_path, detail, manager, active, last_read_at}`.
- `chat_start(p_tenant_id, p_users[], p_title?)` → konuşma kimliği. Grup adı en çok 80 karakter, grupta en çok 100 kişi. Grup açmak (`p_title` dolu) `chat.groups` yetkisi ister, yoksa `42501`; birebir sohbet istemez. Yetki yoksa grup kurma seçeneğini gizleyin (`my_permissions`).
- `chat_messages_of(p_conversation_id, p_before?, p_limit = 50)` → `id, author_id, author_name, body, event, event_name, created_at, edited_at, deleted, reply, files`. `created_at` mikrosaniyelidir: değiştirmeden geri gönderin.
- `event` değerleri: `created, renamed, added, removed, left, about, photo, admin, unadmin, settings` (tanımadığınızı göstermeyin).
- `chat_search(p_tenant_id, p_query)`, `chat_mentions(p_tenant_id)`, `chat_saved(p_tenant_id)` → `id, conversation_id, author_name, body, created_at`.

**Mesaj**

- `chat_send(p_conversation_id, p_id, p_body, p_reply_to?, p_files?, p_mentions?, p_important?, p_forwarded?)`. `p_id` istemcinin ürettiği uuid; aynı kimlikle tekrar zararsız. Metin en çok 4000 karakter; `p_files` en çok 10 `{path, name}`.
- `chat_edit(p_message_id, p_body)`, `chat_delete(p_message_id)`, `chat_mark_read(p_conversation_id, p_at)`, `chat_mute(p_conversation_id, p_muted)`, `chat_typing(p_conversation_id)`.
- Yanıt dizisi: `chat_send` isteğe bağlı `p_thread` (ilk mesajın kimliği) alır; dizi yanıtı `chat_messages_of` listesinde ve `last` içinde görünmez. `chat_thread_of(p_root)` ilk mesaj ve yanıtları eskiden yeniye verir (en son 200), `chat_threads_of(p_conversation_id, p_since)` → `root_id, replies, unread`, `chat_thread_read(p_root)` diziyi okundu yapar. `chat_root(p_message_id)` arama, bahsetme ya da kayıttan gelen mesajın dizisini söyler (konuşmadaysa boş). `chat_list.unread` takip edilen dizilerin okunmamışlarını da sayar. Realtime `message` olayında dizi yanıtı `thread` ve `followers` taşır: sesi yalnızca `followers` içindeyseniz çalın.
- Hatırlatma: `chat_remind(p_message_id, p_at)` (`p_at` boş: kaldırır), `chat_reminders_of(p_conversation_id)` → `message_id, remind_at`. Bildirim `kind: 'chat_reminder'`, `data: {conversation, message}`; push yok.
- Mesajdan görev: `chat_task_create(p_message_id, p_title, p_assignee, p_due_on?)`, `chat_tasks_of(p_conversation_id)` → `id, message_id, title, assignee_name, due_on, done, can_close, can_delete`, `chat_my_tasks(p_tenant_id)` → `id, conversation_id, message_id, title, from_name, due_on, created_at` (açık görevlerim; konuşma ve mesaj boş olabilir), `chat_task_close(p_task_id, p_delete?)`. Bildirim `kind: 'chat_task'`, `data: {conversation, message, title, from}`; push yok. `my_tasks` içinde görünmez.
- Anket: `chat_poll_create(p_conversation_id, p_id, p_question, p_options text[], p_thread?)` (`p_id` yeniden denemede aynı kalır), `chat_polls_of(p_conversation_id)` → `message_id, options, counts, mine`, `chat_vote(p_message_id, p_choice)` (0'dan başlar; boş: oyu geri alır). Soru mesajın `body`'sidir; anket mesajında "Düzenle" ve "İlet" gösterilmez.
- Kayıt kartları: `chat_card_send(p_conversation_id, p_id, p_kind, p_ref, p_note?, p_thread?)` (`p_kind`: `request` akış çalıştırması, `document`, `announcement`), `chat_cards_of(p_conversation_id)` → `message_id, kind, ref_id, info`. `info` boşsa okuyanın yetkisi yoktur (`ref_id` de boştur): kilitli kart gösterilir. `info`: talepte `title, person, status, outcome, date, mine, values` (formdaki tutar ve tarih aralıkları: `key, type, value`), `approval_id` (doluysa `decide_approval` ile onay/ret), evrakta `title, category, requires_ack, acked`, duyuruda `title, date, requires_ack, acked`. Kartlı mesajda "İlet" gösterilmez.
- Hazır yanıt: `chat_quick_replies_of(p_tenant_id)`, `chat_quick_reply_add(p_tenant_id, p_body)`, `chat_quick_reply_delete(p_id)`; yalnızca kişinin kendisine.
- Son görülme: uygulama açıkken `chat_ping(p_tenant_id)` iki dakikada bir; `chat_last_seen(p_conversation_id)` yalnızca birebir sohbette karşı tarafın zamanını döner (grupta boş). Unvan ve birim `chat_list` üyelerindeki `detail` alanıdır.
- Zamanlama ekleri: `chat_schedule` artık `p_reply_to` ve `p_files` (`[{path,name}]`, en çok 10, kişinin o konuşmaya yüklediği) alır; metin dosya varsa boş olabilir. `chat_scheduled_of` ayrıca `files`, `reply_to` ve `mentions` döner. `chat_reschedule(p_id, p_body, p_send_at, p_mentions)` (bahsedilenler yeniden gönderilir) → `false` ise mesaj gönderilmiştir. `chat_mention` bildiriminin `data.message` alanı mesaja gider.
- Sohbet bilgisi: `chat_files_of(p_conversation_id)` → `message_id, thread_id, path, name, mime, size, author_name, created_at` (yeni olan üstte, en çok 100); `chat_links_of(p_conversation_id)` → `message_id, thread_id, body, author_name, created_at` (bağlantılar metinden uygulamada ayrılır; `thread_id` doluysa mesaj o dizide açılır). `chat_list` üyelerinde artık `employee_id` de döner (kişi kartı).
- Zamanlanmış mesaj (yalnızca metin): `chat_schedule(p_conversation_id, p_id, p_body, p_send_at, p_mentions?, p_important?)`, `chat_scheduled_of(p_tenant_id)` → `id, conversation_id, body, send_at, failed`, `chat_unschedule(p_id)` → `boolean` (`false`: zaten gönderilmiş). Gönderilemeyen kayıt 30 gün sonra silinir; `failed` Türkçe döner, `serverTexts` ile çevrilir. Yanıt (alıntı) ve dosya zamanlanamaz. `p_id` gönderilen mesajın kimliği olur. Kural hatası `22023`.
- Sabitleme ve okunmadı: `chat_pin_chat(p_conversation_id, p_on)`; `chat_list` artık `pinned` döner (sabitlenenler üstte gösterilir). `chat_mark_unread(p_message_id)` kendi mesajında ve dizide kullanılamaz; sohbet `chat_mark_read` ile yeniden okunur. Okundu bilgisi değişmez.
- Arama: `chat_search(p_tenant_id, p_query, p_author?, p_since?, p_files?)`; eski iki parametreli çağrı geçerlidir, süzgeç varsa metin boş olabilir.
- Kart içeriği: evrakta `chat_cards_of` `info` ayrıca `description, note, valid_until, version, file_path, file_name, updated_at` döner; uygulama kaydı sohbetten ayrılmadan gösterir.
- Tepki: `chat_react(p_message_id, p_reaction)` (`done`, `seen`, `party`), `chat_reactions_of(p_conversation_id, p_since)`.
- İşaretler: `chat_pin(p_message_id, p_on)`, `chat_save(p_message_id, p_on)`, `chat_ack(p_message_id)` ("Okudum"), `chat_marks_of(p_conversation_id, p_since)` → `message_id, important, forwarded, pinned, saved, acked, ack_count, ack_total, ack_users`, `chat_pins(p_conversation_id)`.
- İletme: dosyayı hedef konuşmanın yoluna yeniden yükleyin, `p_forwarded: true` ve `p_mentions: []` gönderin.

**Grup yönetimi**

- `chat_rename`, `chat_add`, `chat_remove(p_conversation_id, p_user_id)` (kendiniz: ayrılma), `chat_set_admin`, `chat_set_about` (en çok 500 karakter), `chat_set_photo`, `chat_set_rules`, `chat_delete_group`.

**Dosya, anlık bağlantı, durum**

- Depolama: özel `chat-files`, yol `<tenant_id>/<conversation_id>/<uuid>.<uzantı>`, en çok 20 MB; PDF, JPEG, PNG, WebP, GIF, TXT, CSV, Word, Excel, PowerPoint. Okuma imzalı adresle.
- Realtime: özel kanal `tenant:<tenant_id>:chat:<user_id>`, broadcast olayı `chat`, yük `{type, conversation, …}`. `typing` ve `ack` dışında listeyi yenileyin; `ack` yalnızca işaretleri yeniler. Bağlantı kurulunca her şeyi yeniden okuyun (kopukken gelenler kaybolur).
- Çevrimiçi: özel kanal `tenant:<tenant_id>:online`, Presence (anahtar kullanıcı kimliği).
- İzinde: `chat_leave(p_tenant_id)` → `user_id, back_on`.

## Güvenlik doğrulaması (CAPTCHA)

Supabase Auth CAPTCHA (Cloudflare Turnstile) açıktır. Doğrudan Auth çağrıları (`signInWithOtp`, `verifyOtp`, şifre sıfırlama) `options.captchaToken` ister; token olmadan `captcha_failed` hatası döner. Mobil giriş ve kod isteği BFF'e `turnstileToken` alanıyla gider.

- Mobil uygulama Turnstile'ı WebView'de `https://motivera.app/mobil/dogrulama` adresini açarak gösterir. Site key yalnızca Motivera alan adlarında çalıştığından widget bu sayfadan yüklenir; uygulama site key tutmaz.
  - Sayfa sonucu `window.ReactNativeWebView.postMessage` ile JSON olarak verir: `{ "type": "token", "token" }`, `{ "type": "expired" }` (token'ı at, yenisini bekle) veya `{ "type": "error", "code" }`.
  - Widget dili için `?dil=en|de|fr|es` eklenir (`?tema=koyu&dil=de` gibi); parametre yoksa Türkçedir.
  - Koyu tema için `?tema=koyu` eklenir. Sayfa yalnızca widget'ı gösterir, arama motorlarına kapalıdır.
- Token tek kullanımlıktır ve yaklaşık 5 dakika geçerlidir; her denemede yenilenir.

## SMS

SMS kodları Supabase Auth'un **Send SMS hook**'u ile BFF'e (`POST /v1/hooks/send-sms`) gelir; BFF `sendSms()` arayüzüyle sağlayıcıya iletir. Kurallar: yalnızca +90 cep numaraları, numara başına saatte en fazla 3 kod. Sağlayıcı İleti Merkezi'dir (karar 2026-12-16). Gönderici adı (başlık) 2026-12-17'de onaylandı. HQ, Mobil uygulama sayfasından deneme SMS'i gönderebilir.

## Veri modeli

Kodda kiracı `tenant`, arayüzde "Firma".

| Tablo | Mobilden erişim | Not |
| --- | --- | --- |
| `tenants` (`id`, `name`, `slug`, `status`, `owner_user_id`, `trial_ends_at`, `created_at`, `probation_period`) | Okuma (yalnızca üyesi olunan firmalar) | Yazma yok. `status`: `trial`, `active`, `locked`, `anonymization_ready`, `anonymized`. `owner_user_id` yalnızca `anonymized` firmada boştur |
| `rpc('my_tenant_logos')` | Üyesi olunan firmaların logosu: `tenant_id`, `logo_path` | Logosu olmayan firma için satır gelmez, baş harfleri gösterin. Dosya `logos` bucket'ındadır, `createSignedUrl` ile okuyun (webp ya da png). Logo değişince `logo_path` da değişir, görseli bu yolla önbelleğe alın |
| `tenant_members` (`tenant_id`, `user_id`, `created_at`) | Okuma (yalnızca kendi firmalarının üyelikleri) | Mobilde yazma yok (web panelinde `members.remove` ile silinir) |
| `user_profiles` (`user_id`, `email`, `full_name`, `activated`) | Okuma (kendi profili; `members.view` varsa firmadaki kişiler) | `auth.users`'tan tetikleyiciyle kopyalanır, yazma yok. `activated = false`: hesap henüz şifre belirlemedi |
| `permissions` (`key`, `module`) | Okuma (tüm katalog) | Anahtarlar İngilizce (`roles.view`); Türkçe etiketler `packages/shared/src/permissions.ts` içinde |
| `roles`, `role_permissions` | Okuma (kendi rolleri; `roles.view` varsa firmanın tüm rolleri) | Mobilde yazma yok |
| `role_assignments` (`tenant_id`, `user_id`, `role_id`, `scope_type`, `scope_id`) | Okuma (kendi atamaları) | `scope_type`: `tenant` (tüm firma), `organization`, `location`, `department`, `team` (`scope_id` o birim) veya `own_team` (yönetici zincirinde kişiye bağlı herkes, tüm kademeler). Kapsam yalnızca `permissions.scopable = true` olan kişiye bağlı yetkileri daraltır (personel kartı anahtarları, `employees.create` hariç); diğerleri yalnızca `tenant` kapsamından gelir. `my_permissions` kapsamlı anahtarları da döner (menü için); hangi kartın görüneceğine RLS karar verir |
| `organizations` (`id`, `tenant_id`, `name`) | Okuma (firmanın tüm üyeleri) | Her firmada en az bir organizasyon vardır (varsayılanı firma adıyla açılır). Tek organizasyon varsa mobil arayüzde bu katman gösterilmeyebilir |
| `locations` (`id`, `tenant_id`, `organization_id`, `name`) | Okuma (firmanın tüm üyeleri) | Şube/ofis; organizasyona bağlı, departmandan bağımsız liste |
| `departments` (`id`, `tenant_id`, `organization_id`, `parent_department_id`, `name`) | Okuma (firmanın tüm üyeleri) | `parent_department_id`: aynı organizasyondaki üst departman, boşsa doğrudan organizasyona bağlı. Yalnızca yapıyı gösterir; onay, kapsam ve duyuru hedefi alt departmanları kapsamaz |
| `teams` (`id`, `tenant_id`, `department_id`, `name`) | Okuma (firmanın tüm üyeleri) | |
| `employees` (`id`, `tenant_id`, `organization_id`, `position_id`, `location_id`, `manager_employee_id`, `deputy_employee_id`, `employee_no`, `first_name`, `last_name`, `title`, `work_email`, `extension`, `hire_date`, `group_seniority_date`, `contract_type`, `contract_end_date`, `probation_end_date`, `work_mode`, `status`, `leave_date`, `leave_reason`, `avatar_path`, `user_id`, `hire_date_verified`, `driving_licences`, `licence_expiry_date`, `osh_training_date`, `education_level`, `salary_band_id`, `cost_center_id`) | Okuma (`employees.view` veya kendi kartı, PR 2.4b) | Personel kartı çekirdeği. `user_id` kartın giriş hesabıdır (kişi başına tek hesap; mobilde kişi kendi kartını `user_id = auth.uid()` ile bulur). `hire_date_verified = false`: işe giriş tarihi henüz doğrulanmadı. `location_id` boşsa pozisyonun lokasyonu geçerlidir. `position_id` ve `organization_id` yalnızca firma sahibinin kartında boş olabilir (sahip şemada yer almaz); arayüz bu durumda pozisyon göstermez. `contract_type`: `indefinite`, `fixed_term`, `part_time`, `intern`, `consultant`. `work_mode`: `office`, `hybrid`, `remote`, `field`. `status`: `active`, `on_leave`, `suspended`, `leaving`, `left`. `leave_reason`: SGK çıkış kodu. Avatar `avatars` Storage alanında, `avatar_path` ile imzalı bağlantı alınır. `driving_licences`: ehliyet sınıfları dizisi (`M`, `A1`…`G`). `education_level`: `primary`, `secondary`, `high_school`, `associate`, `bachelor`, `master`, `doctorate`. `salary_band_id` / `cost_center_id` firmanın listelerine bağlıdır. `custom`: firma özel alanlarının iş verisi değerleri (`{ <custom_fields.id>: değer }`) |
| `employee_personal` (`employee_id`, `tenant_id`, `mobile_phone`, `personal_email`, `birth_date`, `gender`, `nationality`, `marital_status`, `children_count`, `address`, `city`, `district`, `neighborhood`, `sgk_no`, `retired`, `military_status`, `school`, `school_department`, `emergency_name`, `emergency_relation`, `emergency_phone`) | Okuma (`employees.personal.view` veya kendi kartı) | `mobile_phone` E.164 biçiminde ve firmada tekil; personelin mobil giriş kimliği olacak. `military_status`: `done`, `exempt`, `postponed`, `not_applicable`. `emergency_relation`: `spouse`, `parent`, `child`, `sibling`, `relative`, `friend`, `other`; `emergency_phone` E.164. `custom`: kişisel veri olarak işaretlenmiş özel alanların değerleri |
| `custom_fields` (`id`, `tenant_id`, `label`, `kind`, `options`, `personal`, `organization_id`, `department_id`, `listable`, `position`) | Okuma (firmanın tüm üyeleri) | Firma özel alanlarının tanımı; `employees.fields.manage` değiştirir. `kind`: `text`, `number`, `date` (`YYYY-MM-DD`), `select` (tek değer), `multi` (dizi), `boolean`, `person` (çalışan kimliği). `options`: `select` ve `multi` seçenekleri. `personal = true` ise değer `employee_personal.custom`'da, değilse `employees.custom`'dadır. `department_id` / `organization_id` doluysa alan yalnızca o birimdeki kartlarda gösterilir |
| `salary_bands`, `cost_centers` (`id`, `tenant_id`, `name`) | Okuma (firmanın tüm üyeleri) | Firmanın tanımladığı listeler; `org.edit` değiştirir. Silinen kayıt kartlardan da kalkar |
| `employee_languages` (`id`, `tenant_id`, `employee_id`, `language`, `level`), `employee_certificates` (`id`, `tenant_id`, `employee_id`, `name`, `issuer`, `expires_on`) | Okuma (`employees.view`, rol kapsamına göre, veya kendi kartı) | `language` ISO 639-1; `level`: `A1`…`C2`, `native`. Kart sahibi kendi kayıtlarını ekler, değiştirir, siler ("Kendi kartım") |
| `employee_documents` (`id`, `tenant_id`, `employee_id`, `kind`, `title`, `file_path`, `mime_type`, `size_bytes`, `valid_until`, `created_at`) | Okuma: `employees.documents.view` (rol kapsamına göre) ya da çalışanın kendi belgeleri | Dosya özel `documents` Storage alanında, yol `{tenant}/{employee}/{uuid}.{pdf\|jpg\|png\|webp}`; `supabase.storage.from('documents').createSignedUrl(file_path, 120)` ile açılır. Yazma panelden (`employees.documents.edit`); mobilde yükleme yok |
| `employee_discipline` (`id`, `tenant_id`, `employee_id`, `kind`, `issued_on`, `ends_on`, `has_note`) | Okuma (`employees.discipline.view`, rol kapsamına göre) | `kind`: `verbal_warning`, `written_warning`, `reprimand`, `pay_cut`, `other`. `ends_on` boşsa süresiz. Açıklama sütunu seçilemez; `rpc('discipline_note', { p_id })` açar ve denetim kaydına yazar |
| `leave_entries` (`id`, `tenant_id`, `employee_id`, `kind`, `days`, `on_date`, `run_id`, `note`, `created_at`) | Okuma: `employees.leave.view` (rol kapsamına göre) ve kişinin kendi kayıtları | `kind`: `opening` (başlangıç bakiyesi), `adjust` (İK düzeltmesi), `used` (izin kullanımı, `days` negatif). Mobilde yazma yok. Bakiye için `rpc('employee_leave')` kullan, kayıtları kendin toplama. |
| `notifications` (`id`, `tenant_id`, `employee_id`, `kind`, `run_id`, `data`, `created_at`, `read_at`) | Okuma ve yalnızca `read_at` güncelleme (kendi satırları) | Ayrıntı: "Talepler, onaylar, istisnalar ve bildirimler" |
| `flow_templates` (`key`, `name`, `summary`, `policy_template_key`, `definition`, `sort`) | Okuma (tüm giriş yapmışlar) | Web paneli şablon kütüphanesi; mobil kullanmaz |
| `employee_managers` görünümü (`employee_id`, `tenant_id`, `manager_employee_id`, `source`, `location_id`) | Okuma (`employees.view`) | Bağlı yönetici ve geçerli lokasyon. `source`: `direct` (doğrudan yönetici), `position` (bağlı pozisyondaki tek kişi), `unit` (kişinin biriminin ya da üstündeki en yakın birimin yöneticisi, 2026-12-27), `top` (en üst pozisyon), `ambiguous` (bağlı pozisyon boş veya birden çok kişi). Bilinmeyen `source` değerini yönetici varsa olduğu gibi gösterin |
| `positions` (`id`, `tenant_id`, `organization_id`, `department_id`, `team_id`, `location_id`, `parent_position_id`, `name`, `headcount`) | Okuma (firmanın tüm üyeleri) | Pozisyon bir unvandır, kişiden bağımsızdır ve birden çok çalışan atanabilir. `headcount` planlanan kadro sayısıdır, `null` sınırsız demektir; aşılması engellemez. `parent_position_id` bağlı olduğu pozisyondur (yönetici zinciri); `null` en üst pozisyondur. Kişi ataması personel kartıyla gelir |

Yetki kontrolü sunucudadır (RLS ve `private.has_permission`); mobil yalnızca arayüzü gizlemek için yetkileri okur. Kullanıcının bir firmadaki yetki anahtarları tek çağrıyla alınır: `rpc('my_permissions', { p_tenant_id })` → `text[]`.

**Pakete göre açık modüller (2026-12-23):** `rpc('my_features', { p_tenant_id })` → `text[]`. Değerler: `hr_documents`, `hr_checklists`, `hr_payroll`, `hr_fields`, `hr_discipline`, `hr_special`, `flows`, `leave`, `advance`, `expense`, `announcements`, `chat`, `documents`, `assets`, `reports`. Listede olmayan modülün ekranını ve sekmesini gizleyin. Tanımadığınız değeri yok sayın. Çağrı hata verirse hiçbir şeyi gizlemeyin; denetim sunucudadır. Kapalı modülün listeleri boş döner (istisna: kişinin kendi izin bakiyesi `employee_leave` ve kendi `employee_documents` satırları dönmeye devam eder; bu bilinçlidir ve uygulama ikisini de göstermelidir, karar dokümanı §15 "Kapanan modül"), `my_permissions` o modülün anahtarlarını içermez, yeni talep listesinde o akış görünmez. Süren talepler ve onaylar tamamlanabilir: `flows` kapalı olsa da açık talebi ya da bekleyen onayı olan kişiye bu ekranları gösterin. Firmanın paketi değişince aşağıdaki kanaldan `changed` olayı gelir; `my_permissions` ile birlikte `my_features` da yeniden okunmalıdır.

**Anlık yetki değişikliği:** Firmada üye, rol, rol yetkisi veya organizasyon yapısı değişince `tenant:{tenant_id}:access` özel (private) Realtime broadcast kanalına `changed` olayı gider (yük: `{ table }`). Yalnızca firmanın üyeleri katılabilir. Mobil bu kanala katılıp olay gelince `my_permissions`'ı yeniden okumalıdır; `postgres_changes` kullanılmaz (silme olaylarında RLS uygulanmaz). Kilitli firmada (`status = 'locked'`) personelin hiçbir yetkisi yoksa ekran "Firma hesabı askıda" bilgisini gösterir.

Birden fazla `tenants` satırı dönerse firma seçim ekranı gösterilir (karar dokümanı §13).

## Giriş (PR 2.4a)

Mobil giriş **BFF üzerinden** yapılır; mobil Supabase Auth'a doğrudan şifreyle bağlanmaz. Oturum alındıktan sonra `supabase.auth.setSession({ access_token, refresh_token })` ile Supabase istemcisine verilir; yenileme Supabase istemcisindedir.

1. `POST /v1/auth/mobile/login` gövde `{ "phone": "+905321234567", "password": "...", "turnstileToken": "..." }`. İlk girişte `password` alanına SMS'le gelen 6 haneli geçici kod yazılır.
   - `200 { "session": { "access_token", "refresh_token" } }`: şifre doğru ve kişinin ayrılmamış bir personel kartı var.
   - `200 { "status": "set_password", "ticket": "<43 karakter>" }`: geçici kod doğru. Oturum verilmez; 2. adıma geçilir.
   - `401 { "error": "invalid_credentials" }`: şifre veya kod yanlış, süresi dolmuş, iptal edilmiş ya da numara kayıtlı değil (hepsi aynı cevap).
   - `403 { "error": "no_card" }`: hesap var ama personel kartı yok veya kart ayrıldı. Açılan oturum kapatılır.
   - `429 { "error": "locked", "until": "<ISO>" }`: 5 hatalı denemede 15 dakika kilit. `429 { "error": "rate_limited" }`: IP sınırı.
   - `400 { "error": "validation", "fields": {...} }`: biçim hatası veya Turnstile başarısız.
   - `503 { "error": "unavailable" }`: Supabase Auth geçici olarak cevap veremedi; deneme sayılmaz, kişi tekrar dener.
2. `POST /v1/auth/set-password` gövde `{ "ticket": "...", "password": "..." }` (bilet 10 dakika geçerli). Şifre kuralı: en az 10 karakter, büyük/küçük harf ve rakam.
   - `200 { "ok": true }`: şifre belirlendi, kod ve bilet silindi. Ardından 1. adım yeni şifreyle tekrarlanır.
   - `400 { "error": "invalid_ticket" }`: bilet yok veya süresi doldu; kodla yeniden başlanır.
   - `400 { "error": "validation", "fields": { "password": "..." } }`.
3. "Kodu tekrar gönder": `POST /v1/auth/mobile/resend-code` gövde `{ "phone", "turnstileToken" }`.
   - `200 { "ok": true }` her zaman (numaranın hesabı olsun olmasın). Kod yalnızca şifresini henüz belirlememiş hesaba SMS'le gider; eski kod geçersiz olur. Numara başına saatte en fazla 3 SMS.
   - `400` Turnstile başarısız, `503` sunucuda SMS veya Turnstile ayarı yok.
4. "Şifremi unuttum" (PR 2.4c): `POST /v1/auth/mobile/forgot-password` gövde `{ "phone", "turnstileToken" }`. Cevaplar ve sınırlar 3. adımla aynıdır (sınır iki uç arasında ortaktır).
   - Şifresi olan hesaba 30 dakika geçerli şifre yenileme kodu SMS'le gider; şifresini henüz belirlememiş hesaba ilk giriş kodu yeniden gider.
   - Kişi kodu 1. adımda `password` alanına yazar, `set_password` biletini alır ve 2. adımla yeni şifresini belirler. Eski şifre, yeni şifre belirlenene kadar çalışmaya devam eder.
5. "Şifremi değiştir" (PR 2.4d, oturum açıkken): `POST /v1/auth/change-password`, başlık `Authorization: Bearer <access_token>`, gövde `{ "currentPassword", "password", "confirm", "turnstileToken" }`.
   - `200 { "ok": true }`. Oturum açık kalır: şifre, isteği yapan kişinin kendi oturumuyla değiştirilir (Supabase Auth yönetici yoluyla değiştirmek kişinin tüm oturumlarını siler). Sunucu projesi "yakın zamanda giriş" isterse yönetici yoluna düşer ve yanıt `200 { "ok": true, "sessionEnded": true }` olur: bu durumda tüm oturumlar kapanmıştır, kişiyi "Şifreniz değişti, yeniden giriş yapın" mesajıyla giriş ekranına yönlendirin. Başka cihazlardaki oturumlar şifre değişince kapanabilir.
   - `400 { "error": "validation", "fields": { "currentPassword": "Mevcut şifre yanlış" } }`; yanlış şifre girişteki kilide sayılır (`429 { "error": "locked", "until" }`).
   - `401` oturum yok veya geçersiz.

Toplam 10 hatalı denemede kod iptal edilir; kişi "Kodu tekrar gönder" ile veya İK karttan yeni kod alır. Giriş numarası kartın cep telefonudur; şifre belirlendikten sonra kart numarası değişirse İK "Giriş numarasını güncelle" ile taşır, o zamana kadar eski numara geçerlidir. Eski `POST /v1/auth/temp-login` geriye uyumluluk için durur; yeni istemci kullanmaz.

## Kendi kartım (PR 2.4b)

Kart sahibi hiçbir rolü olmadan kendi kartını okur; ayrılmış (`left`) kart artık "kendi" sayılmaz. Firma kilitliyken (`locked`, `anonymization_ready`) kendi kart da okunamaz ve `set_my_emergency_contact` `42501` döner; ekran "Firma hesabı askıda" bilgisini gösterir.

- Okuma: `employees` ve `employee_personal` satırı (`employees.user_id = auth.uid()`), `employee_languages`, `employee_certificates` ve `avatars` alanındaki kendi fotoğrafı (`avatar_path` ile imzalı bağlantı). Disiplin, ücret, özel nitelikli veri ve diğer çalışanlar görünmez.
- **Kendi fotoğrafı (2026-12-25):** kişi yalnızca kendi kartının fotoğrafını değiştirir ve kaldırır. Dosya yolu `{tenant_id}/{employee_id}.<webp|jpg|png>`, en çok 5 MB (`image/webp`, `image/jpeg`, `image/png`).
  - Değiştirme sırası: `storage.from('avatars').upload(path, dosya, { upsert: true, contentType })`, sonra `rpc('set_my_avatar', { p_employee_id, p_path: path })`, uzantı değiştiyse en son eski dosyayı `remove([eskiYol])`.
  - Kaldırma: `rpc('set_my_avatar', { p_employee_id, p_path: null })`, sonra `remove([eskiYol])`.
  - Başkasının kartı `42501`, başka bir dosya yolu `22023`; başkasının yoluna yükleme depolamada reddedilir. Aynı yola yazıldığı için görseli önbellekten değil yeni imzalı bağlantıyla gösterin. Fotoğrafı istemcide küçültmek zorunlu değildir.
- Yabancı dil ve sertifika: kendi kartı için doğrudan `insert`, `update`, `delete` (`employee_languages`: `employee_id`, `language`, `level`; `employee_certificates`: `employee_id`, `name`, `issuer`, `expires_on`). `tenant_id` sunucuda doldurulur.
- Acil durum kişisi: yalnızca `rpc('set_my_emergency_contact', { p_employee_id, p_name, p_relation, p_phone })`. Üçü birlikte girilir; hepsi boş (`null`) gönderilirse kişi silinir. Başka kartta `42501`, eksik alanda `P0001` (Türkçe mesaj).
- Diğer alanlar (telefon dahil) mobilden değişmez; İK panelden düzenler.

## Dijital kimlik kartı (2026-12-30)

`rpc('my_id_card', { p_tenant_id })` yalnızca oturumdaki kişinin kendi kartını döner; kartı yoksa, ayrıldıysa ya da firma askıdaysa `null`. Rol ve paket koşulu yoktur.

- Alanlar: `first_name`, `last_name`, `employee_no`, `hire_date` (`YYYY-MM-DD`), `title` (boşsa pozisyon adı), `department`, `work_email`, `extension`, `mobile_phone` (E.164), `avatar_path` (`avatars` kovası), `firm_name`, `firm_phone`, `logo_path` (`logos` kovası; boşsa firma adını yazın), `accent` (firmanın belge vurgu rengi, `#RRGGBB`). Boş metin alanları `""` gelir; boş satır çizmeyin.
- QR içeriği panelle aynı vCard 3.0'dır, satırlar `\r\n` ile birleşir, değeri boş satır yazılmaz, `\ ; ,` ters bölüyle kaçırılır:
  `BEGIN:VCARD`, `VERSION:3.0`, `N:soyad;ad;;;`, `FN:ad soyad`, `ORG:firm_name`, `TITLE:title`, `EMAIL;TYPE=WORK:work_email`, `TEL;TYPE=CELL:mobile_phone`, `TEL;TYPE=WORK:firm_phone`, `NOTE:Dahili {extension}`, `END:VCARD`. Hata düzeltme seviyesi `M`.
- QR dışında veri taşımaz ve doğrulama bağlantısı yoktur. Kart verisini cihazda kalıcı saklamayın.
- **Görünüm (panelle aynı, dikey 54:86, iki yüz; kâğıt beyazı, iki temada da aynı).** Ön yüz: üstte `accent` rengi bant (yüksekliğin yaklaşık üçte biri), beyaz kutuda logo (yoksa firma adı), bandın alt kenarına binen köşeli yuvarlak fotoğraf (yoksa baş harfler), ad soyad, unvan, departman; en altta "Sicil no" ve "İşe giriş" (GG.AA.YYYY) yan yana. Arka yüz: ince `accent` çizgi, "Okutun, rehbere eklensin", QR, "Cep", "E-posta", "Santral" (`firm_phone` ve varsa `(extension)`) satırları (boş olan yazılmaz), en altta "Bu kart {firm_name} tarafından verilmiştir. Bulan kişinin firmaya ulaştırması rica olunur."
- Yüz değiştirme "Arkasını çevir" düğmesiyle; Reduce Motion açıkken döndürme animasyonu yok.

## Hesap silme (2026-12-23)

Apple uygulama içinden hesap silme ister. Üç RPC vardır, girdi almaz, oturum şarttır:

| RPC | Döner | Not |
| --- | --- | --- |
| `my_account_deletion` | `timestamptz` ya da `null` | Bekleyen talep varsa hesabın silineceği zaman |
| `request_account_deletion` | `timestamptz` | Talebi açar, silinme zamanını döner (7 gün sonra). İkinci çağrı aynı tarihi döner. Firma Sahibi ve Motivera ekibi silemez: `P0001`, Türkçe mesaj; mesajı olduğu gibi gösterin |
| `cancel_account_deletion` | yok | "Vazgeç". Talep yoksa hata vermez |

- **Yer:** "Kartım" ya da ayarlar içinde "Hesabımı sil". Bulması kolay olmalı; e-posta ya da telefonla başvuruya yönlendirmeyin.
- **Onay ekranı şunları söylemeli:** Hesap 7 gün sonra silinir, o güne kadar vazgeçilebilir. Giriş hesabı, bildirimler ve profil fotoğrafı silinir. Personel kartı ve talepler firmada, firmanın saklama süresi boyunca kalır. Hesap bütün firmalar için silinir.
- **Bekleme süresinde** uygulama normal çalışır; ana sayfada tarih ve "Vazgeç" görünür.
- **Silinince** oturum yenilenemez: `401` ya da yenileme hatasında cihazdaki veriyi silip giriş ekranına dönün. Silme bitince kişiye "hesabınız silindi" e-postası, e-postası yoksa SMS gider.

## Çevrimdışı davranış (karar 2026-12-23)

- Son görülen listeler salt okunur açılır, son güncelleme zamanı görünür.
- Yarım kalan talep cihazda taslak kalır. Bağlantı gelince kendiliğinden göndermeyin; kişi gönderir.
- Onay, oy ve evrak onayı bağlantı ister.
- Çıkışta ve hesap silinince cihazdaki veri silinir. Ücret, TCKN, IBAN ve özel nitelikli veri cihazda saklanmaz.

## Özel nitelikli veri rızası (PR 2.2a-2)

Engellilik, kan grubu ve sağlık muayenesi tarihi için firma ayarı (`tenants.special_data_enabled`) ve çalışanın açık rızası birlikte gerekir. Rıza mobilde, giriş yapmış çalışanın kendi kartı için verilir ve geri alınır:

- `rpc('give_special_consent', { p_tenant_id, p_version })`: `p_version` gösterilen rıza metninin sürümü (1–40 karakter); metin aşağıdaki `tenant_legal_texts`'ten `kind = 'special_consent'` son sürümdür. Aynı anda tek geçerli rıza olur; tekrar çağrı değişiklik yapmaz. **Sürüm davranışı (bilinen sınır, 2026-12-22):** firma yeni bir rıza metni yayınlasa bile eski sürüme verilmiş rıza geçerli kalır; `employee_consents.version` eski sürümde kalır ve yeni sürümle `give_special_consent` çağrılırsa kayıt güncellenmez. Mobil bu yüzden yeni sürüm için rıza **istememeli**. Yeni metinde yeniden rıza gerekip gerekmediği KVKK danışmanına sorulacaktır; gerekirse sunucu davranışı değişir ve bu doküman güncellenir. (Aydınlatma metni farklıdır: `accept_privacy_notice` yeni sürümü ister, yukarıya bakın.) Ayrılmış (`left`) kartta `42501 forbidden`.
- `rpc('withdraw_special_consent', { p_tenant_id })`: rızayı geri alır ve kayıtlı değerleri **kalıcı olarak siler**. Uygulama önce bunu açıkça söyleyip onay almalıdır.
- `employee_consents` (`id`, `tenant_id`, `employee_id`, `kind`, `version`, `source`, `given_at`, `withdrawn_at`): okuma, yalnızca kendi kayıtları (geçerli rıza `withdrawn_at is null`). `source`: `mobile` veya `paper` (İK'nın kaydettiği imzalı kâğıt rıza). Mobilde doğrudan yazma yok.
- Değerlerin kendisi mobile verilmez; yalnızca web panelinde yetkili İK görür. Rıza metni ve aydınlatma metni ilk mobil girişte ayrı ayrı gösterilir (karar dokümanı §17).

## Aydınlatma metni (PR 2.4e)

Metinler firmanındır (veri sorumlusu firma). Firma yetkilisi panelde yayınlar; mobil yalnızca okur ve onaylar.

- `tenant_legal_texts` (`tenant_id`, `kind`, `version`, `body`, `published_at`): okuma, ayrılmamış kartı olan firmanın metinleri. `kind`: `privacy_notice` (aydınlatma) veya `special_consent` (özel veri rıza metni). Güncel metin en büyük `version`'dır. `body` düz metindir (satır sonları korunur).
- Giriş ve firma seçiminden sonra: güncel `privacy_notice` sürümünü, kişinin `employee_consents` içindeki geçerli `privacy_notice` kaydının `version`'ıyla karşılaştır. Farklıysa veya kayıt yoksa metni tam ekran göster, kişi onaylayınca:
- `rpc('accept_privacy_notice', { p_tenant_id, p_version })`: `p_version` sayıdır (gösterilen sürüm). Güncel sürüm değilse `22023` ("Aydınlatma metninin güncel sürümü onaylanmalı."): metni yeniden yükle. Kartı olmayan veya ayrılmış kişi `42501`. Tekrar çağrı değişiklik yapmaz.
- Firma metin yayınlamadıysa (satır yok) bu adım atlanır.

## Talepler, onaylar, istisnalar ve bildirimler (Faz 2)

Akış motoru tabloları (`flows`, `flow_versions`, `flow_runs`, `flow_run_steps`, `flow_approvals`, `flow_exceptions`, `flow_run_files`, `flow_templates`) web paneli içindir; mobil bunlara **doğrudan erişmez**, yalnızca aşağıdaki RPC'leri, `notifications` tablosunu ve Storage alanlarını kullanır. Hepsi `supabase.rpc(...)` ile çağrılır, yetki ve kiracı kontrolü sunucudadır. Hata `message` alanında Türkçe gelir (doğrudan kullanıcıya gösterilebilir); `code` alanı türü söyler.

### Uçlar

| RPC | Girdi | Döner | Hata kodları |
| --- | --- | --- | --- |
| `request_flows` | `p_tenant_id` | Talep açılabilir akışlar: `flow_id`, `name`, `form`, `defaults` | — |
| `start_request` | `p_tenant_id`, `p_flow_id`, `p_input` (jsonb) | Çalışma (talep) id'si, `uuid` | `42501` yetkisiz/kartı yok, `22023` doğrulama ya da talep açılamıyor (mesajda "onaylayıcı bulunamadı" geçiyorsa metni olduğu gibi göstermeyin: "Talebinizi onaylayacak kimse bulunamadı, İK'ya başvurun" yazın), `23505` aynı talep kısa süre önce gönderildi, `53400` saatlik sınır ya da ret sonrası bekleme |
| `my_requests` | `p_tenant_id` | Kişinin son 100 talebi: `id`, `flow_name`, `status`, `outcome`, `started_at`, `ended_at`, `can_withdraw` (geri çekilebilir mi) | — |
| `withdraw_request` | `p_run_id` | Dönen değer yok. Bekleyen talebi geri çeker: talep `cancelled` olur, bekleyen onaylar, istisna teklifi ve zamanlayıcılar kapanır, bekleyen onaylayıcılara `request_withdrawn` gider | `42501` talep kendisinin değil, talebi kendisi başlatmadı ya da firma kilitli; `22023` "Bu talep zaten geri çekildi" / "Bu talep sonuçlandığı için geri çekilemez" / "İlk onay kararı verildiği için bu talep geri çekilemez"; `55P03` "Talep şu an işleniyor, birkaç saniye sonra tekrar deneyin" |
| `my_approvals` | `p_tenant_id` | Karar bekleyen onaylar: `id`, `run_id`, `flow_name`, `subject_name`, `requested_at`, `input` (form verisi; istisna gerekçesi `input.exception_reason`) | — |
| `approval_photos` | `p_tenant_id` | Bekleyen onaylarda talep sahibinin fotoğrafı: `approval_id`, `avatar_path` (`avatars` kovasından imzalı bağlantı). Yalnızca kartı görebilen (`employees.view`) onaylayıcıya satır döner; yoksa baş harf gösterin | — |
| `decide_approval` | `p_approval_id`, `p_approve` (bool), `p_comment` (en fazla 500 karakter, isteğe bağlı) | `approved`, `rejected` ya da `pending` (hepsi onaylamalı akışta diğerleri bekleniyor) | `42501` başkasının onayı, `22023` "Bu onay zaten verildi" / "Bu talep artık onay beklemiyor" / "Bu talep geri çekildi" |
| `my_exceptions` | `p_tenant_id` | Karar bekleyen istisna teklifleri: `id`, `run_id`, `flow_name`, `violations[]` (`{id, label, detail}`), `due_at` | — |
| `answer_exception` | `p_id`, `p_request` (bool), `p_reason` (5–500 karakter) | — | `42501` başkasının teklifi, `22023` gerekçe ya da durum hatası |
| `request_timeline` | `p_run_id` | Talebin geçmişi, zaman sırasıyla: `at`, `kind`, `actor_name`, `detail` | `42501` talebi eden, onaylayıcılar ve `flows.view` sahibi dışındakiler |

`status` (talep): `running`, `waiting`, `completed`, `failed`, `cancelled`. `outcome` (bitince): `approved`, `rejected`, `completed`. `cancelled` talep "Geri çekildi" olarak gösterilir. "Geri çek" düğmesi yalnızca `can_withdraw` doğruysa çıkar; kuralı uygulama hesaplamaz (ilk onay ya da ret kararına kadar; süre aşımıyla verilen otomatik karar da sayılır, onayın başkasına geçmesi sayılmaz). Hata dönerse listeyi yenileyin. `failed` talepte kullanıcıya ayrıntı gösterme, "Bir sorun oluştu, firma yetkilisine iletildi" yeterlidir.

### Talep formu

`form.fields[]` her alan için `key`, `label`, `type`, `required` (varsayılan hayır), `options` (yalnızca `list`), `show_if`, `prefill` taşır. Doğrulama sunucudadır; istemci yalnızca gizli alanları saklar ve boş alanı göndermez. `defaults`, `prefill` alanlarının kişinin kartındaki değerleridir (formu önceden doldur). `p_input` bir nesnedir, anahtarlar `key` değerleridir:

| `type` | `p_input` değeri | Not |
| --- | --- | --- |
| `text` | string | En çok 2000 karakter |
| `number`, `money` | sayı (string değil) | `money` en çok 2 ondalık, negatif olamaz; `min`/`max` sunucuda kontrol edilir (yönetmelik değerine bağlı olabilir) |
| `date` | `"YYYY-MM-DD"` | |
| `date_range` | `{ "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }` | `from` ≤ `to` |
| `list` | string, `options` içinden | |
| `person` | çalışan `id` (uuid) | Aynı firmanın ayrılmamış çalışanı |
| `file` | Storage yolu (string) | Aşağıdaki "Dosya alanı" |
| `consent` | `true` | İşaretlenmediyse alanı **hiç gönderme**; `required` ise sunucu "onaylamanız gerekir" der |
| `expense_lines` | Satır dizisi | Aşağıdaki "Masraf satırları" |

`show_if` yalnızca `{ "op": "eq" ya da "ne", "args": [{ "var": "input.<alan>" }, değer] }` biçiminde istemcide çözülür; başka bir ifade gelirse alanı göster, karar sunucudadır. Aynı talep tekrar gönderilemez (varsayılan 10 dakika), kişi başına saatte en çok 10 talep açılır; bu değerler akış başına değişebilir, hata mesajı kullanıcıya gösterilir.

### Masraf satırları (`expense_lines`)

Alan ayrıca `options` (türler), `currencies` (yoksa yalnızca `TRY`) ve `receipt_required` (yoksa `true`) taşır. `limits` sunucunundur, istemci yok sayar. Girdi 1–20 satırlık dizidir:

```json
[{ "category": "Yemek", "date": "2026-12-20", "amount": 120.5, "currency": "TRY", "file": "<yol>", "note": "isteğe bağlı, en çok 200 karakter" }]
```

`amount` sayıdır (0'dan büyük, en çok 2 ondalık). `file`, "Dosya alanı" bölümündeki gibi yüklenir; aynı yol iki satırda kullanılamaz. Hatalar `22023` ile ve satır numarasıyla gelir ("Masraflar, 2. satır: …"); mesajı kullanıcıya göster.

TL karşılığını önceden göstermek için `rpc('exchange_rate', { p_currency, p_day })`: en çok bir satır, `rate` (1 birimin TL değeri) ve `rate_date` (kullanılan bülten günü). Boş dönerse o tarih için kur yoktur ve talep de reddedilir. Asıl tutarı sunucu hesaplar.

`my_approvals` içindeki `input` değeri hesaplanmış biçimdedir: `{ "items": [{ category, date, amount, currency, rate, rate_date, total, over, file, note }], "total", "over", "first_date", "last_date" }`. `total` TL'dir; satırdaki `over` tür limitinin aşıldığını, üstteki `over` aşan satır sayısını verir. `file` ve `note` yoksa anahtar da yoktur.

Uygulama bu tipi tanımıyorsa formu açma, "Bu talep web panelinden açılabilir" gibi bir mesaj göster.

### Dosya alanı (`file`)

1. Dosya PDF, JPEG, PNG ya da WebP olmalı, en fazla 10 MB (istemcide de kontrol et).
2. Yol: `{tenant_id}/{kendi_employee_id}/{uuid}.{pdf|jpg|png|webp}` (`uuid` yeni üretilir, uzantı türe göre). Başka kişinin klasörüne yükleme reddedilir.
3. `supabase.storage.from('request-files').upload(yol, dosya, { contentType })`, ardından `p_input[key] = yol`.
4. Sunucu dosyanın var olduğunu ve çağıranın olduğunu doğrular (yoksa `22023` "dosya bulunamadı, yeniden yükleyin"). Talep başlayınca dosya talebe bağlanır ve silinemez; talep hiç gönderilmezse dosya sahipsiz kalabilir (temizlik sonra gelecek).
5. Açmak için `createSignedUrl(yol, 120)`: yalnızca talep eden, talebin onaylayıcıları ve web panelde `flows.view` sahipleri açabilir. `my_approvals.input` içinde dosya alanı bu yolu taşır; onay ekranı "Dosyayı aç" düğmesine çevirmeli.

### Talep geçmişi

`rpc('request_timeline', { p_run_id })` talebin yolunu zaman sırasıyla döner; metni istemci üretir (web paneli `apps/panel/src/pages/request-timeline.ts` ile aynı cümleleri kullanır). `kind` değerleri ve `detail`:

| `kind` | Anlamı | `actor_name` / `detail` |
| --- | --- | --- |
| `started` | Talep gönderildi | talep eden |
| `rules_passed`, `rules_failed` | Yönetmelik şartları kontrol edildi | `detail.violations[]` = `{id, label, detail}` ve biliniyorsa `rule_code`, `policy_version`, `policy_id` (2026-12-25, bkz. "Yönetmelikler") |
| `exception_offered`, `exception_requested`, `exception_declined`, `exception_expired` | İstisna süreci | `detail.due_at` (teklifte) |
| `approval_requested` | Onay bekleniyor | onaylayıcı adı, `detail.level` |
| `approval_approved`, `approval_rejected`, `approval_escalated` | Onaylayıcının kararı ya da süre aşımı | onaylayıcı adı, `detail.auto` (süre dolunca sistem karar verdiyse `true`) |
| `task_assigned`, `task_done` | Akışta görev ya da bilgi isteği verildi / yanıtlandı (2026-12-25) | kişinin adı, `detail.title` |
| `finished` | Talep bitti ya da geri çekildi | `detail.status`, `detail.outcome`. Geri çekmede `detail.status = 'cancelled'`, `outcome` boş: "Talep geri çekildi" |

Onay yorumları geçmişte yoktur (yalnızca onaylayıcılar ve `flows.view` sahipleri görür, karar §8.2); form değerleri ve ücret bilgisi de yer almaz.

### Akış görevleri ve istenen bilgiler (2026-12-25)

Akış bir kişiye görev verebilir ya da bilgi isteyebilir. Paneli olmayan çalışan yalnızca mobilden yanıtlayabilir; yanıtlanmayan görev süre dolunca üst yöneticiye geçer.

- `rpc('my_tasks', { p_tenant_id })` → `id, run_id, kind ('task' | 'ask'), title, note, fields[], flow_name, subject_name, created_at, due_at`. `flow_name` ve `run_id`, kişinin göremediği akışta `null` gelir; `subject_name` kişinin kendisi ise `null`.
- `fields[]` = `{key, label, type: 'text' | 'number' | 'date' | 'bool', required}`; `task` türünde boştur.
- `rpc('complete_task', { p_task_id, p_answer })`: `p_answer` = `{key: değer}` (`text` en çok 1000 karakter, `number` sayı, `date` `YYYY-MM-DD`, `bool` mantıksal). `22023`: görev artık açık değil ya da yanıt geçersiz (mesaj Türkçedir, gösterilebilir); `42501`: görev başkasının.
- Bildirimler: `task_assigned`, `task_reminder`; uygulama içinde `data.task_id`, `data.title`; push `data` alanında `taskId` (kontrol listesi görevindekiyle aynı ad: `kind`'a göre ayırın). Push konusu `tasks`, push metninde başlık yoktur.
- `my_waiting` cevabına `flow_tasks` sayısı eklendi.

### Akışın ürettiği belgeler (2026-12-25)

Akış bir PDF üretince çalışanın `employee_documents` listesine `kind: "Belge"` satırı eklenir ve mevcut yolla (`documents` alanı, `createSignedUrl`) açılır. `created_by` boştur. Yeni uç ya da bildirim türü yok; zorunlu mobil iş yok. Webhook adımının mobil sözleşmeye etkisi yoktur.

### Devamsızlık (2026-12-25)

İK'nın elle işlediği kayıtlar `absences` tablosundadır: `id`, `employee_id`, `kind` (`no_show` gelmedi, `late` geç geldi, `left_early` erken çıktı), `on_date`, `ends_on`. Kişi yalnızca kendi kayıtlarını okur, yazma yoktur. Ekran zorunlu değildir. Geriye uyumlu.

2026-12-27: yeni sütunlar `at_time` (geç gelmede geliş, erken çıkmada çıkış saati), `minutes` (vardiyaya göre kaçırılan dakika) ve `days` (`no_show` için iş günü sayısı). Eski kayıtlarda `at_time` ve `minutes` boştur.

### Eğitim ve sertifika (2026-12-25)

`my_features` yeni değer `training`. Kişinin kayıtları `training_records` (`training_id`, `completed_on`, `expires_on`; süresizse `null`), adları `trainings` (`id`, `name`, `valid_months`) tablosundadır; yalnızca okuma. Yeni `notifications.kind`: `training_expiring` (`data: {title, expired, own, subject_name}`; `own: true` kişinin kendi sertifikası), push tercihi `documents` grubunda. Geriye uyumlu.

### Çalışan anketi (2026-12-25, çok soruluk 2026-12-27)

`my_features` değeri `survey`. Yanıtın adla saklanmadığını ekranda yazın; yanıtı cihazda saklamayın.

- `rpc('my_survey_forms', { p_tenant_id })` → yanıt bekleyen bütün anketler: `id`, `title`, `opened_on`, `closes_on` (`null` olabilir), `questions`.
- `questions`: 1-10 öğe, `{ id, kind, text, options? }`. `kind`: `enps` (0-10), `scale` (1-5), `choice` (`options` içinden biri), `text` (isteğe bağlı, en çok 1000 karakter). Metinleri firma yazar; çevirmeyin.
- `rpc('answer_survey_form', { p_id, p_answers: { q1: 9, q2: 4, q3: "Servis", q4: "…" } })`. `text` dışındaki her soru zorunludur. İkinci yanıt `42501`; eksik ya da geçersiz yanıt `P0001` ve Türkçe mesaj.
- Eski `my_surveys` ve `answer_survey(p_id, p_score, p_comment)` değişmedi, ama yalnızca tek soruluk tavsiye anketini (puan + yorum) döner ve yanıtlar. Yeni ekran `my_survey_forms` kullanmalı.
- Bildirim türleri: `survey_open` ve `survey_reminder` (yanıtlamayana, anket başına günde en çok bir), `data: { title, survey_id }`, push tercihi `tasks` grubunda.

### Performans (2026-12-25, kurallar 2026-12-28)

`my_features` yeni değerler `performance` ve `api` (`api` yalnızca web panel; mobilde ekranı yok). Ekran zorunlu değil; tüm değişiklikler geriye uyumlu.

- `perf_periods(p_tenant_id)`: `id, name, stage (goals|review|calibration|shared), goal_weight, goals_due, review_due, calibration_due, use_peers, use_calibration`. Tarihler boş olabilir.
- `perf_people(p_period_id)`: `employee_id, full_name, role (self|manager|peer|hr), done, score`. `score` yalnızca kalibrasyon/paylaşımda ve görme hakkı olana gelir; eksik veride boştur ("puan yok" deyin, 0 göstermeyin).
- `perf_view(p_period_id, p_employee_id)`: yalnızca kişinin görebileceği alanlar. Yeni alanlar: `exempt` (hedeften muaf), `manager_name`, `acknowledged_on`, `plan` (en çok 3 metin: 30, 60, 90. gün; yalnızca paylaşımda), `history` (`[{name, score}]`).
- `perf_save_goals`, `perf_submit` (`p_kind` = rol, `p_scores` = `{hedef veya yetkinlik id: 1..5}`; her hedef ve yetkinlik zorunlu). Aşama geri alınıp hedefler değişirse aynı değerlendirme eksik puanlarla yeniden gönderilir.
- `perf_ack(p_period_id)`: çalışan paylaşılan sonucunu "okudum" diye işaretler (tekrar çağrı tarihi değiştirmez).
- `perf_save_plan(p_period_id, p_employee_id, p_plan)`: değerlendirici ya da yetkili, paylaşımdan sonra.
- Aşama artık değerlendirme ve kalibrasyondan bir adım geri gidebilir; ekran `stage` değerine göre çizilmeli, ileri gittiğini varsaymamalı.
- Bildirimler: `performance_stage` (`data: {title, stage}`) ve yeni `performance_reminder` (`data: {title, period_id}`, metin "Performans döneminde sizi bekleyen iş var: {title}"). İkisinin push tercihi `tasks` grubunda.

### Yıllık izin bakiyesi

`rpc('employee_leave', { p_employee_id })` kişinin izin durumunu tek satır döner (kendi kartı ya da `employees.leave.view` yetkisi; aksi `42501`): `balance` (kalan gün), `accrued` (hak edilen), `adjusted` (başlangıç ve düzeltmeler), `used` (kullanılan), `annual_days` (bir sonraki yıl dönümünde kazanılacak gün), `next_accrual_on`, `hire_date`. Gün sayıları ondalıklı olabilir (yarım gün: 0,5). `hire_date` boşsa hakediş hesaplanmaz, `accrued` 0 gelir; uygulama "işe giriş tarihi girilmemiş" demeli. Hesap kuralı: karar dokümanı §10. İzin talebi `request_flows` içinde "Yıllık izin talebi" akışıyla gelir (firma şablonu kopyalayıp yayınladıysa): form alanları `tarih` (`date_range`, `{from, to}`), `sure` (`list`: `"Tam gün"` ya da `"Yarım gün"`) ve isteğe bağlı `aciklama`. Yarım gün tek bir tarih ister. Sunucu doğrular, kural ihlalinde talep reddedilir (`my_requests` → Reddedildi; nedeni `request_timeline` içindeki `rules_failed` olayının `violations` listesinde: "Kalan izin yeterli", "Seçilen tarihlerde iş günü var" gibi). Gün sayımı ve bakiye sunucudadır; mobil yalnızca önizleme için `employee_leave` bakiyesini gösterebilir. Onaylanınca `leave_entries` içine `used` satırı düşer ve `employee_leave.balance` azalır. Kayıt geçmişi için `leave_entries` okunur (yukarıdaki tablo).

### Avanslarım (2026-12-25)

Onaylanan maaş avansı `advances` tablosuna düşer; çalışan yalnızca kendi satırlarını okur (RLS), yazamaz: `from('advances').select('id, amount, installments, status, payable_from, paid_on, created_at')`. `status`: `approved` (ödeme bekliyor), `paid` (kesiliyor), `closed` (kapandı), `cancelled` (iptal). Taksitler `from('advance_installments').select('advance_id, seq, month, amount, deducted_on')`; `month` ayın ilk günüdür, `deducted_on` doluysa kesilmiştir. (2026-12-27) Taksit ertelenebilir ya da kısmen kesilip kalanı yeni satıra ayrılabilir: satır sayısı `advances.installments` değerini aşabilir, aynı ayda iki satır olabilir. Toplam değişmez. Yeni alanlar (isteğe bağlı okunur): `original_month`, `moved_reason`, `deducted_period`, `deducted_source` (`manual` | `payroll`). Ödeme işaretlenince `kind: 'advance_paid'` bildirimi gelir (`data` içinde tutar yoktur; metin "Avansınız ödendi olarak işaretlendi", push grubu `requests`). Maaş avansı formunda `taksit` alanı artık isteğe bağlıdır ("boş bırakılırsa tek seferde") ve firma tek sefer uyguluyorsa formda hiç gelmez; uygulama formu `request_flows` yanıtından çizdiği için ayrı iş gerekmez. Yeni ekran isteğe bağlıdır; bildirim metni eklenmelidir.

**Seyahat avansı (2026-12-25):** `advances` satırında `kind` (`salary` | `travel`), `return_on`, `converted_on` alanları var. `travel` ve `paid` kayıt "kapatılacak" demektir; kapatma satırları `from('advance_settlements').select('advance_id, amount, claimed, run_id, created_at')`. Çalışan kapatmak için mevcut masraf talebini açar, avansa sayma işini yetkili panelde yapar. Yeni bildirim türleri `advance_reminder` ve `advance_converted` (`data.team`: true ise alan kişi yönetici ya da yetkilidir), push grubu `requests`. "İş / seyahat avansı" talebi mevcut form çizimiyle açılır.

**Acil durum avansı (2026-12-25):** Talep mevcut form çizimiyle açılır. Belge forma dosya olarak eklenmez; ayrı RPC'ler:

- `advance_document_state(p_run_id)`: acil durum talebi değilse `null`. `{run_id, tenant_id, status: waiting|uploaded|seen, due_on, own, can_upload, consent: {version, body, given} | null, documents: [{id, mime, size, created_at}]}`.
- `add_advance_document(p_run_id, p_mime, p_content, p_consent_version)`: `p_content` base64 (veri öneki olmadan), PDF/JPG/PNG/WEBP, en çok 5 MB ve talep başına 3 dosya. Rıza yoksa `consent.body` gösterilip onay alınır ve `consent.version` gönderilir.
- `open_advance_document(p_id)` → `{mime, content}`; `remove_advance_document(p_id)`; `withdraw_advance_consent(p_tenant_id)` (belgeleri siler). `can_delete` true ise silme düğmesi gösterilir. `employee_consents.source` `online` olabilir.
- Hata metni `22023` ve `55000` kodlarında kullanıcıya gösterilebilir. Dosyayı cihazda kalıcı saklamayın, loglamayın.
- `advances.kind` artık `emergency` de olabilir; `doc_due_on`, `doc_seen_at` alanları var. Yeni bildirim türü `advance_document` (`data.team`, `data.due_on`), push grubu `requests`.
- `employee_consents.kind` artık `advance_documents`, `tenant_legal_texts.kind` artık `advance_consent` de olabilir; mevcut `special_data` rızası bunu kapsamaz.

### Süreçler: görevlerim (2026-12-22)

- `rpc('my_checklist_tasks', {p_tenant_id})`: bana düşen açık görevler: `id, title, due_on, kind ('onboarding'|'offboarding'), person_name, overdue, shared, comments, run_id, owner_name, employee_id` (`comments`: yorum sayısı; `employee_id`: süreci yürüyen kişi). **2026-12-27:** görev sahibi organizasyondan gelir. `shared: true` artık "İK ortak görevi" demek değildir: `owner_name` doluysa o birimin ya da pozisyonun ortak görevidir ("{owner_name} ortak görevi", biri tamamlar), boşsa süreç yetkililerinindir ("Süreç yetkilileri ortak görevi"). Birim görevi alt birimlerdeki kişilere de görünür; birimden ayrılan artık görmez.
- `rpc('complete_checklist_task', {p_task_id, p_done})`: görevi işaretler ya da geri alır (`42501`: görev sizin değil; `22023`: kendiliğinden izlenen madde ya da kapalı liste).
- Görev yorumları: `rpc('checklist_comments_of', {p_task_id})` → `id, author_name (null olabilir), body, created_at, mine, removable, author_employee_id (null olabilir; avatar için)`, eskiden yeniye; çağrı o görevin yorum bildirimini okundu yapar. `rpc('add_checklist_comment', {p_task_id, p_body})` (1–1000 karakter), `rpc('remove_checklist_comment', {p_comment_id})` (`removable` ise). Hatalar: `42501` görev artık sizin değil, `22023` boş/uzun yorum ya da kapalı liste. Yazma alanında "Süreç yetkilileri ve görevin sorumluları görür" notunu gösterin.
- Yorum bildirimi: `kind: 'checklist_comment'`, `data: {title: 'Yeni yorum', run_id, task_id}`; push başlığı "Bir süreç görevine yorum yazıldı", push `data` alanında görev kimliği `taskId` adıyla gelir. `task_id` Görevlerim listesindeyse o görevin yorumlarını açın, değilse Görevlerim ekranını.
- Bildirim `kind: 'checklist_task'`, `data: {title: 'N görev', run_id}`; push başlığı "Size yeni görev atandı", gövde "N görev". Dokunulunca Görevlerim ekranını açın. Liste kapanınca bildirim okundu olur.
- Geciken görev: `kind: 'checklist_overdue'`, `data: {title: 'N görev'}` (kişinin bütün geciken görevleri; `run_id` yok); push başlığı "Geciken görevleriniz var". Görevlerim ekranını açın.
- Süreç yetkilisi başlamış listeye görev ekleyebilir, görevi devredebilir ya da silebilir: açık görev listeden kaybolabilir (`complete_checklist_task` o zaman `42501` döner, listeyi yenileyin). Yeni sorumluya `checklist_task` bildirimi `title: '1 görev'` ile gider.
- Liste, personel kartı eklenince ya da ayrılış girilince kendiliğinden de başlayabilir (firma ayarı); bildirim aynıdır. Biri ayrılınca bitmemiş görevleri süreç yetkililerine geçer: onlara giden `checklist_task` bildiriminde `run_id` olmayabilir, Görevlerim ekranını açın.
- Listeleri hazırlama, başlatma, düzenleme ve izleme yalnızca web panelindedir.

## Evrak (2026-12-22)

- `rpc('my_documents', {p_tenant_id})`: kişiye gösterilen etkin evraklar (tüm firma ya da kişinin bölümü, lokasyonu veya kendisi seçilmişse): `id, title, category, description, requires_ack, valid_until, version, file_path, file_name, size_bytes, updated_at, acked_at, note`. `note` (2026-12-27): güncel sürümde neyin değiştiği; boş olabilir, doluysa ve `version` > 1 ise "Bu sürümde değişen: …" diye gösterin. Onay isteyen ve `acked_at` boş olanlar önde gelir. Hesabı olmayan ya da ayrılmış kişide `42501`.
- Dosya: özel `library` Storage alanı, `supabase.storage.from('library').createSignedUrl(file_path, 120)` (kişinin kendi oturumuyla; yalnızca kendi firmasının dosyası okunur). Yalnızca PDF.
- `rpc('ack_document', {p_document_id, p_version})`: sürümü "okudum, onayladım" diye kaydeder (tekrar çağrı zararsız). **`p_version` (2026-12-23):** kişinin açıp okuduğu sürümü, yani `my_documents` cevabındaki `version` değerini gönderin. Arada yeni sürüm yayınlandıysa onay kaydedilmez ve `55000` döner: `my_documents` listesini yenileyin ve "Bu evrakın yeni sürümü yayınlandı. Yeni sürümü okuyup onaylayın." deyin. `p_version` göndermeyen eski uygulama çalışmaya devam eder ama onayı o anki güncel sürüme yazılır; bu yüzden göndermeniz gerekir. Onay istemeyen ya da arşivdeki evrakta hata. İlgili `document_ack` bildirimi okundu olur.
- Bildirim `kind: 'document_ack'`, `data: {title, document_id, version}`; push başlığı "Okumanız gereken evrak", gövde evrak başlığı. Dokunulunca Evrak ekranını açın. Bildirim metni: "Okumanız gereken evrak: {title}".
- Hatırlatma (2026-12-27'den beri yönetici panelden elle de gönderir, evrak başına günde en çok bir kez): onay vermeyene `kind: 'document_reminder'` (`data: {title, document_id, version}`, push "Okumanız gereken evrak (hatırlatma)"); `ack_document` hatırlatma bildirimini de okundu yapar. Yönetici için `kind: 'document_expiring'` (`data: {title, document_id, expired}`), Evrak ekranına açılır.
- Yönetim (yazma, yükleme, sürüm, arşiv, rapor) yalnızca web panelindedir. Panelin editöründe yazılan evrak da mobile PDF olarak gelir.

## Zimmet (2026-12-22)

- `rpc('my_assets', {p_tenant_id})`: üzerimdeki açık zimmetler: `assignment_id, asset_id, tag, name, category, serial_no, assigned_at, confirmed_at, note`. Liste ekranı: ad, zimmet numarası, seri no, veriliş tarihi; `confirmed_at` boşsa "Teslim aldım" düğmesi.
- `rpc('confirm_asset', {p_assignment_id})`: dijital teslim onayı; yalnızca zimmetin sahibi çağırabilir (`42501` değilse), iade edilmiş zimmette `22023`. Onay, ilgili `asset_assigned` bildirimini de okundu yapar.
- Bildirim `kind: 'asset_assigned'`, `data: {title: <kalem adı>, assignment_id}`; push başlığı "Size zimmet verildi", gövde kalem adı. Dokunulunca Zimmet ekranını açın. Bildirimler ekranı metni: "Size zimmet verildi: {title}".
- Yönetici işlemleri (kalem ekleme, zimmet verme, iade) yalnızca web panelindedir.
- Zimmet ekranı yenilemesi (2026-12-27): mobil çağrılar (`my_assets`, `confirm_asset`) değişmedi. Panelden birden çok eşya tek seferde verildiğinde kişiye eşya başına bir `asset_assigned` bildirimi gelir. `employee_assets` yanıtının sonuna `return_condition` (`ok` / `damaged` / `missing` ya da boş) eklendi; geriye uyumlu.

## Yönetmelikler (2026-12-25)

Firmanın aktif çalışanı `policies.view` yetkisi olmadan yalnızca **yayındaki** sürümü okur. Taslak ve eski sürümler, firmanın çalışana kapattığı yönetmelikler ve `flows` modülü olmayan paketteki yönetmelikler görünmez. Tablolara doğrudan erişim yoktur, yalnızca aşağıdaki uçlar kullanılır.

- `rpc('my_policies', { p_tenant_id })`: `policy_id`, `name`, `version`, `published_at`, `require_ack`, `acked_at`. Onay bekleyenler (`require_ack` doğru, `acked_at` boş) önde gelir. `acked_at` yalnızca yayındaki sürüm içindir. Bu firmada aktif kartı olmayan `42501` alır.
- `rpc('open_policy', { p_policy_id })`: tek nesne; liste alanları, `body` (Markdown: `##` başlık, `-` madde, `1.` numaralı madde, `**kalın**`) ve `rules[]`: `code`, `label`, `topic`, `sentence`, `help`, `type`, `value`, `unit`, `option_labels`, `sort`. Kurallar sıralı gelir. `value`, çalışanın organizasyonuna özel değer varsa odur. `sentence` içindeki `{value}` yerine değer yazılır. `type = 'role'` için `value` rolün adıdır (rol silinmişse `null`). `option_labels` seçim değerlerinin Türkçe karşılığıdır (yoksa değeri olduğu gibi gösterin). Çağrı, yönetmeliğin bildirimini okundu yapar. Göremeyeceği yönetmelikte `42501`.
- `rpc('ack_policy', { p_policy_id, p_version })`: "Okudum, onayladım". `p_version`, kişinin açıp okuduğu sürümdür (`open_policy` cevabındaki `version`). Arada yeni sürüm yayınlandıysa ya da sürüm gönderilmezse `55000`: yönetmeliği yeniden açıp yeni sürümü gösterin. `require_ack` yanlışsa `22023`. Tekrar çağrı zararsızdır.
- Bildirim `kind: 'policy_published'`, `data: {title, policy_id, version}`; yeni sürüm yayınlanınca bütün aktif çalışanlara gider (yönetmelik çalışana kapalıysa gitmez). Push başlığı "Yönetmelik yayınlandı", gövde yönetmeliğin adı; push `data` alanında `policyId` ve `tenantId` vardır. Dokununca `open_policy(policyId)` açılır. Bildirimler ekranı metni: "Yönetmelik yayınlandı: {title}".
- Onay hatırlatması (2026-12-26): `kind: 'policy_reminder'`, `data: {title, policy_id, version}`; yetkili elle ya da otomatik (3 günde bir, sürüm başına en fazla 3 kez) yalnızca onaylamayanlara gönderir. Push başlığı "Onayınızı bekleyen bir yönetmelik var", gövde yönetmeliğin adı; push `data` alanında `policyId` vardır. Dokununca `open_policy(policyId)` açılır. **Açmak hatırlatmayı okundu yapmaz, `ack_policy` yapar.** Bildirimler ekranı metni: "Yönetmelik onayınız bekleniyor: {title}".
- `kind: 'policy_review'`, `data: {title, policy_id, review_date}`: yalnızca `policies.manage` yetkililerine, gözden geçirme tarihine 30 gün kala bir kez. Push "Yönetmeliği gözden geçirme zamanı". Metin: "Yönetmeliği gözden geçirme zamanı: {title}". Yönetmelik çalışana kapalı olabilir: bu türde `open_policy` çağırmayın (`42501` döner), gözden geçirme web panelinde yapılır.
- **Ret nedeninden kurala geçiş:** `request_timeline` içindeki `detail.violations[]` kaydında, biliniyorsa `rule_code` (`open_policy` cevabındaki `rules[].code`), `policy_version` (talebin değerlendirildiği sürüm) ve `policy_id` vardır. Alanlar bilinmiyorsa hiç gelmez: kural bir yönetmelik değerine bakmıyorsa ya da birden çok değere bakıyorsa üçü de, yönetmelik çalışana kapalıysa yalnızca `policy_id` yoktur. `policy_id` varsa ama `policy_version`, `open_policy` cevabındaki `version` değerinden farklıysa "Talebiniz sürüm {policy_version} ile değerlendirildi, şu an sürüm {version} yayında" notunu gösterin; eski sürümün metni verilmez. Eski taleplerde de çalışır.

**Masraf satırında KDV (2026-12-25):** `expense_lines` satırı isteğe bağlı `vat` (sayı, satır tutarından küçük, en çok 2 hane, satırın para biriminde) alır; saklanan satırda da döner. Göndermeyen sürümler etkilenmez.

**Bildirim `quota_over` (2026-12-25):** yalnızca firma sahibine, `data: { items }`; push gitmez. Metin: "Paket sınırı aşıldı: {items}".

## Duyurular

Firma duyurusu (yayınla + okundu onayı). Tümü RPC; tablolara doğrudan erişim yok (yönetici dışında).

- `rpc('my_announcements', { p_tenant_id })` → benim duyurularım (yayında olanlar, yeniden eskiye, en çok 100): `id`, `title`, `published_at`, `require_ack`, `kind`, `read_at`, `acked_at`. Metin yok.
- **Sonradan katılanlar (2026-12-25):** liste, yayındaki ve kişinin bugün hedef kitlesine uyduğu eski duyuruları da döner (işe yeni giren, bölüm ya da lokasyon değiştiren, deneme için eklenen personel). `open_announcement`, `ack_announcement` ve anket aynı şekilde çalışır. Bu duyurular için bildirim, push ve hatırlatma gitmez. Arşivlenen duyuru ve onun anketi kapalıdır. Yanıt alanları değişmedi.
- `rpc('open_announcement', { p_id })` → tek satır: liste alanları + `body`. Çağrı duyuruyu okundu yapar (`read_at`) ve ilgili bildirimi okundu işaretler. Alıcı değilsen `42501`.
- `rpc('ack_announcement', { p_id })` → "Okudum, anladım". Yalnızca `require_ack = true` duyurularda; değilse `42501`. Tekrar çağrı zararsızdır.
- **Ayrıntı (2026-12-27):** `rpc('announcement_details', { p_id })` → `{ audience, signed, publisher, files, links }`. `open_announcement` sonrası çağırın. Alıcı değilsen `42501`.
  - `publisher`: `null` ya da `{ name, job, department }`. `signed = 'department'` ise `name` ve `job` `null`dur, yalnızca bölüm adını gösterin. `publisher` `null` ise satırı gizleyin.
  - `files`: en çok 5 `{ path, name, size }`. `storage.from('announcement-files').createSignedUrl(path, 60)` ile açın (PDF, görsel, Word, Excel; en çok 10 MB).
  - `links`: en çok 8 `{ kind, id, title }`; yalnızca kişinin açabildiği kayıtlar döner. `kind` ve `id`: `document` (evrak kimliği), `policy` (`open_policy` / `ack_policy` ile), `survey` (anket kimliği), `training` (eğitim kimliği), `request` (`request_flows` satırındaki `flow_id`: o talep formunu açın). Ekranı olmayan türü gizleyin.
- `announcement_file` (eski) çalışır; yalnızca ilk dosyayı döner. Yeni sürümler `announcement_details` kullansın.
- **Sabitleme (2026-12-27):** `my_announcements` satırında `pinned` vardır; sabitlenenler zaten en üstte sıralı gelir, listede iğne simgesiyle gösterin.
- Bildirim: `kind = 'chat_mention'`, `data: { conversation, from }` (sohbette biri kişinin adını andı); push gitmez, metin "{from} sizden bahsetti". Mobil sohbet yokken satırı yalnızca listeleyin.
- Bildirim: `notifications.kind = 'announcement'`, `data: { title, announcement_id }`. Push başlığı "Yeni duyuru", gövdesi duyuru başlığıdır; `data.kind = 'announcement'` gelir, `runId` null'dır. Dokununca duyuru listesi/ilgili duyuru açılmalı (`announcement_id` bildirim satırındadır).
- **Tür ve kapak:** her duyurunun `kind` alanı vardır; kapak türden otomatik seçilir. Değerler: `general` (Genel / Şirket İçi), `hr` (İnsan Kaynakları), `operations` (Operasyon), `policy` (Politika ve Prosedür), `urgent` (Acil / Önemli), `training` (Eğitim), `event` (Etkinlik), `birthday` (Doğum Günü), `hire` (Aramıza Yeni Katılan), `anniversary` (Çalışma Yıl Dönümü). Bilinmeyen değerde `general` kapağı gösterin. Görseller bu depoda `brand/announcement-covers/` altındadır (`svg/motivera-kapak-<kind>.svg`, `jpg/motivera-kapak-<kind>.jpg`, eşleşme `covers.json`): mobil uygulamaya paketleyin. Oran 16:9 (1600x900), görselde yazı yoktur (başlığı uygulama yazar), ana simge ortadaki 900x900 karededir (1:1 ve 4:3 orta kırpmada korunur). Germeyin: React Native `react-native-svg` ile `preserveAspectRatio="xMidYMid slice"`, `aspectRatio: 16/9`. SVG desteklenmeyen yerde (anlık bildirim görseli) JPG kullanın.
- **Anket (2026-12-22):** duyuruda tek soruluk anket olabilir. `open_announcement` çağrısından sonra `rpc('announcement_poll', { p_id })` çağırın; `null` dönerse anket yoktur. Alanlar: `question`, `options` (metin dizisi), `multiple`, `anonymous`, `can_vote`, `voted`, `my_choices` (gizli oylamada hep `null`), `voters` ve `counts` (oy vermeden önce `null`; gizli oylamada 3 oydan önce `counts` `null`).
  - `can_vote` doğruysa seçenekleri gösterin (`multiple` ise çoklu seçim) ve `rpc('vote_announcement', { p_id, p_choices })` çağırın; `p_choices` seçeneklerin sıra numaralarıdır ve **1'den başlar**. Oy değiştirilemez; ikinci oy ve geçersiz seçim `22023`, alıcı olmayan `42501` alır. Oydan sonra `announcement_poll` yeniden okunur ve sonuçlar gösterilir.
  - Oy düğmesinin üstünde mutlaka yazın: `anonymous` ise "Gizli oylama: seçiminiz adınızla birlikte saklanmaz.", değilse "İsimli oylama: duyuru yöneticileri neyi seçtiğinizi görür."
- **Zamanlı yayın ve hatırlatma (2026-12-22):** Zamanlanmış duyuru (`status = 'scheduled'`) alıcılara görünmez; yayın anında normal duyuru gibi düşer (`my_announcements`, bildirim `announcement`). Mobil için yeni olan tek şey hatırlatmadır: okumayan (okundu onayı isteniyorsa onaylamayan) alıcılara `kind: 'announcement_reminder'`, `data: {title, announcement_id}` bildirimi ve push gider (push başlığı "Duyuru hatırlatması", gövde duyuru başlığı; `data.announcementId` dolu). Dokunulunca duyuruyu açın; açılınca hatırlatma bildirimi de okundu olur. Bildirimler ekranı metni: "Duyuru hatırlatması: {title}".
- **Liste özeti ve push hedefi (2026-12-22):** `my_announcements` artık `summary` döner (gövdenin ilk 140 karakteri, Markdown işaretleri temizlenmiş düz metin); listede önizleme için bunu kullanın, `open_announcement` çağırmayın (okundu yapar). Duyuru push'unun `data` alanında `announcementId` vardır; dokunulunca doğrudan o duyuruyu açın (liste değil). Kutlama push'unda `celebration` vardır.
- **Otomatik kutlamalar (2026-12-22):** doğum günü, aramıza yeni katılan ve çalışma yıl dönümü artık duyuru olarak yazılmaz (`save_announcement` bu üç `kind` değerini reddeder; eski kayıtlar durur). Sistem personel kartlarından kendisi üretir.
  - `rpc('celebrations', {p_tenant_id})` bugünün (İstanbul tarihi) listesini döner: `employee_id, kind (birthday|hire|anniversary), first_name, last_name, avatar_path, position_name, department_name, years, on_date, congratulated, congratulation_count`. Her gün değişir; ana ekranda "Bugün" bölümü olarak gösterin, liste boşsa bölümü gizleyin. Doğum yılı hiçbir yerde dönmez. 29 Şubat doğumlular ortak yıllarda 28 Şubat'ta çıkar. Yeni katılan, işe giriş tarihinden sonraki 7 gün (ilk gün dahil) görünür. Yıl dönümü 1. yıldan başlar, `years` yıl sayısıdır.
  - Avatar: `avatar_path` doluysa `avatars` bucket'ından imzalı adresle (`createSignedUrl`) okuyun; bugün kutlanan kişinin fotoğrafını firmadaki herkes okuyabilir. Yoksa ad ve soyadın baş harfleri (renk kişi kimliğinden seçilir, panelle aynı). Kart: avatar, ad soyad, bilgi satırı (doğum günü / aramıza katıldı / N. yıl dönümü) ve görev adı.
  - Push: firma hangi türlerde bildirim gitsin diye seçer (varsayılan kapalı). Seçilen tür için her gün 09:00'dan sonra, kutlanan kişiler hariç firmadaki herkese tek bildirim düşer: `kind: 'celebration'`, `data: {celebration: 'birthday'|'hire'|'anniversary', count}`. Metinde isim yoktur ("Bugün doğum günü olan çalışma arkadaşlarınız var"). Dokunulunca ana ekrandaki "Bugün" bölümüne gidin. Bildirim seçilmeyen türlerde gitmez ama liste yine görünür.
  - **Tebrik gönderme (2026-12-24):** `rpc('congratulate', { p_tenant_id, p_employee_id, p_kind, p_message })`, dönen değer yok. Serbest metin yoktur, `p_message` sabit anahtardır ve türe göre seçilir:

    | `p_kind` | Kullanılabilen `p_message` |
    | --- | --- |
    | `birthday` | `happy_birthday` (İyi ki doğdun), `congrats` (Tebrikler), `best_wishes` (En iyi dileklerimle) |
    | `anniversary` | `congrats`, `best_wishes` |
    | `hire` | `welcome` (Aramıza hoş geldin), `best_wishes` |

    Hatalar: `42501` bu firmanın çalışanı değil; `22023` "Bu kişi bugün kutlanmıyor" / "Kendinize tebrik gönderemezsiniz" / "Bu mesaj bu kutlama için kullanılamaz". Bir kutlamaya kişi başına bir tebrik gider; tekrar çağrı hata vermez, yeni bildirim üretmez, ilk mesaj kalır. Yeni katılana 7 gün boyunca toplam bir kez gönderilir.
  - `celebrations` sonundaki iki yeni sütun: `congratulated` (ben gönderdim mi) ve `congratulation_count` (toplam). `congratulated` doğruysa düğme yerine "Gönderildi" gösterin; kendi satırınızda düğme göstermeyin.
  - `rpc('my_congratulations', { p_tenant_id })` bugün (İstanbul tarihi) bana gelenleri yeniden eskiye döner: `first_name, last_name, avatar_path, kind, message, created_at`. Yalnızca alıcı okur; `42501` bu firmanın çalışanı değil. Gönderenin fotoğrafını alıcı aynı gün imzalı adresle okuyabilir.
  - Her tebrik uygulama içi bildirimdir (`kind: 'congratulation'`). Push kişi başına saatte en çok birdir ve isim içermez ("Yeni tebrikleriniz var"); `data`: `kind`, `tenantId`, `celebration`.
- **Metin biçimi:** `body` artık Markdown (küçük bir alt küme); eski düz metin duyurular da geçerli Markdown'dır. Kullanılan öğeler: `##` ve `###` başlık, `**kalın**`, `*italik*`, `~~üstü çizili~~`, madde (`-`) ve numaralı (`1.`) liste, `>` alıntı, `[metin](adres)` bağlantı, `---` ayraç. **Tek satır sonu satır sonu sayılır** (CommonMark'taki gibi boşluğa çevirmeyin; `breaks: true`). Ham HTML, görsel ve kod bloğu yoktur; gelirse yok sayın ya da düz metin gösterin. Bağlantılar yalnızca `http`, `https` ve `mailto` olabilir; başka şemayı açmayın. Önerilen: `react-native-markdown-display` gibi bir bileşen ya da bu alt kümeyi çizen küçük bir çevirici; metin sunucuda sanitize edilmez, sanitize istemcide yapılır.
- **İkonlar:** türün küçük kare simgesi `brand/announcement-icons/` altındadır (eşleşme `icons.json`, anahtarlar `kind` ile aynı). React Native/Expo için PNG üçlüsü hazırdır: `png/motivera-ikon-<kind>.png`, `@2x`, `@3x` (aynı taban adla `require` ettiğinizde çözünürlük otomatik seçilir); `-1024.png` bildirim/mağaza gibi büyük kullanım için, SVG vektör gerektiğinde. Köşeler görselin içindedir, ayrıca maske uygulamayın. Liste satırında ikon, ayrıntıda kapak kullanın.
- Yönetici işlemleri (`announcements.manage`): `save_announcement`, `publish_announcement`, `archive_announcement`, `list_announcements`, `announcement_report`; mobil gerektirmez, web panelindedir.

### Bildirimler

`notifications` (`id`, `tenant_id`, `employee_id`, `kind`, `run_id`, `data`, `created_at`, `read_at`): kişi yalnızca kendi satırlarını okur ve yalnızca `read_at` alanını günceller (`update({ read_at: new Date().toISOString() }).eq('id', id)`). Liste `created_at desc`; okunmamış sayısı `read_at is null`; canlı güncelleme Supabase Realtime `postgres_changes` (tablo `notifications`). Satırlar 90 gün sonra, okunmuşlar 30 gün sonra silinir. Her satırın `data` alanında `flow_name` ve `subject_name` (talep eden) bulunur; metni istemci üretir:

| `kind` | Ne zaman | `data` |
| --- | --- | --- |
| `approval_requested` | Onaylayıcıya yeni onay açıldı (`my_approvals` listesini yenile) | `flow_name`, `subject_name` |
| `approval_reminder` | Onay süresi doluyor, ya da talep eden hatırlattı | `flow_name`, `subject_name`, elle ise `manual: true` |
| `request_message` | Bir talebe mesaj yazıldı (`request_messages` listesini yenile) | `flow_name`, `subject_name`, talep sahibine gidende `own: true`; `run_id` |
| `approval_escalated` | Onay süresinde karar verilmedi, üst onaylayıcıya geçti | `flow_name`, `subject_name` |
| `approval_decided` | Talep sonuçlandı (talep edene, bir kez; ara onaylarda gitmez) | `decision` (`approved` ya da `rejected`), `auto` (süre dolunca sistem karar verdiyse `true`) |
| `exception_offered` | Şartlar sağlanmadı, istisna isteyebilir ya da vazgeçebilir (`my_exceptions` listesini yenile) | `violations` (`[{id, label, detail}]`), `due_at` (son karar zamanı; 2026-12-25 öncesi satırlarda yoktur) |
| `rules_rejected` | Şartlar sağlanmadığı için talep reddedildi | `violations`, süre dolduysa `expired: true` |
| `flow_message` | Firmanın akışa koyduğu mesaj | `heading` (başlık), varsa `text` (mesaj), talep edenin kendisindeyse `own: true`; `subject_name` talep edendir |
| `request_completed` | Talep onay ya da ret olmadan tamamlandı (talep edene) | `flow_name`, `subject_name` |
| `account_deletion` | Bir çalışan hesabını silmek istedi (`members.invite` yetkisi olanlara; vazgeçilirse satır silinir) | `subject_name`, `subject_id` (personel kartı), `delete_after` |
| `owner_offer` | Firma sahipliği size devredilmek isteniyor; yanıt yalnızca web panelinden verilir | yok |
| `owner_declined` | Yeni sahip devri kabul etmedi (firma sahibine) | yok |
| `owner_changed` | Firma sahibi değişti (eski ve yeni sahibe) | `own` (yeni sahipseniz `true`), `subject_name` (yeni sahip) |
| `request_withdrawn` | Talep eden, onayınızı bekleyen talebi geri çekti (`my_approvals` listesini yenile) | `flow_name`, `subject_name` |
| `congratulation` | Bir çalışma arkadaşı sizi kutladı (`my_congratulations` ekranını aç) | `subject_name` (gönderen), `celebration` (`birthday`, `anniversary`, `hire`), `message` (mesaj anahtarı) |
| `defence_requested` | Disiplin dosyasında yazılı savunmanız istendi ("Yazılı savunma") | `case_id`, `due` |
| `flow_failed` | Akış hata verdi (yalnızca firma sahibine) | `flow_name`, `subject_name` |

E-posta ve SMS bildirimleri sunucudan kendiliğinden gider (BFF giden kutusu göndericisi, her dakika); mobilde ek iş yoktur. **Henüz yok:** webhook; o kanala düşen satırlar bekler.

### Push bildirimi (Expo)

Mobil, giriş yaptıktan sonra Expo push anahtarını kaydeder, çıkışta siler:

| RPC | Girdi | Not |
| --- | --- | --- |
| `register_push_token` | `p_token` (`ExponentPushToken[...]`), `p_platform` (`ios` ya da `android`) | Aynı anahtar başka hesapla gelirse o hesaba taşınır. Biçim yanlışsa `23514`. Giriş şart (`42501`). |
| `remove_push_token` | `p_token` | Yalnızca kendi anahtarını siler. Çıkışta çağır. |

Her uygulama içi bildirim (`notifications` satırı, türleri yukarıda) için kişinin anahtarı varsa bir push gönderilir. Push birkaç saniye içinde çıkar: veritabanı, satır yazılınca BFF'i çağırır; çağrı ulaşmazsa dakikalık yedek gönderir. Android'de `priority: "high"` ile gider. Başlık ve gövde bildirim türüne göre sunucuda yazılır; gövdede en çok talep türünün ya da kaydın adı ve sabit bir cümle bulunur. Kişi adı, tutar, şart ayrıntısı ya da form değeri kilit ekranına gitmez. `data` alanı: `{ kind, runId, tenantId, tenant }` (`tenantId` = firmanın kalıcı kimliği, `tenants.id`, uuid; `tenant` = firma slug'ı, değişebilir, yalnızca eski sürümler için); duyuruda ayrıca `announcementId`, kutlamada `celebration`, görev yorumunda `taskId`; uygulama dokunulunca ilgili ekrana (`approval_*` → Onay kutusu, `exception_offered` → İstisna teklifleri, `approval_decided`, `rules_rejected` → Taleplerim) gitmek için kullanır. Expo'nun "DeviceNotRegistered" dediği anahtarlar sunucuda silinir; uygulama her açılışta `register_push_token` çağırırsa kendini onarır. Bildirim izni verilmediyse anahtar kaydetme.



**Bildirim tercihleri:** kişi push gruplarını açıp kapatır; uygulama içi bildirim her zaman gelir. Süzme sunucudadır, mobil yalnızca ekranı gösterir.

| RPC | Girdi | Not |
| --- | --- | --- |
| `my_push_topics` | yok | Satır başına `topic`, `enabled`; gösterim sırasıyla döner. Hepsi açık başlar |
| `set_push_topic` | `p_topic`, `p_enabled` | Bilinmeyen grup `23514`. Tercih hesaba aittir, bütün cihazlarda geçerlidir |

| `topic` | Ekrandaki ad | Bildirim türleri |
| --- | --- | --- |
| `requests` | Taleplerim | `approval_decided`, `exception_offered`, `rules_rejected`, `flow_message`, `request_completed`, `request_withdrawn`, `advance_paid`, `advance_reminder`, `advance_converted`, `advance_document`, `advance_payment`, `iban_decided`, `request_message` |
| `announcements` | Duyurular | `announcement`, `announcement_reminder` |
| `celebrations` | Kutlamalar | `celebration`, `congratulation` |
| `documents` | Evrak ve zimmet | `document_ack`, `document_expiring`, `training_expiring`, `document_reminder`, `asset_assigned`, `policy_published`, `policy_reminder`, `policy_review` |
| `tasks` | Görevler | `checklist_task`, `checklist_overdue`, `checklist_comment`, `task_assigned`, `task_reminder`, `survey_open`, `survey_reminder`, `performance_stage`, `performance_reminder` |

Diğer türler (başta `approval_requested`) kapatılamaz; ekranda "Onayınızı bekleyen işler her zaman gelir" yazın. Tanımadığınız bir `topic` gelirse o satırı göstermeyin.

**Telefonda deneme (gerçek talep açmadan):**

1. Telefonda giriş yap ve bildirim iznini ver; uygulama `register_push_token` çağırır.
2. Web panelinde Profilim sayfasındaki "Mobil bildirim denemesi" kartını aç: cihaz listede görünmeli (platform ve son görülme). Görünmüyorsa kayıt çağrısı başarısız olmuştur.
3. Uygulamayı arka plana al, kartta "Deneme bildirimi gönder"e bas. Push birkaç saniye içinde gelmeli (en geç 1–2 dakika: yedek gönderici dakikada bir çalışır). Kart son bildirimin durumunu gösterir: "Gönderim bekliyor", "Gönderildi" ya da "Gönderilemedi" ve kısa hata kodu (`DeviceNotRegistered`, `InvalidCredentials`…).
4. Bildirime dokun: Bildirimler ekranı açılmalı (`kind = 'test'`, `data` içinde `runId` yoktur).
5. Çıkış yap (`remove_push_token`), kartı yenile: cihaz listeden kalkmalı. Yeniden deneme bildirimi gönder: push gelmemeli ve kart "Kayıtlı cihaz yok" demeli.

Aynı işlemler RPC ile de yapılır: `rpc('send_test_notification', { p_tenant_id })` (20 saniyede bir; `53400`), `rpc('my_push_devices')` (kendi cihazların: `platform`, `updated_at`; anahtarın kendisi dönmez) ve `rpc('my_last_push', { p_tenant_id })` (son push: `status`, `attempts`, `last_error`, `created_at`, `kind`). `notifications.kind` yeni değer: `test` (başlık: "Deneme bildirimi").

### Yazılı savunma (2026-12-28)

Disiplin dosyasında savunması istenen kişi içindir; rol gerektirmez. Push metni konuyu söylemez ("Sizden bir işlem bekleniyor"); uygulama içi bildirim `defence_requested`, `data`: `case_id`, `due`. Ekrana Bildirimler'den ve açık istem varken ana ekrandan girilsin.

| Uç | Girdi | Dönüş |
| --- | --- | --- |
| `rpc('my_discipline_cases')` | yok | `id`, `tenant_id`, `case_no`, `status`, `incident_on`, `requested_on`, `defence_due`, `served_on`. `status`: `waiting` (yükleme açık), `received`, `not_given`, `served`, `cancelled` |
| `rpc('my_discipline_case', { p_id })` | dosya | `{ incident, files: [{ path, kind, mime_type, size_bytes, created_at }] }`; `kind`: `notice` (tutanak, istem ve boş form, PDF), `defence`. Her çağrı denetim kaydına yazılır |
| `storage.from('discipline').createSignedUrl(path, 120)` | | Dosyayı açar |
| `rpc('submit_defence', { p_id, p_paths, p_note })` | yüklenen yollar, isteğe bağlı not (en çok 4000) | Bir kez gönderilir |

- **Yükleme yolu:** `{tenant_id}/{kendi employee_id}/{case_id}/{rastgele uuid}.{pdf|jpg|png|webp}`, depo `discipline`, en çok 10 MB, gönderim başına en çok 10 dosya, `upsert` kullanmayın. iOS'ta HEIC fotoğrafı yüklemeden önce JPEG'e çevirin.
- **Akış:** belgeyi aç, yazdır ya da boş A4'e dosya numarasını (`D-0007` biçiminde: `case_no` dört haneye tamamlanır) yazıp savunmayı el yazısıyla yazdır ve imzalat; sayfaların fotoğrafını çek; yükle; `submit_defence`. Gönderimden sonra "Aslını insan kaynaklarına teslim edin" yazın.
- Son gün geçmiş olsa da `status = waiting` iken gönderilebilir. Hatalar: `42501` (dosya sizin değil), `55000` (artık savunma beklenmiyor), `P0001` (dosya yok ya da yüklenememiş; mesaj Türkçedir, gösterilebilir).
- Gönderilmeden vazgeçilen dosyayı `remove` ile silebilirsiniz; gönderilmiş dosya silinemez.

### Mobil için ekran önerisi

Taleplerim (`my_requests`, her satırda `request_timeline` geçmişi), Yeni talep (`request_flows` + form), Onay kutusu (`my_approvals`, onayla/reddet + açıklama), İstisna teklifleri (`my_exceptions`, gerekçeli iste ya da vazgeç), Bildirimler. Onay ve istisna listelerini `notifications` Realtime olayı geldiğinde yenile.

## İki adımlı doğrulama ve mobil (2026-12-25)

Mobilde kod adımı yoktur. Kişinin web panelinde doğrulama uygulaması varsa ya da firması bunu zorunlu tutuyorsa:

- `my_permissions` mobil oturumda boş döner ve yönetici yetkisi isteyen okumalar kapanır. Kendi kartı, talepler, onaylar, görevler, izin takvimi ve duyurular çalışır. Boş yetki listesi hata değildir.
- Kişi panelde kod girdiğinde mobil oturumu kapanabilir; uygulama giriş ekranına döner.
- Şifre değiştirme `sessionEnded: true` dönebilir; uygulama yeniden giriş ister (var olan davranış).

## Açık oturumlar (2026-12-25)

| Uç | Parametre | Not |
|---|---|---|
| `my_sessions` | yok | Kişinin açık oturumları: `id`, `created_at`, `last_seen_at`, `user_agent`, `is_current`. IP dönmez. |
| `end_session` | `p_session_id` | Başka bir oturumunu kapatır; `true` / `false`. Kendi oturumunu kapatmaz, onun için çıkış yapılır. |
| `end_other_sessions` | yok | Bu oturum dışındakilerin hepsini kapatır, kapatılan sayıyı döner. |

Çıkışta `signOut({ scope: "local" })` kullanılır: yalnızca o cihazın oturumu kapanır (karar 2026-12-25; varsayılan kapsam hepsini kapatır).

Kapatılan cihazda oturum yenileme hata verir; uygulama giriş ekranına döner. `register_push_token` her açılışta çağrılmalı: anahtar oturuma bağlanır, kapatılan oturumun anahtarına bildirim gitmez.

## Güvenlik engeli (2026-12-25)

HQ bir IP adresini ya da numarayı engelleyebilir. Giriş uçları o zaman `429 { "error": "rate_limited" }` döner; kod isteme uçları her zamanki gibi `200` döner ama SMS gitmez. Uygulamada değişiklik gerekmez. Firma engeli, kilitli firma gibi görünür.

## Kendiliğinden ve elle başlayan akışlar (2026-12-25)

Akışlar artık talep dışında da başlar (yeni çalışan, durum değişikliği, kart tarihi, yetkilinin elle başlatması). Mobilde yeni ekran gerekmez.

- Bu çalışmalar `my_requests` içinde **dönmez** ve çalışanın kendisine sonuç bildirimi gitmez. `request_flows` onları listelemez (formları yoktur).
- Onaylayıcıya her zamanki gibi onay düşer; talep alanları boş olabilir. Boş form verisi hata sayılmamalı.
- Mesaj adımı çalışanın kendisine gönderildiyse bildirimin `run_id` değeri boştur ve `flow_name` yoktur: başlık ve metin gösterilir, bir talebe bağlanmaz. `flow_name` yokken başlığa "(Talep)" eklenmez.
- Onay push başlığı "Onayınız bekleniyor" oldu (her onay bir çalışanın talebi değil). Uygulama içi metinlerde de "talep" varsayılmaması önerilir.
- `request_timeline` içinde `started` olayının `detail.trigger` değeri `form`, `manual`, `hired`, `status` ya da `date` olur. `form` dışındakilerde "Talep gönderildi" yazılmaz: `manual` için "Akışı elle başlatan: {actor_name}", diğerleri için "Akış kendiliğinden başladı".

## Web paneli girişi (mobili etkilemez)

Firma paneli girişi BFF üzerinden geçer: `POST /v1/auth/login`, `POST /v1/auth/recover`, `GET /v1/tenants/{slug}/public`. Bu uçlar yalnızca web paneli içindir; personel mobilde `POST /v1/auth/mobile/login` ile girer. `public.panel_access(slug)` ve `public.panel_employee_ids(tenant)` web paneli içindir, mobil kullanmaz. 2026-12-22'den beri giriş ortaktır: `login` ve `recover` gövdesinde `slug` yoktur, `login` yanıtında `tenant` yoktur; firma girişten sonra bulunur. Panel erişimi yalnızca roldür: rollerinden birinde `panel.access` olan kart hesabı panele girer; roller personel kartından atanır (`role_assignments`). Doğrulama e-postasındaki bağlantı `panel.motivera.app/{slug}/dogrula`, şifre sıfırlama e-postasındaki bağlantı `panel.motivera.app/sifre-yenile` sayfasına gider (`token_hash`); mobilde e-posta bağlantısı akışı yoktur.

## Dil seçimi (2026-12-26)

Arayüz beş dildedir: `tr`, `en`, `de`, `fr`, `es`. Tercih kişiye aittir (firmaya değil): `user_profiles.locale`, hiç seçilmediyse `null` ve Türkçe sayılır.

- **Oku:** `from("user_profiles").select("locale").eq("user_id", <oturum>)`
- **Yaz:** `from("user_profiles").update({ locale }).eq("user_id", <oturum>)`. Yalnızca bu sütun ve yalnızca kendi satırı yazılabilir; listede olmayan değer `23514`.
- Panel aynı değeri okur. Mobil, girişten sonra okuyup uygular; kullanıcı mobilde değiştirirse yazar.
- **Push** başlığı ve gövdesi sunucuda `user_profiles.locale` diline göre yazılır (akış, duyuru ve evrak adları firmanın yazdığı gibi kalır). `data` alanı değişmedi.
- `notifications` satırlarının metnini istemci üretir, kendi dilinde yazar. `checklist_task` / `checklist_overdue` için `data.title` "3 görev", `checklist_comment` için "Yeni yorum" olarak Türkçe gelir: sayıyı alıp kendi dilinizde yazın.
- **Veritabanı ve giriş hata metinleri** (`rpc` ve tablo hatalarının `message` alanı; BFF giriş ve şifre uçlarının `fields.*` ve `message` metinleri) Türkçe gelmeye devam eder; istemci çevirir. Liste: `GET https://api.motivera.app/v1/messages/{en|de|fr|es}` → `{ "<Türkçe metin>": "<çeviri>" }` (herkese açık, 1 saat önbelleklenebilir; `tr` ve bilinmeyen dil boş nesne döner). Anahtardaki her `%` sunucunun doldurduğu bir değerdir; çeviride aynı değerler sırayla `{1}`, `{2}` olarak geçer. Önce tam eşleşmeye, sonra en uzun sabit metinli kalıba bakın; yakalanan değeri de aynı listeden geçirin ("Satır 3: …"). Eşleşmeyen metni olduğu gibi gösterin. Metni karşılaştırmak için Türkçe özgün metni kullanın.
- Sistem e-postaları kişinin `user_profiles.locale` diliyle gider (Motivera ekibine ve HQ'nun firmaya yazdıkları Türkçe kalır). SMS'ler ve e-postadaki onay sayfası da bu dille gider; yeni eklenen (henüz dil seçmemiş) personele Türkçe gider.

## Önemli evrak etiketi (2026-12-30)

Firma belge tasarımında "Önemli evrak"ı açtıysa yetkili, tek tek evrak ve yönetmelikleri işaretleyebilir. Mobilde bunlar listede ve detayda etiketle gösterilir.

- `rpc('my_document_marks', { p_tenant_id })`: `module` (`documents` | `policies`), `record_id`, `label` (`ÖNEMLİ` | `GİZLİ` | `KİŞİYE ÖZEL`; olduğu gibi gösterin). `documents` için `record_id` = `my_documents.id`, `policies` için = `my_policies.policy_id`. İşaret yoksa ya da özellik kapalıysa satır gelmez.
- Etiket yalnızca görseldir: erişim ve onay kuralları değişmez. `my_documents` ve `my_policies` cevapları aynıdır; çağrı hata verirse listeler etiketsiz gösterilir.
- Logo filigranı ve basılan etiket panelde üretilen PDF'in içindedir; mobilde ek iş yoktur.

## Değişiklik günlüğü

- **2026-12-30** — Önemli evrak: `rpc('my_document_marks')`. Yalnızca ekleme.
- **2026-12-30** — `my_id_card(p_tenant_id)` eklendi: çalışan kendi dijital kimlik kartını okur ("Dijital kimlik kartı").
- **2026-12-30** — Doküman güncellendi: mobil ekip listesi `8fcc636` koduna göre yenilendi, push grubu tablosuna eksik türler eklendi. API değişmedi. Aynı günkü panel işleri (kimlik kartı, Kayıtlar sekmesi, İSG süreleri, kart kısayolları) mobil sözleşmeyi değiştirmez.
- **2026-12-28** — Havale ile ödeme bildirimi (yalnızca web ve HQ). Mobil API değişmez. Tek etki: bildirim incelenirken dönem sonu kilidi en fazla 3 iş günü gecikebilir; firma durumu alanı aynı kalır.
- **2026-12-28** — Yazılı savunma: yeni bildirim türü `defence_requested`, RPC `my_discipline_cases`, `my_discipline_case`, `submit_defence`, özel depo `discipline`. Yeni uçlar; geriye uyumlu (eski uygulama bildirimi tanımadığı tür olarak görür).
- **2026-12-28** — Yeni yetki `chat.groups` (Sohbette grup kur): `chat_start` ile grup açmak bu yetkiyi ister (`42501`). Bugün panele girebilen her rol bu yetkiyi aldı; firma kaldırabilir. Birebir sohbet ve mevcut gruplar etkilenmez.

- **2026-12-27** — Süreçler: görev sahibi organizasyondan gelir (birim, pozisyon, birim yöneticisi, kişi). `my_checklist_tasks` dönüşüne sona `owner_name` ve `employee_id` eklendi; `shared` anlamı genişledi: etiketi `owner_name` üzerinden yazın ("İK" sabit metnini kaldırın). Geriye uyumlu: eski uygulama çalışır, yalnızca ortak görevi "İK" diye yanlış adlandırır.
- **2026-12-27** — İzin takvimi: `absences` tablosuna `at_time`, `minutes`, `days`; `leave_calendar` satırlarının sonuna `department_id` ve `department`. Yalnızca ek alan, geriye uyumlu; mobilde zorunlu iş yok.
- **2026-12-27** — Evrak: `rpc('my_documents')` cevabına `note` eklendi (sürüm notu); `document_reminder` artık yönetici elle de gönderebilir, veri şekli aynı. Panel tarafında `document_report` bölüm döndürür, `remind_document` ve `document_stats` yalnızca web. Geriye uyumlu.

- **2026-12-27:** Anketler çok soruluk oldu: `rpc('my_survey_forms')` ve `rpc('answer_survey_form')`, yeni bildirim türü `survey_reminder` (yukarıda, "Çalışan anketi"). **Mobilde yeni ekran gerekir;** yapılana kadar çok soruluk anketler telefonda görünmez. Eski çağrılar yalnızca tek soruluk tavsiye anketi için çalışmaya devam eder.
- **2026-12-27:** `request_detail` yeni alanları `can_message`, `can_remind`, `budget` (yukarıda, "Talep yazışması"). Geriye uyumlu.
- **2026-12-27:** Duyurularda `announcement_details` (yayınlayan, en çok 5 dosya, sistem kayıtlarına bağlantılar) ve `my_announcements.pinned`. Geriye uyumlu: eski `announcement_file` ilk dosyayı döner.
- **2026-12-27:** Talep yazışması, hatırlatma, vekile devir, göndermeden şart kontrolü ve taslak (yukarıdaki bölüm). Yeni bildirim türü `request_message`; tanımayan sürüm etkilenmez.
- **2026-12-26** — Yeni bildirim türleri `policy_reminder` (çalışana onay hatırlatması, push `data.policyId`) ve `policy_review` (yetkiliye gözden geçirme tarihi); ikisi de `documents` konusunda. Geriye uyumlu: tanımayan sürüm etkilenmez.
- **2026-12-26** — Yeni `rpc('overview_trends', { p_tenant_id })`: panel ana sayfasındaki sayıların son 12 ayı (`requests_waiting`, `checklists_open`, `assets_out`; yetkisi olmayan bölüm cevapta yoktur). Yalnızca okuma, zorunlu mobil iş yok, geriye uyumlu.
- **2026-12-26** — `rpc('overview')` ve `rpc('overview_charts')` yeni alanlar döner; eskiler aynen kalır. `overview.firm`: `away` ve `away_total` (bugün izinde), `people` (işe yeni giren: son 7 gün; doğum günü ve iş yıl dönümü: bugün), `documents_required`, `checklist_tasks`, `checklist_done`. Kişilerde `can_open` yalnızca kartı açılabiliyorsa `true`. `overview_charts`: `departments_total`, `moves`, `requests_monthly`, `away_days` (14 gün), duyurularda `read`/`total` (yalnızca `announcements.manage`). Zorunlu mobil iş yok, geriye uyumlu.
- **2026-12-26** — Yeni `rpc('overview_charts', { p_tenant_id })`: panel ana sayfasının grafik verisi (`headcount`, `departments`, `requests`, `leave`, `upcoming`, `announcements`; yetkisi olmayan bölüm cevapta yoktur). Yalnızca okuma, zorunlu mobil iş yok, geriye uyumlu. `hq_overview_charts` yalnızca HQ.
- **2026-12-26:** `GET /v1/messages/{lang}` listesine BFF giriş ve şifre uçlarının mesajları eklendi. Geriye uyumlu. Panelde dil seçimi canlıda açıldı: mobilde seçilen dil panelde de uygulanır.
- **2026-12-26:** Yeni uç `GET /v1/messages/{lang}`: veritabanı hata metinlerinin çevirileri (yukarıdaki "Dil seçimi"). Geriye uyumlu.
- **2026-12-26:** Push bildirimleri kişinin diline göre yazılır (yukarıdaki "Dil seçimi"). Alan ve uç değişmedi, geriye uyumlu.
- **2026-12-26:** `user_profiles.locale` eklendi (yukarıdaki "Dil seçimi"). Yeni alan, geriye uyumlu; eski mobil sürümler etkilenmez.

- **2026-12-25** — Güvenlik sınırları. `POST /v1/auth/set-password` ve `change-password`, sızdırılmış şifre listesinde geçen şifreyi `400 validation` ve `fields.password` mesajıyla geri çevirir; mesaj olduğu gibi gösterilir. BFF 1 MB'tan büyük gövdeye `413 too_large`, bir adresten dakikada 600'den çok isteğe `429 rate_limited` döner. Alan ve uç değişmedi, geriye uyumlu.

- **2026-12-25:** Çalışanın IBAN değişikliği talebi. Yalnızca oturum sahibinin kendi kartı; ücret anahtarı kapalıysa `my_iban` null döner ve ekran gösterilmez.
  - `my_iban(p_tenant_id)` → `{current, request: {id, status: pending|approved|rejected, note, iban: son 4 hane, created_at} | null}`
  - `request_iban_change(p_tenant_id, p_iban)`; yeni talep bekleyenin yerini alır. Geçersiz IBAN `22023`.
  - `cancel_iban_change(p_id)`
  - Yeni bildirim türü `iban_decided` (`data.approved`; push grubu `requests`). `iban_requested` yalnızca panel yetkililerine gider.

- **2026-12-25:** `employee_documents` tablosuna `certificate_id` ve `custom_field_id` eklendi (ikisi de boş olabilir). `custom_fields.kind` artık `file` olabilir; bu türün kartta değeri yoktur, mobil ekran bu türü atlamalıdır.

- **2026-12-25:** Akışlar firmanın özel kart alanlarını okuyabiliyor. Mobil API değişmedi, mobil tarafta iş yok.

- **2026-12-27:** `positions.seat` (`head`, `unassigned`, boş): organizasyon ekranının yönetici ve görevi seçilmemiş kişi için oluşturduğu pozisyon; görev seçtirilen listelerde `unassigned` gösterilmez. `organizations.head_approval` açıkken `employee_managers` pozisyon bağlantısına bakmaz (`source`: `direct`, `unit`, `top`). Yeni uç `rpc('apply_org_changes')` yalnızca panel içindir. Geriye uyumlu.
- **2026-12-27:** Organizasyon birimleri: `departments` satırlarında `kind` (`executive`, `department`, `project`, `region`, `team`; eski kayıtlar `department`), `manager_title` ve `serves_all` sütunları; yeni `department_services` tablosu. Aynı ad artık farklı üst birimlerin altında tekrar edebilir: departmanı adıyla eşleştirmeyin, `id` kullanın. `employee_managers.source` yeni `unit` değeri döner (yalnızca `organizations.head_approval` açık organizasyonlarda; şimdilik hepsinde kapalı). Geriye uyumlu.
- **2026-12-27:** Sohbet grup yönetimi (mobil sohbet ekranları henüz yok; yapılınca yalnızca `panel.access` yetkililerine). `chat_list` yeni alanlar döner: `about`, `photo_path` (`chat-files` içinde, imzalı adresle), `send_admins_only`, `info_admins_only`, `add_admins_only`. `chat_send` isteğe bağlı `p_mentions uuid[]` alır. Yeni RPC'ler: `chat_set_admin`, `chat_set_about`, `chat_set_photo`, `chat_set_rules`, `chat_delete_group`. Yeni olay türleri: `about`, `photo`, `admin`, `unadmin`, `settings` (tanımadığınız olayı göstermeyin). Geriye uyumlu.
- **2026-12-27:** Sohbette izin ve çevrimiçi durumu (yalnızca `panel.access` yetkilileri). `rpc('chat_leave', { p_tenant_id })` bugün izinde olanları `user_id`, `back_on` (tarih, boş olabilir) olarak döner; firma anahtarı kapalıysa boştur. `rpc('chat_mentions', { p_tenant_id })` sizden bahseden son 50 mesajı `chat_search` ile aynı alanlarla döner. Çevrimiçi durumu özel Realtime kanalı `tenant:<tenant_id>:online` üzerinde Presence'tır (anahtar: kullanıcı kimliği; bu kanala broadcast gönderilemez). Geriye uyumlu.
- **2026-12-27:** Sohbette sabitleme, kaydetme, iletme ve okundu onayı (yalnızca `panel.access` yetkilileri). `chat_send` isteğe bağlı `p_important` ve `p_forwarded` alır (iletirken `p_mentions: []` gönderin, dosyayı hedef konuşmanın yoluna yeniden yükleyin). Yeni RPC'ler: `chat_pin(p_message_id, p_on)`, `chat_save(p_message_id, p_on)`, `chat_ack(p_message_id)`, `chat_marks_of(p_conversation_id, p_since)` (işaretli mesajlar: `important`, `forwarded`, `pinned`, `saved`, `acked`, `ack_count`, `ack_total`, `ack_users` (onaylayanların kimlikleri, sırayla)), `chat_pins(p_conversation_id)`, `chat_saved(p_tenant_id)` (`chat_search` alanları; yalnız dosyalı mesajda `body` boştur). Yeni Realtime olayı `ack`: yalnızca işaretleri yeniden okuyun; 20 kişiden büyük grupta yalnızca onaylayanın kendi cihazlarına gider. Geriye uyumlu.
- **2026-12-25:** `employee_history` tablosu (görev geçmişi) eklendi. Yalnızca `employees.view` yetkisiyle okunur; mobilde kullanılmıyor, mobil tarafta iş yok.

- **2026-12-25** — Acil durum avansı: belge RPC'leri, `advances.kind = emergency`, bildirim türü `advance_document`, rıza türü `advance_documents`. Geriye uyumlu; belge yükleme ekranı mobilde eklenene kadar çalışan belgeyi yetkiliye gösterir.

- **2026-12-25** — Seyahat avansı: `advances.kind`, `advance_settlements`, bildirim türleri `advance_reminder`, `advance_converted`. Geriye uyumlu.

- **2026-12-25** — Avans kayıtları: `advances` ve `advance_installments` (kendi satırları), bildirim türü `advance_paid`, maaş avansı formunda `taksit` isteğe bağlı (yukarıda, "Avanslarım"). Geriye uyumlu.

- **2026-12-25** — HQ ekibi için özel `hq-avatars` alanı. Panelde organizasyon ekranı yenilendi. Yalnızca web, mobilde iş yok.
- **2026-12-25** — HQ "Sistem izleme" ekranından zamanlanmış işler elle çalıştırılır ve durdurulur. Yalnızca HQ web paneli, mobilde iş yok.
- **2026-12-25** — Akışlar çalışanın kartına PDF belge ekleyebilir (`employee_documents`, `kind: "Belge"`). Geriye uyumlu, zorunlu mobil iş yok.
- **2026-12-25** — Akış görevleri: `my_tasks`, `complete_task`, bildirim türleri `task_assigned` ve `task_reminder`, geçmişte `task_assigned` / `task_done`, `my_waiting.flow_tasks` (yukarıda, "Akış görevleri"). Geriye uyumlu; **mobilde görev ekranı gerekiyor**.
- **2026-12-25** — Açık oturumlar: `my_sessions`, `end_session`, `end_other_sessions` (yukarıda). Mobil giriş uygulamanın `User-Agent` başlığını oturum kaydına taşır. Geriye uyumlu: yeni uçlar.
- **2026-12-25** — Sessiz saatler: onay ve süreli teklif dışındaki push'lar gece (varsayılan 22.00-08.00, firma değiştirir) bekler, sabah gider; uygulama içi bildirim hemen gelir. Yönetmelik push'unda `data.policyId` artık dolu gelir (ilk sürümde eksikti). Mobilde ek iş yok.
- **2026-12-25** — Yönetmelikler çalışana açıldı: `my_policies`, `open_policy`, `ack_policy`, bildirim türü `policy_published` (push `data.policyId`), `request_timeline` ihlallerinde `rule_code`, `policy_version`, `policy_id`. `my_announcements` sonradan katılana eski duyuruları da döner. Kendi fotoğrafı: `set_my_avatar`, `avatars` sınırı 5 MB. Geriye uyumlu: yeni uçlar ve isteğe bağlı alanlar.
- **2026-12-25** — Personel kartına `employee_personal.neighborhood` (mahalle ya da köy) ve `employee_personal.school_department` (bölüm) eklendi; `address` artık cadde, sokak ve kapı no içindir, `school` yalnızca okul adıdır (eski kartlarda ikisi bir arada olabilir). Yeni okuma tablosu `reference_items` (`list`, `parent`, `name`, `detail`): `province`, `district` (`parent` = il), `neighborhood` (`parent` = "İl/İlçe", `detail` = posta kodu), `university` (`detail` = şehir). `tenants.probation_period` (ISO 8601, `P2M`). Geriye uyumlu; mobilde ek iş yok, kendi kartını gösteren ekran isterse iki yeni alanı ekler.
- **2026-12-25** — HQ firma sahibini davet eder; davet web panelinde kabul edilir (`/v1/hq/tenant-invites`, `/v1/auth/tenant-invite`). Yalnızca web içindir, mobilde ek iş yok.
- **2026-12-25** — `departments` tablosuna okunabilir `parent_department_id` eklendi (üst departman, boş olabilir). Geriye uyumlu; mobilde zorunlu iş yok, departman ağacı gösterilecekse kullanılır.
- **2026-12-25** — Sürüm kontrolü genişledi (yukarıda): `/v1/mobile/config` isteğe bağlı `runtime` ve `update` alır, cevapta isteğe bağlı `note` döner, `429` eklendi. Yeni uçlar: `POST /v1/mobile/releases` (yayın komutu) ve `POST /v1/webhooks/eas`. Eski uygulama sürümleri aynı cevabı alır. Geriye uyumlu.
- **2026-12-25** — HQ firma listesine toplu işlem ve anlık güncelleme (`hq_bulk_*`, `hq:tenants` kanalı). Yalnızca HQ içindir, mobilde ek iş yok.
- **2026-12-25** — HQ firmalara panel duyurusu yazar ("Yenilikler", `system_news`, `read_system_news`). Yalnızca web paneli içindir, mobilde ek iş yok.
- **2026-12-25** — HQ firma sayfasına güvenlik ve veri bölümü (`hq_tenant_security`); kullanılmayan `hq_setup_progress` silindi. Yalnızca HQ içindir, mobilde ek iş yok.
- **2026-12-25** — Push hemen gönderilir ve toplu gider (yukarıda, "Push bildirimi"); `exception_offered`, `rules_rejected`, `approval_escalated`, `flow_message`, `flow_failed` ve `document_expiring` push metinleri değişti. `exception_offered` bildiriminin `data` alanına `due_at` eklendi. Geriye uyumlu.
- **2026-12-25** — Sistem e-postalarının metni HQ'dan düzenlenebilir. Uçlar ve bağlantılar değişmedi, mobilde ek iş yok.
- **2026-12-24** — Evrak panelde de yazılabilir; dosya yine PDF, uçlar ve alanlar değişmedi. Mobilde ek iş yok.
- **2026-12-24** — Firma logosu: `my_tenant_logos` (yukarıda, "Veri modeli"). Panele giremeyen üyeler de logoyu okur. Geriye uyumlu, yeni uç.
- **2026-12-24** — Talebi geri çekme: yeni uç `withdraw_request`, `my_requests` sonuna `can_withdraw`, bildirim türü `request_withdrawn`. Tebrik gönderme: yeni uçlar `congratulate` ve `my_congratulations`, `celebrations` sonuna `congratulated` ve `congratulation_count`, bildirim türü `congratulation`. Geriye uyumlu: yeni sütunlar sonda, eski sürüm bilmediği bildirimi genel metinle gösterir.
- **2026-12-23** — Hesabı silinen ya da işten ayrılan kişinin bekleyen onayları vekiline veya yöneticisine geçer; yeni onaylayıcı bilinen `approval_requested` bildirimini alır. Mobilde ek iş yoktur.
- **2026-12-24** — Bildirim tercihleri: `my_push_topics`, `set_push_topic` (yukarıda, "Push bildirimi"). Geriye uyumlu, yeni uçlar.
- **2026-12-24** — Firma sahipliği devri: yeni bildirim türleri `owner_offer`, `owner_declined`, `owner_changed` (yukarıda). Devir yalnızca web panelindedir; mobilde ekran gerekmez, bildirimi göstermek yeterli. Geriye uyumlu.
- **2026-12-23** — Hesap silme: `my_account_deletion`, `request_account_deletion`, `cancel_account_deletion` (yukarıda, "Hesap silme"). Yeni bildirim türü `account_deletion`. Çevrimdışı davranış kararı yazıldı. Geriye uyumlu, yeni uçlar.
- **2026-12-23** — `approval_decided` artık yalnızca talep sonuçlanınca, bir kez gelir. Önceden birden çok onaylı talepte her onaydan sonra geliyordu. Alanlar aynı, uygulamada değişiklik gerekmez.
- **2026-12-23** — Soru yanıtı: modül kapalıyken `employee_leave` kişinin kendi izin bakiyesini, `employee_documents` kendi belgelerini bilinçli olarak döndürür. Uygulama `leave` ve `hr_documents` kapalıyken de kişinin kendi bakiyesini ve belgelerini göstermelidir. Sunucuda değişiklik yok.
- **2026-12-23** — İki yeni bildirim türü: `flow_message` (firmanın yazdığı mesaj; `data.heading` başlık, `data.text` metin olarak gösterilir) ve `request_completed` ("… talebiniz tamamlandı"). Dokununca: `own: true` ise ve `request_completed` için Taleplerim, diğerlerinde Bildirimler. Push'ta mesajın kendisi yoktur, yalnızca talep türünün adı gelir. `approval_decided` artık onay adımı olmayan taleplerde de gelir. Geriye uyumlu: eski sürüm iki yeni türü genel metinle gösterir.
- **2026-12-23** — Bütün push'ların `data` alanına `tenantId` (`tenants.id`, uuid) eklendi. Firmayı bununla bulun; slug (`tenant`) firma adresini değiştirince değişir ve yalnızca eski sürümler için kalır. Geriye uyumlu; `tenantId` yoksa `tenant` kullanın.
- **2026-12-23** — `checklist_comment` push'unun `data` alanına `taskId` (görev kimliği, uuid) eklendi: dokununca `target()` çağrısına dördüncü değer olarak `data.taskId` verin. Aynı düzeltmeyle, 2026-12-22'de yazılan ama push'a ulaşmayan `announcementId` ve `celebration` da artık geliyor. Geriye uyumlu; alan yoksa liste açılır.
- **2026-12-23** — Yeni `rpc('my_waiting', { p_tenant_id })`: `{approvals, tasks, tasks_overdue, documents, assets}`, `overview` cevabındaki `me` ile aynı sayılar; kartı olmayan kişide `null`. Ana ekranın tamamı gerekmeden sekme rozetleri için kullanılabilir. `tenant_storage` yalnızca paneldeki Firma Sahibi içindir. Geriye uyumlu, zorunlu mobil iş yok.
- **2026-12-23** — HQ Sistem izleme (`hq_system`, `worker_ran` RPC'leri): yalnızca HQ ve sunucu. Mobilde değişiklik yok. Geriye uyumlu.
- **2026-12-23** — HQ Genel bakış (`hq_overview` RPC'si): yalnızca HQ. Mobilde değişiklik yok. Geriye uyumlu.
- **2026-12-23** — Paketler modüllere göre açılır: yeni `rpc('my_features', { p_tenant_id })`. Pakette olmayan modülün listeleri boş döner. Bütün mevcut paketler bütün modülleri içerdiği için bugün bir fark görünmez. Geriye uyumlu; eski sürümler boş liste gösterir. Mobilde yapılacak: kapalı modülün ekranını gizlemek.
- **2026-12-23** — Yeni bildirim türü `support_session` (firma ayarlarını yönetebilen kişiye): `data` boş, push "Destek ekibi panelinize girdi". Ekranı yok; mobilde yalnızca metni göstermek yeter. Mobil API değişmedi.
- **2026-12-22** — Firma profili: firma panel adresini (`tenants.slug`) ve adını değiştirebilir. `slug` kalıcı bir kimlik değildir: saklanan veride `tenants.id` kullanın. Push verisindeki `tenant` alanı gönderim anındaki slug'dır; eşleşmezse firma listesini yenileyip bir kez daha bakın. Yeni `logos` depolama alanı üyelere açıktır, ancak logo yolunu veren `tenant_profiles` yalnızca panel yetkililerine açıktır; mobilde logo gösterilecekse ayrıca istenir. Zorunlu mobil iş yok.
- **2026-12-22** — Yeni bildirim türü `report_ready` (panelde rapor hatırlatması koyan yetkiliye): `data: {title, report_id}`, push "Raporunuz hazır". Raporlar yalnızca paneldedir; dokununca bir ekran açmayın, "Panelde Raporlar sayfasından açabilirsiniz" gösterin. Geriye uyumlu.

- **2026-12-22** — Süreçler: görev yorumları (`checklist_comments_of`, `add_checklist_comment`, `remove_checklist_comment`), `my_checklist_tasks` dönüşüne `comments` ve `run_id`, yeni bildirim türü `checklist_comment`. Geriye uyumlu.

- **2026-12-27** — Avans: `advance_installments` yeni alanları `original_month`, `moved_reason`, `deducted_period`, `deducted_source`; bir avansta satır sayısı taksit sayısını aşabilir (yukarıda, "Avanslarım"). `seq/installments` yazan ekran payda olarak satır sayısını kullanmalı. Geriye uyumlu.
- **2026-12-25** — Avans ve izin: `notifications.kind` yeni değer `advance_payment` (`data.due_on`, `data.late`, `data.subject_name`; yalnızca avans yetkililerine). `leave_calendar` artık yöneticiye doğrudan bağlı çalışanların izin günlerini de döner. Yeni talep şablonları (evlat edinme, analık uzatması, engelli çocuk izni) mevcut talep formuyla çalışır.
- **2026-12-25** — Akış eklemeleri: yeni RPC `approval_photos`. Süre dolunca role geçen onay `flow_approvals.status = escalated` olur, yeni onaylayıcıya `approval_requested` gider. Başka değişiklik gerekmez.
- **2026-12-22** — Bölüm masraf bütçesi: `my_approvals` satırının `input` değerinde, talep bölümün aylık bütçesini aşıyorsa `"Bölüm bütçesi aşılıyor"` anahtarı gelir (değeri gösterilecek hazır metin). `exception_reason` artık yalnızca doluysa döner, eskiden boşken `null` geliyordu. Uygulama anahtarı adıyla gösteriyorsa ek iş yok.

- **2026-12-22** — Masraf satırları: yeni alan tipi `expense_lines` ve `rpc('exchange_rate')` (yukarıda "Masraf satırları"). **Mobilde iş var:** "Masraf talebi" şablonunun formu artık tek satırlık alanlar yerine bu tipi kullanır; tip eklenene kadar bu form telefonda doldurulamaz. Onay ekranında bu alanın değeri nesnedir. Diğer formlar ve uçlar değişmedi.

- **2026-12-22** — Saatlik mazeret ve analık izni. `leave_calendar` satırlarına `start_time` ve `end_time` eklendi (`"10:00"` biçiminde metin; yalnızca saatlik izinde dolu, yoksa `null`; bitiş `"24:00"` olabilir). Mazeret izni formunda `tur` seçenekleri `Kişisel mazeret (tam gün)`, `(yarım gün)`, `(saatlik)` ile genişledi; `baslangic` ve `bitis` `list` alanlarıdır, `show_if` ile yalnızca saatlikte görünür ve zorunludur. Yeni akış şablonu `maternity_leave` (tek alan: `tarih`). Yeni alan tipi yok, geriye uyumlu.

- **2026-12-22** — Web paneli girişi ve kaydı ortak adrese taşındı (`panel.motivera.app`, `/kayit`). `/v1/auth/login` ve `/v1/auth/recover` artık `slug` istemez. Mobil uçlar değişmedi, mobilde ek iş yok.

- **2026-12-22** — Süreçler: işe giriş ya da ayrılış tarihi değişince bitmemiş görevlerin `due_on` değeri kayar. Uç ve alan değişmedi, mobilde ek iş yok.

- **2026-12-22** — Denetim kayıtları firma panelinde (`rpc('audit_people')`, yalnızca web). Mobilde ek iş yok.

- **2026-12-22** — Süreçler: kendiliğinden başlatma ve ayrılanın görevlerinin İK'ya geçmesi; `checklist_task` bildiriminde `run_id` artık isteğe bağlı.

- **2026-12-22** — Süreçler: başlamış listeye görev ekleme, devretme ve silme (yalnızca web: `add_checklist_task`, `reassign_checklist_task`, `remove_checklist_task`). Mobilde ek iş yok, geriye uyumlu.

- **2026-12-22** — Duyuru anketi: `rpc('announcement_poll')` ve `rpc('vote_announcement')` (yukarıda, "Duyurular"). Mobilde yeni ekran parçası gerekir; eklenene kadar anket mobilde görünmez. Geriye uyumlu.

- **2026-12-22** — Duyuru: lokasyona göre hedefleme ve otomatik hatırlatma. Mobilde değişiklik gerekmez; `announcement_reminder` artık yönetici göndermeden de gelebilir. Geriye uyumlu.

- **2026-12-22** — Evrak hedefleme: `my_documents` yalnızca kişiye gösterilen evrakları döndürür; hedef dışındaki evrakta `ack_document` `42501` verir ve dosya bağlantısı açılmaz. Hedef değişince eski `document_ack` bildirimi silinebilir. Alanlar aynı, geriye uyumlu.

- **2026-12-22** — Süreçler: geciken görev hatırlatması, yeni bildirim türü `checklist_overdue`. Geriye uyumlu.

- **2026-12-22** — Firma verisinin kopyası: `rpc('export_tenant_data', {p_tenant_id, p_sensitive})` yalnızca Firma Sahibi ve web paneli içindir (son 15 dakikada şifreyle giriş ister, `28000`). Mobilde ekran önerilmez. Yasal metin sürümü 1.3. Geriye uyumlu.

- **2026-12-22** — Firma anonimleştirme: `tenants.owner_user_id` artık boş olabilir (yalnızca `status = 'anonymized'`). Anonimleştirilen firmanın üyelikleri silinir, yalnızca o firmaya bağlı hesaplar kapanır; mobil bu durumda oturumu kapatıp giriş ekranına dönmeli. Geriye uyumlu.

- **2026-12-22** — Raporlar: `rpc('employee_report')`, `rpc('leave_report')`, `rpc('document_ack_report')` (hepsi `{p_tenant_id}`; yetki gerekir, yalnızca okuma). Mobilde ekran önerilmez. Geriye uyumlu.

- **2026-12-22** — `rpc('overview', {p_tenant_id})`: ana sayfa özeti (`me`: onay, görev, evrak, zimmet sayıları; `firm`: yetkiye göre alanlar). Mobil ana ekran için kullanılabilir, geriye uyumlu, yalnızca okuma.

- **2026-12-22** — Süreçler: `rpc('my_checklist_tasks')`, `rpc('complete_checklist_task')`, bildirim türü `checklist_task`. Geriye uyumlu.

- **2026-12-22** — Masraf: yeni akış şablonu "Masraf talebi" mevcut talep formunu kullanır (liste, tarih, tutar, dosya, metin alanları); mobilde ek iş yok, fatura fotoğrafı mevcut dosya alanıyla yüklenir. Geriye uyumlu.

- **2026-12-22** — Evrak hatırlatmaları: bildirim türleri `document_reminder` ve `document_expiring`. Geriye uyumlu.

- **2026-12-22** — Evrak: `rpc('my_documents')`, `rpc('ack_document')`, `library` Storage alanı, bildirim türü `document_ack`. Geriye uyumlu.

- **2026-12-22** — Zimmet: `rpc('my_assets')`, `rpc('confirm_asset')`, bildirim türü `asset_assigned` (yukarıda, "Zimmet"). Geriye uyumlu.

- **2026-12-22** — Yeni akış şablonu "Ücretsiz izin talebi" (`unpaid_leave`): form alanları `tarih` (tarih aralığı), `aciklama`; mevcut talep formu olduğu gibi çizer, API değişmedi.

- **2026-12-22** — Yeni akış şablonu "Mazeret izni talebi" (`excuse_leave`): form alanları `tur` (liste), `tarih` (tarih aralığı), `aciklama`; mobilde mevcut talep formu bunu olduğu gibi çizer, API değişmedi.

- **2026-12-22** — `POST /v1/auth/change-password`: şifre artık kişinin kendi oturumuyla değiştirilir, oturum açık kalır; gerekirse yanıtta `sessionEnded: true` gelir (Giriş, 5. adım). Geriye uyumlu.

- **2026-12-22** — Bildirim türü `announcement_reminder` eklendi (duyuru hatırlatması). Zamanlı yayın mobilde değişiklik gerektirmez.

- **2026-12-22** — `my_announcements` yanıtına `summary` eklendi; duyuru push `data` alanına `announcementId` (ve kutlamada `celebration`) eklendi.

- **2026-12-22** — Otomatik kutlamalar: `rpc('celebrations')`, bildirim `kind: 'celebration'` (yukarıda, "Duyurular"). Duyurularda `birthday`, `hire`, `anniversary` türleri elle yazılamaz; mobilin listede bu türleri hâlâ çizebilmesi (eski kayıtlar) yeterli.

- **2026-12-22** — Duyuru metni Markdown alt kümesi oldu (`body`; şema değişmedi, eski düz metin geçerli) ve tür ikonları `brand/announcement-icons/` altına eklendi (yukarıda, "Duyurular"). Mobilin Markdown çizmesi ve ikonları paketlemesi gerekir.

- **2026-12-22** — Duyuru türü ve kapak: `my_announcements` ve `open_announcement` yanıtlarına `kind` alanı eklendi (yukarıda, "Duyurular"); kapak görselleri `brand/announcement-covers/`. Geriye uyumlu (yeni alan; eski duyurular `general`).

- **2026-12-22** — Duyurular (ilk parça): `my_announcements`, `open_announcement`, `ack_announcement` RPC'leri, `notifications.kind = 'announcement'` ve push (yukarıda, "Duyurular"). Geriye uyumlu.

- **2026-12-22** — İzin takvimi (F4.3): yeni RPC `leave_calendar(p_tenant_id, p_from, p_to)` (en çok 93 gün; satırlar: `employee_id`, `full_name`, `from_date`, `to_date`, `half`, `pending`, `run_id`; yalnızca görebildiğin kişiler, çalışan kendi iznini görür). İzin talebi şablonuna çakışma kuralı eklendi: aynı tarihlere başka açık ya da onaylı talep varsa talep reddedilir (`request_timeline` `rules_failed` içinde "Aynı tarihlerde başka izin talebi yok"). Geriye uyumlu.

- **2026-12-22** — Push deneme araçları: yeni `send_test_notification`, `my_push_devices`, `my_last_push` RPC'leri ve `notifications.kind = 'test'` (yukarıda, "Telefonda deneme"). Geriye uyumlu.

- **2026-12-22** — Yıllık izin talebi (PR F4.2): yeni akış şablonu `annual_leave` ve yönetmelik şablonu, talep formu alanları (yukarıda, "Yıllık izin bakiyesi"). Yeni RPC yok; `request_flows` ve `start_request` aynı. Geriye uyumlu.

- **2026-12-22** — Yıllık izin, ilk parça (PR F4.1): yeni tablo `leave_entries`, `rpc('employee_leave', { p_employee_id })` (yukarıda, "Yıllık izin bakiyesi"), yetkiler `employees.leave.view` ve `employees.leave.edit`, politika şablonu `annual_leave` (L-01…L-05). Geriye uyumlu, yeni uç.

- **2026-12-22** — Özel veri rızasında sürüm davranışı açıklığa kavuştu (yukarıda): yeni rıza metni eski rızayı geçersiz kılmaz. API değişmedi.

- **2026-12-22** — Expo push (PR F3): yeni `rpc('register_push_token', { p_token, p_platform })` ve `rpc('remove_push_token', { p_token })` (yukarıda, "Push bildirimi"). Geriye uyumlu, yeni uçlar.

- **2026-12-22** — E-postadan onay (PR F3): onay e-postası artık `https://api.motivera.app/v1/approval/{kod}` sayfasına bağlanır (tek kullanımlık, 3 gün). Yeni service_role RPC'leri `create_approval_link`, `approval_link_show`, `approval_link_decide` yalnızca BFF içindir. Mobil API değişmedi; mobil onay kararı yine `decide_approval` ile verilir.

- **2026-12-22** — Talep geçmişi (PR F3): yeni `rpc('request_timeline', { p_run_id })` (yukarıda, "Talep geçmişi"). Geriye uyumlu, yeni uç.

- **2026-12-22** — Mobil doküman eksiksiz hale getirildi: yeni bölüm "Talepler, onaylar, istisnalar ve bildirimler (Faz 2)" (uç tablosu, form alan tipleri ve `p_input` biçimleri, dosya yükleme adımları, bildirim türleri). Veri modeli tablosuna `notifications` ve `flow_templates` eklendi. API değişmedi.
- **2026-12-22** — Yeni yetki anahtarları firma sahibinin "Firma Sahibi" rolüne tetikleyiciyle kendiliğinden eklenir (sahip zaten tüm yetkilere sahiptir). Mobil `rpc('my_permissions')` sonucunda yeni anahtarlar görünür. Geriye uyumlu.
- **2026-12-22** — Akış şablonları ve test modu (PR F2.9): yeni tablo `flow_templates`, RPC'ler `create_flow_from_template`, `test_flow`, `check_flow_definition`. Yalnızca web paneli (`flows.manage`); mobilde değişiklik yok. `test_flow` hiçbir kayıt, bildirim ya da mesaj bırakmaz.
- **2026-12-21** — Akış editörü (PR F2.8): veritabanı değişikliği yalnızca `check_flow_definition` (web paneli). `definition.editor.positions` düzen verisidir, motor yok sayar; mobil akış tanımını okumaz. Mobilde değişiklik yok.
- **2026-12-21** — Giden kutusu göndericisi (PR F2.7): `claim_outbox`, `finish_outbox` (yalnızca service_role) ve BFF `POST /v1/cron/outbox` (Hostinger cron, her dakika). E-posta ve SMS bildirimleri gönderilir; push ve webhook bekler. Mobilde değişiklik yok.
- **2026-12-22** — Talep formunda yeni alan tipleri `file` ve `consent`. `file`: özel `request-files` Storage alanına `{tenant}/{employee}/{uuid}.{pdf|jpg|png|webp}` yoluna yükle (en fazla 10 MB), `start_request` girdisine yolu yaz. `consent`: `true` gönder (işaretsiz alanı hiç gönderme). Yeni tablo `flow_run_files` (yalnızca sunucu). Geriye uyumlu: mevcut formlar etkilenmez.
- **2026-12-22** — Personel belgeleri: yeni tablo `employee_documents` ve özel `documents` Storage alanı (PDF/JPEG/PNG/WebP, en fazla 10 MB). Çalışan kendi belgelerini okur. Yeni yetkiler `employees.documents.view/edit`. Geriye uyumlu.
- **2026-12-22** — Ekip içi sohbet (`chat_*` RPC'leri, `chat-files` Storage alanı, `tenants.chat_retention_months`) yalnızca web paneli içindir (`panel.access`); bildirim üretmez. Mobilde değişiklik yok. Geriye uyumlu.
- **2026-12-22** — Destek kayıtları (`support_*` ve `hq_support_*` RPC'leri, `support-files` Storage alanı) yalnızca web paneli ve HQ içindir; push üretmez. Mobilde değişiklik yok. Geriye uyumlu.
- **2026-12-21** — İstisna talebi: `rpc my_exceptions(p_tenant_id)` kişinin karar bekleyen istisna tekliflerini döner (`id`, `run_id`, `flow_name`, `violations[]` = `{id, label, detail}`, `due_at`). `rpc answer_exception(p_id, p_request, p_reason)`: `p_request=true` ve 5–500 karakter gerekçe ile istisna ister, `false` ile vazgeçer (`42501` başkasının teklifi, `22023` gerekçe/durum hatası). `notifications.kind` yeni değerler: `exception_offered`, `rules_rejected` (`data.violations`, süre dolduysa `data.expired`). `rpc my_approvals` girdisine istisna gerekçesi `input.exception_reason` olarak eklenir.
- **2026-12-21** — Talep başlatma: `rpc request_flows(p_tenant_id)` talep açılabilir akışları döner (`flow_id`, `name`, `form`, `defaults`); `form.fields[]` her alan için `key`, `label`, `type` (`text`, `number`, `money`, `date`, `date_range`, `list`, `person`), `required`, `options`, `show_if`, `prefill`. `rpc start_request(p_tenant_id, p_flow_id, p_input)` talebi açar ve çalışma id'sini döner; sunucu doğrular, hata `message` alanında Türkçe gelir (`22023` doğrulama, `23505` mükerrer, `53400` sınır/bekleme, `42501` yetkisiz). `rpc my_requests(p_tenant_id)` kişinin son 100 talebini ve durumunu döner. `show_if` yalnızca `{op: eq|ne, args: [{var: "input.<alan>"}, değer]}` biçiminde istemcide çözülür; diğerleri her zaman gösterilir, karar sunucudadır.
- **2026-12-21** — Uygulama içi bildirimler: yeni tablo `notifications` (`id`, `tenant_id`, `employee_id`, `kind`, `run_id`, `data`, `created_at`, `read_at`). Kişi yalnızca kendi satırlarını `select` edebilir ve yalnızca `read_at` alanını `update` edebilir (RLS). Mobil, listeyi `created_at desc` ile okur, okunmamış sayısı için `read_at is null` sayar ve Supabase Realtime (`postgres_changes`, tablo `notifications`) ile canlı alır. `kind` değerleri: `approval_requested`, `approval_reminder`, `approval_escalated`, `approval_decided`, `flow_failed`; metni istemci üretir. 90 gün sonra silinir. Mobilde ekran F2.5 ile gelir.
- **2026-12-21** — Onay süreleri (PR F2.4b): `flow_approvals` tablosuna `due_at`, `level`, `auto` eklendi; `status` artık `escalated` de olabilir (süre aşımında üst onaylayıcıya geçti). `my_approvals` yalnızca bekleyen onayları döner, değişmedi. Mobilde değişiklik yok.
- **2026-12-21** — Onay adımı (PR F2.4a): yeni tablo `flow_approvals`, `departments.manager_employee_id` ve RPC'ler `my_approvals(p_tenant_id)` (bekleyen onaylar: akış adı, talep eden, form verisi) ile `decide_approval(p_approval_id, p_approve, p_comment)` (`approved`, `rejected` ya da `pending` döner). Şimdilik yalnızca web paneli içindir; mobilin onay ekranı F2.5 ile gelir. Mobilde değişiklik yok.

- **2026-12-17** — Kurulum listesi (PR U3): `tenants.setup_hidden_at`, RPC'ler `setup_steps`, `set_setup_hidden`, `hq_setup_progress`. Yalnızca web paneli ve HQ; mobilde değişiklik yok.
- **2026-12-17** — HQ deneme SMS'i (`POST /v1/hq/sms/test`, yalnızca HQ) ve HQ iki adımlı doğrulamada kutulu kod girişi. Mobil uçlarda değişiklik yok.
- **2026-12-17** — Yönetmelik ekranı yenilendi (PR U2b): yalnızca web paneli. Kurallar konu başlıkları altında cümle olarak gösterilir; seçenekler `option_labels` adlarıyla yazılır. Mobil bir yönetmelik gösterirse aynı yolu izlemeli: `sentence` içindeki `{value}` yerine biçimlenmiş değer. Uçlarda değişiklik yok.
- **2026-12-17** — Yönetmelik şablonları (PR U2a): `policy_parameters`'a `topic`, `sentence`, `help`, `option_labels`; `policies.template_key`; yeni tablolar `policy_templates`, `policy_template_parameters`; RPC `create_policy_from_template`. Şimdilik yalnızca web paneli; çalışana yönetmelik gösterilince kural cümleleri kullanılabilir.
- **2026-12-17** — Onay diyalogları (PR U1): yalnızca web panelleri. Mobil uygulamada aynı kural önerilir: soru başlığı, "Ne olacak" maddeleri, hassas işlemde onay kutusu. Uçlarda değişiklik yok.
- **2026-12-17** — Çalışma takvimi (PR F2.3): yeni tablolar `holidays` (Türkiye resmi tatilleri, herkes okur), `work_calendars`, `calendar_exceptions` (firma üyeleri okur), `employees.work_calendar_id`, yetki `calendars.manage`. İzin ve talep formlarında iş günü göstermek için okunabilir; mevcut uçlarda değişiklik yok.
- **2026-12-17** — Yönetmelik ekranı (PR F2.2b): yalnızca web paneli. `policy_parameters` ve `policy_parameter_overrides` yazma kuralları eyleme göre ayrıldı (davranış aynı). Mobilde değişiklik yok.
- **2026-12-17** — Giriş uçları (`/v1/auth/mobile/login`, `/v1/auth/login`) tanınmayan bir Supabase Auth hatasında artık `500` yerine `503 { "error": "unavailable" }` döner. Supabase Auth SMS göndermez: doğrudan `signUp({ phone })` veya `signInWithOtp({ phone })` reddedilir (mobil bunları kullanmaz). Geriye uyumlu.
- **2026-12-17** — Yönetmelik ve parametreler (PR F2.2a): yeni tablolar `policies`, `policy_versions`, `policy_parameters`, `policy_parameter_overrides`, yetkiler `policies.view`, `policies.manage`. Şimdilik yalnızca web paneli içindir. Mobilde değişiklik yok.
- **2026-12-17** — Flow motoru çekirdeği (PR F2.1): yeni tablolar `flows`, `flow_versions`, `flow_runs`, `flow_run_steps` ve yetkiler `flows.view`, `flows.manage`. Şimdilik yalnızca web paneli içindir; mobilin talep açma ve onay uçları F2.4 ve F2.5 ile gelecek. Mobilde değişiklik yok.
- **2026-12-17** — Çalışma takvimi paneli (PR F2.3b): veritabanı değişikliği yok. Personel kartındaki `work_calendar_id` artık panelden seçilir. Mobilde değişiklik yok.
- **2026-12-16** — Kayıt yapı açmaz: firma sahibinin kartında `position_id`, `organization_id` boş olabilir (yukarıda `employees`). Firma sahibi mobilde kayıttaki telefon ve kayıt şifresiyle girer (ilk giriş kodu gerekmez). Kayıtta yalnızca "Firma Sahibi" rolü açılır. Geriye uyumlu: boş değer okumaya hazır olun.
- **2026-12-16** — Sürüm kontrolü (PR 2.4f): yeni `GET /v1/mobile/config` (yukarıda, "Sürüm kontrolü"). Geriye uyumlu.
- **2026-12-16** — Aydınlatma metni (PR 2.4e): yeni tablo `tenant_legal_texts`, yeni `rpc('accept_privacy_notice')`, `employee_consents.kind` artık `privacy_notice` da olabilir (yukarıda). Özel veri rıza metni de aynı tablodan okunur. Geriye uyumlu.
- **2026-12-16** — Mobil Turnstile sayfası: `https://motivera.app/mobil/dogrulama` (yukarıda, "Güvenlik doğrulaması"). Kod isteğinde IP sınırı saatte 10 olarak netleşti (karar §16). API değişmedi.
- **2026-12-16** — Şifremi değiştir (PR 2.4d): yeni `POST /v1/auth/change-password` (Giriş, 5. adım). Geriye uyumlu.
- **2026-12-16** — Şifremi unuttum (PR 2.4c): yeni `POST /v1/auth/mobile/forgot-password` (yukarıda, 4. adım). Kod girişi ve şifre belirleme ilk girişle aynı uçlardır. Geriye uyumlu.

- **2026-12-16** — Kendi kartım (PR 2.4b): kart sahibi rolsüz kendi `employees`, `employee_personal`, `employee_languages`, `employee_certificates` satırlarını ve fotoğrafını okur; dil ve sertifikalarını düzenler; yeni `rpc('set_my_emergency_contact')`. Geriye uyumlu.

- **2026-12-16** — Doküman: "Mobil uygulamaya başlarken" bölümü eklendi. Karar: mobilde şifremi unuttum SMS koduyla (uç PR 2.4c'de). API değişmedi.

- **2026-12-16** — Mobil giriş BFF üzerinden (PR 2.4a): yeni `POST /v1/auth/mobile/login`, `POST /v1/auth/mobile/resend-code` (yukarıda). Mobil artık `signInWithPassword` çağırmaz; BFF'in verdiği oturumu `setSession` ile kullanır. `rpc('employee_account')` sonuna `login_phone_differs` eklendi (yalnızca web). Web için `POST /v1/tenants/{slug}/employees/{id}/login-phone`. `temp-login` kalır. Geriye uyumlu.

- **2026-12-16** — Bir numara, bir kişi: yeni `rpc('phone_in_use', {p_tenant_id, p_phone, p_employee_id?, p_email?})` (yalnızca web paneli kart formu). Şifresi belirlenmemiş hesapta karttaki numara değişince `auth.users.phone` da değişir; mobil telefonla girişte kartın güncel numarası geçerlidir. Mobil ilk girişte ek doğrulama sorusu yoktur. Geriye uyumlu.

- **2026-12-16** — SMS teslim raporu: `rpc('employee_account')` sonuna `sms_status` sütunu eklendi (`accepted`, `delivered`, `undelivered` veya boş; yalnızca web paneli kullanır). Yeni sunucu uçları `POST /v1/hooks/iletimerkezi/{token}` (İleti Merkezi'nden gelir, mobil kullanmaz). Geriye uyumlu.

- **2026-12-16** — SMS sağlayıcısı İleti Merkezi (BFF `sendSms()`): Supabase Auth Send SMS hook'u ve hesap bildirimi artık SMS gönderebilir. Mobil API değişmedi.

- **2026-12-15** — Organizasyon yapısının Excel'den aktarımı: yeni `rpc('import_org_structure', { p_tenant_id, p_plan })` (yalnızca panel, `org.edit`). Mobil için değişiklik yok; tablolar aynı.

- **2026-12-15** — Disiplin kayıtları: yeni tablo `employee_discipline` (`id`, `tenant_id`, `employee_id`, `kind`, `issued_on`, `ends_on`, `has_note`), `employees.discipline.view` ile okunur; açıklama yalnızca `rpc('discipline_note', { p_id })` ile açılır (denetlenir). Yazma yalnızca `save_discipline_record` / `delete_discipline_record` ile; mobilde yazma yok. Yeni yetkiler `employees.discipline.view/edit`. Geriye uyumlu.
- **2026-12-15** — Excel'den personel aktarımı (PR 2.3): yalnızca web paneli için BFF ucu `POST /v1/tenants/:slug/employees/import`. Veri modeli değişmedi; mobil etkilenmez.
- **2026-12-15** — Firma özel alanları (PR 2.2b-2): yeni salt okuma tablo `custom_fields`; `employees` ve `employee_personal` `custom` (jsonb) sütunu aldı; yeni yetki `employees.fields.manage`. Mobilde yazma yok. Geriye uyumlu.
- **2026-12-15** — Kartın kalan standart bölümleri (PR 2.2b-1): `employees` ve `employee_personal` yeni sütunlar aldı; yeni salt okuma tablolar `salary_bands`, `cost_centers`, `employee_languages`, `employee_certificates` (yukarıda). Mobilde yazma yok. Geriye uyumlu.
- **2026-12-15** — Rol kapsamları (PR 2.7): `role_assignments.scope_type`/`scope_id` artık dolu olabilir; `permissions.scopable` sütunu eklendi. `employees`, `employee_personal`, `employee_consents` ve kart RPC'leri (`employee_payroll`, `employee_special`, `employee_account`) kapsama göre süzülür. Geriye uyumlu: mevcut atamalar `tenant` kapsamındadır.

- **2026-12-15** — Koltuk senkronu (PR 1.6c): yalnızca BFF cron ve `seat_drift()` (service_role). Mobil API değişmedi.

- **2026-12-15** — Özel nitelikli veri ve rıza (PR 2.2a-2): yeni mobil uçlar `rpc('give_special_consent')`, `rpc('withdraw_special_consent')` ve okunur tablo `employee_consents` (yukarıda). Web için `rpc('employee_special')`, `set_employee_special`, `record_paper_consent`, `withdraw_employee_consent` ve `tenants.special_data_enabled`. Yeni yetki anahtarları `employees.special.view`, `employees.special.edit`. Geriye uyumlu.

- **2026-12-15** — Ücret ve banka bilgileri (PR 2.2a-1): yeni `rpc('employee_payroll')`, `rpc('reveal_employee_payroll')`, `rpc('set_employee_payroll')`, `rpc('set_employee_salary')`, `rpc('delete_employee_salary')` ve `tenants.payroll_data_enabled`; yalnızca web paneli. Yeni yetki anahtarları `employees.payroll.view`, `employees.payroll.reveal`, `employees.payroll.edit`. Değerler `private` şemasında şifreli; mobil okumaz. Mobil sözleşmede değişiklik yok.

- **2026-12-15** — Panel erişimi yalnızca rol (PR 2.5d): `member_invitations` tablosu, `invite_check`, `add_invited_member`, `create_member_invitation`, `accept_member_invitation` ve BFF `POST /v1/tenants/{slug}/employees/{id}/access`, `POST /v1/tenants/{slug}/invitations/accept` kaldırıldı (mobil hiçbirini kullanmıyordu). Yeni `rpc('panel_employee_ids')` yalnızca web. Mobil sözleşmede kırıcı değişiklik yok.

- **2026-12-15** — Kartla hesap açılışı (PR 2.5c): yeni uçlar `POST /v1/auth/temp-login`, `POST /v1/auth/set-password` (yukarıda). Yeni hesapların `auth.users.phone` alanı kartın cep telefonudur. `private.temp_codes` istemciden okunmaz. Web paneli için `POST /v1/tenants/{slug}/employees`, `.../employees/{id}/temp-code`, `.../account-notices` ve `rpc('employee_account')`, `rpc('unnotified_account_count')`; mobil kullanmaz. Geriye uyumlu.

- **2026-12-15** — Karttan panel daveti (PR 2.5b): eski `POST /v1/tenants/{slug}/invitations` kaldırıldı, yerine kart temelli uç geldi. Her firma üyesinin bir personel kartı vardır. Yeni web tablosu `member_invitations` (mobil okumaz). Mobil sözleşmede kırıcı değişiklik yok.

- **2026-12-15** — Tek kimlik (PR 2.5a): `employees.user_id` (kartın giriş hesabı) ve `employees.hire_date_verified`. Yetkililer de mobile personel olarak girer; web paneli yalnızca `panel.access` yetkisiyle açılır. Personel ayrılınca firmadaki üyeliği düşer. Geriye uyumlu.
- **2026-12-15** — Personel kartı çekirdeği (PR 2.1a): yeni salt okuma tablolar `employees`, `employee_personal`, görünüm `employee_managers`, Storage alanı `avatars`. Yeni yetki anahtarları `employees.view`, `employees.create`, `employees.edit`, `employees.personal.view`, `employees.personal.edit`. Değişiklikleri `tenant:{id}:access` kanalı duyurur. Mobilde yazma yok. Geriye uyumlu.
- **2026-12-15** — Pozisyon kadrosu: `positions.headcount` (isteğe bağlı, salt okuma). Pozisyon artık tek koltuk değil, birden çok çalışanın atanabildiği bir unvandır. Geriye uyumlu: yeni alan eklendi, mevcut alanlar değişmedi.
- **2026-12-15** — Organizasyon yapısı (PR 1.8): yeni salt okuma tablolar `organizations`, `locations`, `departments`, `teams`, `positions`. Değişiklikleri aynı `tenant:{id}:access` kanalı duyurur (yük: `{ table }`). Yeni yetki anahtarı `org.edit` (yalnızca web paneli). Geriye uyumlu.
- **2026-12-14** — Yetkililer ve roller (PR 1.3b): yeni `user_profiles` tablosu (okuma), `rpc('my_permissions')`, firma başına özel Realtime kanalı `tenant:{id}:access`. Şifre değişince giriş kilidi kalkar. Yeni ayrılmış firma adresi: `davet`. Geriye uyumlu; mevcut mobil çağrılar değişmez.
- **2026-12-14** — Web paneli girişi (PR 1.3a): yeni BFF uçları ve `public.panel_access(slug)`; giriş kilidi tablosu `private.login_failures` istemciden okunmaz. Yeni ayrılmış firma adresleri: `dogrula`, `sifre-yenile`, `sifremi-unuttum`. Mobil sözleşmede değişiklik yok.

- **2026-12-14** — Supabase Auth CAPTCHA açıldı: mobil Auth çağrıları Turnstile token'ı göndermeli. SMS hook ucu eklendi (sağlayıcı yok, 503). Yeni tablo `tenant_signups` mobilden okunmaz. Şifre kuralı: en az 10 karakter, büyük/küçük harf ve rakam.
- **2026-12-14** — RLS okuma politikaları birleştirildi, indeks eklendi. Mobil sözleşmede değişiklik yok.
- **2026-12-14** — Yetki çekirdeği: `tenants` alanlarına `status`, `owner_user_id`, `trial_ends_at`; yeni `permissions`, `roles`, `role_permissions`, `role_assignments` (salt okuma). Kırıcı değişiklik yok.
- **2026-12-14** — İlk sürüm: `tenants`, `tenant_members` (salt okuma, RLS). BFF `GET /health`.
- **2026-12-25** — Duyuru eki: yeni RPC `announcement_file` ("Duyurular" bölümü). Masraf satırında isteğe bağlı `vat`. Yeni bildirim türleri `chat_mention` ve `quota_over` (push gitmez). Eski sürümler etkilenmez.
- **2026-12-25** — Pozisyonu olmayan çalışanın (ör. kayıtla açılan firma sahibi) karttaki doğrudan yöneticisi artık `employee_managers` görünümünde ve onay akışlarında geçerli. Alan ve uç değişmedi. Geriye uyumlu.
- **2026-12-26, saat dilimi:** veritabanı `Europe/Istanbul` saatinde çalışır. REST yanıtlarındaki zaman damgaları `+00:00` yerine `+03:00` ile gelir (aynı an); metin karşılaştırmayın, tarihe çevirin. "Bugün" kontrolleri Türkiye gününe göredir.
- **2026-12-26** — Personel listesi okuma kuralı hızlandırıldı. Kimin neyi gördüğü, alanlar ve uçlar değişmedi. Geriye uyumlu.
- **2026-12-26** — Mobil doğrulama sayfası isteğe bağlı `?dil=` alır (yukarıda, "Güvenlik doğrulaması"). Geriye uyumlu.
- **2026-12-26** — `GET /v1/messages/:lang` listesine güvenlik doğrulaması ve SMS reddi mesajları eklendi. Geriye uyumlu.
- **2026-12-26** — Personel listesi: `rpc('unnotified_account_ids')` eklendi; `POST /v1/tenants/{slug}/account-notices` isteğe bağlı `{ ids }` alır. Yalnızca web paneli kullanır; mobil etkilenmez. Geriye uyumlu.
- **2026-12-27** — Zimmet: `employee_assets` yanıtına `return_condition` eklendi (yukarıda, "Zimmet"); `my_assets` ve `confirm_asset` değişmedi. `overview` yanıtındaki `firm.assets_with_leavers` artık işten ayrılacak (`leaving`) kişileri de sayar. Geriye uyumlu.
- **2026-12-28** — Performans: yeni dönem alanları, `perf_ack`, `perf_save_plan`, aşama geri alma, yeni bildirim türü `performance_reminder` (yukarıda, "Performans"). Geriye uyumlu.
- **2026-12-29** — Firma profili: `tenant_profiles.neighborhood`, `reference_items` içinde yeni `tax_office`, `nace` ve `hazard` listeleri, `save_national_id` (yalnızca firma sahibi). Yalnızca web paneli kullanır; mobil etkilenmez. Geriye uyumlu.

## 2026-12-29: herkese açık paket listesi

`GET https://api.motivera.app/v1/plans` (oturumsuz): tanıtım sitesi için yayındaki paketlerin adı, fiyatı (kuruş), sınırları ve modülleri. Yalnızca ekleme; mobil uygulamanın bir değişiklik yapması gerekmez.

## 2026-12-29: işten ayırma

- Yeni yetki anahtarı `employees.offboard` (`my_permissions` listesinde görünür). Yalnızca ekleme.
- "Ayrılış sürecinde" (`leaving`) olan kişi, son günün ertesinde sunucuda kendiliğinden `left` olur ve erişimi kapanır. Uygulama bunu zaten "ayrılmış hesap" gibi karşılar; yeni bir ekran gerekmez.

## 2026-12-29: personel kartı okumaları

`rpc('card_delegation')` ve `rpc('card_pending_documents')` yalnızca web panelindeki personel kartı içindir; mobil uygulamada değişiklik gerekmez. Yalnızca ekleme.
