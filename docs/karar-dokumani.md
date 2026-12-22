# Motivera APP — Karar ve Kurulum Dokümanı

**Sürüm:** 1.7 · **Tarih:** 14.12.2026 · **Durum:** Onaylandı, geliştirmeye hazır

Bu doküman, Motivera APP için alınan tüm ürün ve teknik kararların tek referansıdır. Geliştirme bu dokümana göre yapılır. Değişen kararlar burada güncellenir.

**1.2 değişiklik özeti:** SMS/OTP için Spechy kullanılmayacak (Spechy yalnızca sesli arama). SMS sağlayıcısı açık karardır, bkz. 2.5. Aşağıdaki 1.1 özeti geçerlidir.

**1.7 değişiklik özeti:** Çelişkiler giderildi: HQ ve Firma Paneli ayrı derlemedir (§2). Marka kimliği kararı kapandı (Açık Karar 5); renklerde logo SVG değerleri esastır. Avans yönetmeliği parametre sayısı 26 olarak düzeltildi. Adım 0 kararları: kodda kiracı adı `tenants` / `tenant_id`, arayüzde "Firma"; dağıtım `deploy/<app>` dalları ile; RLS testleri ilk müşteri verisine kadar canlı veritabanında işlem içinde (rollback); Sentry ilk müşteriden önce eklenir.

**1.6 değişiklik özeti:** Tek ortam kararı: yalnızca canlı Supabase projesi **Motivera SaaS APP** kullanılır, staging yoktur. Yükleme göstergesi konusu dokümandan çıkarıldı.


**1.4 değişiklik özeti:** Giriş kuralı netleşti (personel yalnızca mobil: telefon + şifre, SMS yalnızca ilk girişte; web panelleri yalnızca yetkili kullanıcılar, e-posta + şifre). Tanıtım sitesi için Next.js önerisi. Tasarım ilkesi ve araçları (2.6), referans dosyalar (2.7), araç güvenlik kuralları (2.8) eklendi. Üç siteyi ayrı derleme olarak yayınlama ve Polar ödeme kararları 1.3'te işlendi.

**1.1 değişiklik özeti:** Geliştirme ortamı **Claude Code**'dur. Proje sıfırdan geliştirilir. Web uygulaması **Hostinger (Node.js)** üzerinde yayınlanır. Veritabanı, kimlik doğrulama, gerçek zamanlı kanallar ve dosya depolama **Supabase** üzerindedir (yeni, sıfırdan açılan projeler). Yeni bölümler: 2.1 (Teknoloji yığını), 2.2 (Geliştirme süreci), 2.3 (Ortamlar ve yayın), 2.4 (Flow motoru çalışma altyapısı), 2.5 (SMS / OTP altyapısı, sağlayıcı seçilmedi), 22 (Operasyonel ve teknik ek kararlar). Güncellenen bölümler: 0, 1, 2, 3, 13, 19, 20, 21.

---

## 0. Vizyon

Motivera APP; izin, talep, avans, duyuru, evrak, zimmet ve organizasyon şeması gibi işletme içi süreçleri dijitalleştiren çok kiracılı bir SaaS ürünüdür. Bu süreçler bugün çoğunlukla kâğıtla ve enerji israfıyla yürütülüyor.

**Temel vaat:** İşletmeler kod yazmadan kendi organizasyon yapılarını kurar, süreçlerini görsel akışlarla (flow) otomasyona bağlar. İnsan onayı sadece gerçekten gerektiğinde devreye girer.

**Ürünün üç ilkesi:**
1. **Her şey flow üzerinden çalışır.** Modüller sabit kodlu değildir: *Modül = Form + Veri + Yönetmelik parametreleri + Flow*.
2. **Tam dinamik.** Koşulları, parametreleri, rolleri, alanları ve akışları kiracı belirler. Kodda firmaya özel kural bulunmaz.
3. **Gerçek zamanlı.** Tüm sistemde değişiklikler sayfa yenilemeden anında yansır.

---

## 1. Ürün Bileşenleri

| Bileşen | Kullanıcı | Teknoloji | Adres |
| --- | --- | --- | --- |
| **HQ Paneli** | Motivera ekibi. Tüm SaaS'ın yönetildiği merkez | Web (React + Vite, Hostinger'da yayınlanır) | `hq.motivera.app` |
| **Firma Paneli** | Firmaların idari kadroları (İK, Finans, yöneticiler) | Web (React + Vite, Hostinger'da yayınlanır) | `panel.motivera.app/{firma-slug}` |
| **Mobil Uygulama** | Çalışanlar ve mobil kullanan yöneticiler | **Expo (React Native)**, ayrı kod tabanında geliştirilir | App Store / Google Play |
| **Tanıtım Sitesi** | Ziyaretçiler | Web (Next.js önerilir, SEO için; Hostinger'da ayrı site. Adım 0'da onaylanır) | `motivera.app` |

### Hazır altyapı
- **Domain ve hosting:** Hazır. Hostinger'da sınırsız web sitesi ve Node.js desteği mevcut. Web uygulamaları ve tanıtım sitesi buradan yayınlanır (bkz. 2.3).
- **Resend:** Domain doğrulaması yapıldı. Tüm sistem e-postaları buradan gönderilir.
- **Spechy Voice:** 0850 numara, dahililer ve IVR kuyrukları hazır. Yalnızca Motivera'nın kendi operasyonu için (HQ: destek hattı, IVR) kullanılır; firmalara sunulan bir özellik değildir (karar 2026-12-14). **Spechy SMS/OTP altyapısı sunmaz**, bu yüzden SMS ve OTP için İleti Merkezi kullanılır (karar 2026-12-16, bkz. 2.5).

---

## 2. Teknik Mimari ve İlkeler

- **Tek kod tabanı (monorepo), tek backend.** HQ ve Firma Paneli ayrı uygulamalardır, her biri kendi derlemesi ve adresiyle yayınlanır (bkz. 2.3); ortak kodu `packages/shared` ve `packages/ui` üzerinden paylaşır. Expo uygulaması aynı backend'e bağlanır.
- **Adlandırma:** Kodda ve veritabanında kiracı `tenants` / `tenant_id` olarak adlandırılır (İngilizce). Arayüzde ve dokümanda "Firma" denir; bu dokümandaki `firma_id` ifadeleri kodda `tenant_id` karşılığıdır.
- **Kiracı izolasyonu:** Tüm veriler `firma_id` ile ayrılır ve veritabanı seviyesinde satır bazlı güvenlikle (RLS) korunur. URL bir güvenlik katmanı değildir.
- **Gerçek zamanlı (real-time):** HQ'da veya firma içinde yapılan her işlem ilgili ekranlara anında yansır: paket değişikliği, kilitleme, yeni talep, onay, duyuru, yetki değişikliği. Web ve mobil aynı gerçek zamanlı kanalları kullanır. Yetki ve paket değişiklikleri açık oturumlara da anında uygulanır.
- **Versiyonlu API:** Mobil uygulama için kararlı ve versiyonlu bir API kullanılır. HQ'dan "desteklenen minimum mobil sürüm" ayarlanır, eski sürüme zorunlu güncelleme uyarısı gider.
- **Sunucu tarafı doğrulama:** Tüm yönetmelik kuralları ve yetki kontrolleri sunucuda yapılır. İstemci tarafı atlatılsa bile kural delinemez.
- **Çoklu dil altyapısı:** Başlangıç dili Türkçe. Tüm metinler çeviri altyapısıyla yazılır, İngilizce sonradan eklenir.
- **Zaman:** Varsayılan saat dilimi Europe/Istanbul. Firmanın çalışma takvimi ve resmi tatiller tüm süre hesaplarında dikkate alınır.
  - **Çalışma takvimi (karar 2026-12-17, PR F2.3):** Türkiye resmi tatillerini Motivera tutar (`holidays`; 2026–2027 yüklü, sonraki yıllar migration ile eklenir). Arife günlerinde çalışma 13:00'te biter. Tüm firmalar bu listeyi kendiliğinden kullanır.
  - **Panel ekranı (PR F2.3b):** `/{firma}/takvim`, menüde Şirket altında; `calendars.manage` olan görür ve düzenler. Üç sekme: Çalışma düzeni (takvimler; gün başına bir saat aralığı ve tüm günlere ortak isteğe bağlı öğle arası, varsayılan takvim), Özel günler (köprü günü, tatil gününde çalışma; tüm takvimlere ya da birine), Resmi tatiller (salt okunur). Personel kartında "Çalışma takvimi" seçilir, boşsa varsayılan takvim geçerlidir. Bir günde ikiden çok aralık (bölünmüş vardiya) ekranda yoktur.
  - Firma birden çok takvim tanımlar (`work_calendars`; ör. "Merkez Ofis 09–18", "Fabrika, Cumartesi yarım gün"), biri varsayılandır. Takvim, haftanın her günü için çalışma aralıklarını tutar; öğle arası iki aralıkla gösterilir.
  - Personel kartında takvim seçilebilir (`employees.work_calendar_id`); seçilmezse firmanın varsayılanı, firma hiç takvim tanımlamadıysa Pazartesi–Cuma 09:00–18:00 geçerlidir.
  - Firma kendi günlerini ekler veya resmi bir tatili çalışılan güne çevirir (`calendar_exceptions`; tüm takvimlere ya da tek takvime). Öncelik: takvimin kendi istisnası, firma geneli istisna, resmi tatil, haftalık program.
  - Sunucu fonksiyonları: `add_work_time` (iş saati SLA'ları için, §8.2) ve `add_work_days` (ör. P-16 "5 iş günü"). Yetki: `calendars.manage`; takvimleri firmanın tüm üyeleri okur.
- **Denetim kaydı:** Kritik her işlem için kim, ne, ne zaman, eski ve yeni değer kaydedilir. Personel verisi taşıyan tablolarda değer değil, yalnızca değişen alan adları yazılır. Eski ve yeni değerler API'den okunamaz (2026-12-22): ekranlar yalnızca alan adlarını ve kapsamı taşıyan `detail` sütununu görür, değerlere yalnızca veritabanı yöneticisi ulaşır.

### 2.1 Teknoloji yığını

| Katman | Karar | Not |
| --- | --- | --- |
| **Veritabanı** | Supabase Postgres | RLS, tarihli geçmiş tabloları, denetim kaydı |
| **Kimlik doğrulama** | Supabase Auth | Kişi başına tek hesap, personel kartına bağlı (bkz. §6). Mobil: personel kartı olan herkes, telefon + şifre, SMS kodu yalnızca ilk girişte (İleti Merkezi, bkz. 2.5). Firma Paneli: `panel.access` yetkisi olanlar, e-posta + şifre. HQ: yalnızca Motivera ekibi, e-posta + şifre |
| **Gerçek zamanlı** | Supabase Realtime | Web ve mobil aynı kanallar |
| **Dosya depolama** | Supabase Storage | Avatar, evrak, ekler. Kiracı bazlı klasör ve politika |
| **Web ön yüz** | React + TypeScript + Vite, Tailwind, shadcn/ui | Sıfırdan, Claude Code ile geliştirilir |
| **Sunucu mantığı (BFF)** | Node.js (Hostinger) | Webhook alma, e-postadan onay linkleri, Resend, SMS sağlayıcısı ve Spechy (sesli) çağrıları, mobil API'nin ince katmanı |
| **Flow motoru çalıştırıcısı** | Bkz. 2.4 | Kalıcı çalışma gerektirir, paylaşımlı hosting'e güvenilmez |
| **Mobil** | Expo (React Native), EAS Build / EAS Update | Ayrı depo |
| **E-posta** | Resend | Hazır |
| **SMS / OTP** | İleti Merkezi | Karar 2026-12-16, bkz. 2.5 |
| **Sesli arama** | Spechy Voice | Hazır |
| **Bot koruması** | Cloudflare Turnstile | Bölüm 16 |
| **Hata izleme** | Sentry: organizasyon AB veri bölgesinde (Frankfurt), session replay kapalı | Bölüm 22 |

**Supabase projesi:** Sıfırdan açıldı: **Motivera SaaS APP**, Frankfurt bölgesinde. Başlangıçta **ücretsiz plan** kullanılır: otomatik yedek ve PITR yoktur (bkz. 19); Pro'ya geçiş zamanı açık karardır (Açık Karar 7). Bölgenin KVKK açısından son değerlendirmesi bkz. 17. HQ paneli, firma paneli, BFF ve mobil uygulama aynı Supabase projesini kullanır.

### 2.2 Geliştirme süreci (Claude Code)

- **Tek kaynak depo (monorepo):** `apps/site` (tanıtım sitesi, `motivera.app`), `apps/hq` (HQ paneli), `apps/panel` (Firma Paneli), `apps/bff` (Node.js sunucu), `packages/shared` (tipler, doğrulama şemaları, yetki anahtarları), `supabase/` (migration'lar, RLS politikaları, seed), `docs/` (bu doküman, `docs/mobile/`). Expo uygulaması ayrı depoda kalır.
- **CLAUDE.md:** Kök dizinde tutulur. İçerik: bu dokümanın özeti ve bağlantısı, teknoloji yığını, klasör yapısı, kodlama kuralları, test ve yayın komutları, "firmaya özel kural koda yazılmaz" ilkesi, **"backend'de her değişiklikte `docs/mobile/` aynı anda güncellenir"** kalıcı kuralı.
- **Veritabanı değişiklikleri:** Sadece migration dosyası ile yapılır. Panelden elle şema değişikliği yapılmaz. Her migration kendi RLS politikasını ve testini içerir.
- **Test zorunluluğu:** Her tablo için RLS testi (başka kiracının verisi okunamaz/yazılamaz), yetki kontrolü testleri, flow motoru birim testleri.
- **Git akışı:** `main` korumalı, özellik dalları, pull request ile birleştirme. Claude Code'un yaptığı değişiklikler de PR üzerinden gözden geçirilir.
- **Gizli anahtarlar:** `.env` dosyaları depoya girmez. Supabase `service_role` anahtarı yalnızca sunucu tarafında (BFF, worker) durur, asla web paketine girmez.
- **İş akışı:** Yol haritasındaki her adım küçük görevlere bölünür. Her görev: migration → API/sunucu mantığı → arayüz → test → mobil doküman güncellemesi sırasıyla ilerler.

### 2.3 Ortamlar ve yayın (Hostinger)

- **Ortam:** Tek ortam kullanılır. Geliştirme doğrudan **Motivera SaaS APP** Supabase projesi ve canlı alt alan adları üzerinde yapılır. Şema değişiklikleri yalnızca migration dosyalarıyla yapılır. Riski bilinçli olarak kabul edilmiştir (canlı veritabanında hata geri alınmayabilir), bu yüzden silme/sıfırlama işlemleri onaya bağlıdır ve veri girmeye başlamadan önce yedekleme planı (PITR) devreye alınır.
- **Web yayını (üç ayrı site):** `motivera.app` (tanıtım sitesi), `hq.motivera.app` (HQ paneli) ve `panel.motivera.app` (Firma Paneli) birbirinden bağımsız üç uygulamadır; her biri kendi derlemesi ve Hostinger sitesiyle yayınlanır, ortak kod `packages/shared` ve ortak arayüz paketinden gelir. HQ ile Firma Paneli ayrı olduğu için yetkisiz kullanıcı HQ adresini hiç görmez. `panel.motivera.app/{firma-slug}` yolunun çalışması için tüm yolların `index.html`'e yönlendirilmesi (SPA rewrite kuralı) gerekir.
- **Hazır olan altyapı:** Hostinger Node.js destekli paket satın alındı ve Claude hesabına bağlandı; GitHub deposu hazır ve Hostinger ile GitHub bağlantısı kuruldu; Resend hazır; Polar entegrasyonu bağlandı.
- **Node.js (BFF):** Hostinger'ın Node.js uygulaması olarak ayrı bir alt alan adında çalışır (ör. `api.motivera.app`). `api` slug'u zaten ayrılmış listededir.
- **CI/CD:** GitHub Actions ile test → derleme → dağıtım. Actions yalnızca değişen uygulamayı derler ve çıktısını o uygulamanın `deploy/<app>` dalına iter; her Hostinger sitesi kendi dalını Git entegrasyonuyla otomatik dağıtır. SSH/FTP anahtarı gerekmez. Geri dönüş (rollback) için `deploy/<app>` dalındaki önceki commit'e dönülür.
- **RLS testleri:** İlk müşteri verisi girilene kadar canlı veritabanında, her test bir işlem (transaction) içinde çalışıp geri alınarak (rollback) koşar. İlk müşteri verisinden önce yerel Docker ortamına taşınır.
- **Önemli sınırlar (Hostinger planında doğrulanacak):** Paylaşımlı Node.js barındırmada işlem sayısı, bellek ve süre sınırları vardır, arka planda sürekli çalışan süreçler ve kalıcı WebSocket bağlantıları garanti değildir. Bu yüzden gerçek zamanlı kanallar tarayıcıdan doğrudan Supabase Realtime'a bağlanır, Hostinger üzerinden geçmez. Flow motoru Hostinger paylaşımlı Node.js'e bağımlı kurulmaz (bkz. 2.4).
- **Büyüme eşiği:** Pilot sonrası yük arttığında BFF ve worker, Hostinger VPS'e veya benzeri bir sunucuya taşınır. Mimari bu taşımayı kod değişikliği gerektirmeden mümkün kılacak şekilde (ortam değişkenleri, konteyner uyumlu) yazılır.

### 2.4 Flow motoru çalışma altyapısı

Flow'lar günlerce bekleyebilir (onay, süre, tarih), bu yüzden motor, web sunucusunun yaşam döngüsünden bağımsız olmalıdır.

- **Durum Postgres'te:** Her flow çalışması, adım durumu, bekleme zamanı ve "sıradaki çalışma zamanı" veritabanında saklanır. Sunucu yeniden başlasa kayıp olmaz.
- **İş kuyruğu:** Veritabanı tabanlı kuyruk (ör. `pgmq` veya `FOR UPDATE SKIP LOCKED` ile kendi kuyruk tablosu). Aynı adım iki kez çalışmaz (idempotent adım kimliği).
- **Tetikleme:** Zamanlayıcı (`pg_cron`) kuyruğa vadesi gelen işleri düşürür. İşleri Supabase Edge Function'lar veya ayrı bir Node worker işler.
- **Karar (2026-12-16, Açık Karar 8): motor Postgres'in içinde çalışır; akış yarıda kalamaz.**
  - **Adım geçişi tek işlemdir:** Bir adımın sonucu, akışın yeni durumu ve sıradaki işin kuyruğa yazılması aynı veritabanı işleminde (transaction) olur. İşlem ya tamamen olur ya hiç olmaz; "onay verildi ama sonraki adım başlamadı" durumu oluşamaz.
  - **Çalıştıran:** Onay, ret, form gönderme gibi kullanıcı işlemleri ilk adımı kendi RPC işleminde hemen yürütür. Vadesi gelen işleri (süre, tarih, SLA, eskalasyon) `pg_cron` her dakika SQL fonksiyonuyla işler. Ağ çağrısı yoktur, yani yarıda kesilecek bir HTTP isteği de yoktur. Edge Function ve sürekli çalışan Node worker motorun parçası değildir.
  - **Kilit ve kurtarma:** İşler `FOR UPDATE SKIP LOCKED` ve süreli kilitle (`locked_until`) alınır. Yarıda kesilen işlemin kilidi süresi dolunca kendiliğinden düşer, iş yeniden alınır. Her işin benzersiz adım kimliği vardır; aynı adım iki kez sonuç üretmez.
  - **Dış işler outbox'tan gider:** E-posta, SMS, push ve webhook gibi dış işler adımla aynı işlemde `outbox` tablosuna yazılır. BFF bunları gönderir (cron ucu, `pg_cron` + `pg_net` veya Hostinger cron tetikler) ve tekrar gönderimde aynı anahtarı kullanır (idempotency). Gönderim hatası akışın durumunu geri almaz, yalnızca gönderim yeniden denenir.
  - **Giden kutusu göndericisi (F2.7, karar 2026-12-21):** `POST /v1/cron/outbox` (bearer `CRON_SECRET`) Hostinger cron ile her dakika çağrılır. `claim_outbox` bekleyen e-posta ve SMS satırlarını `SKIP LOCKED` ile alır ve 10 dakika kiralar (çöken gönderici satırı sonraki turda yeniden alır); `finish_outbox` gönderildi ya da yeniden dene (1, 4, 9, 16 dakika) der, beşinci hata ya da kesin hata (bilinmeyen şablon, adres yok) satırı `failed` yapar. Alıcı: kişi kartı (iş e-postası, yoksa kişisel e-posta; cep telefonu), firma sahibi ya da düz adres/numara. Şablonlar `email-templates.ts` kayıt defterinde: `approval_requested`, `approval_reminder`, `flow_failed`; SMS metni BFF'te. Hata kaydı yalnızca kısa kod tutar, adres/numara/metin asla. Push ve webhook satırları mobil uygulama ve webhook ayar ekranı gelene kadar bekler. SMS paket kotası henüz uygulanmaz (firma-paket bağı Polar ile gelecek).
  - **Sürüm sabitleme:** Başlayan akış, başladığı andaki flow ve parametre sürümüyle biter; editörde yapılan değişiklik yalnızca yeni akışlara uygulanır.
  - **Uygulama (PR F2.1, 2026-12-17):**
    - Tablolar: `flows`, `flow_versions` (taslak / yayında / arşiv; yayınlanan tanım değişmez, numarası yayında verilir), `flow_runs`, `flow_run_steps` (adım geçmişi; `(run_id, seq)` adımın benzersiz kimliği), `private.flow_jobs` (kuyruk), `private.outbox`.
    - Akış tanımı JSON grafıdır: `{ start, nodes: { <id>: { type, ..., next } } }`. Bu PR'daki düğümler: `compute` (hesapla), `condition` (dallanma), `wait` (süre veya tarih), `notify` (outbox'a yazar), `end` (`approved` / `rejected` / `completed`). Diğer düğümler sonraki PR'larla gelir.
    - İfadeler de JSON'dur, kod olarak çalıştırılmaz: sabit değer, `{"var": "input.amount"}`, `{"param": "P-12"}`, `{"op": "...", "args": [...]}`. İşlemler: `and`, `or`, `not`, `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `is_null`, `coalesce`, `add`, `sub`, `mul`, `div`, `round`, `days_between`, `today`, `now`. Bilinmeyen işlem ve eksik bağlantı yayında reddedilir. Eksik parametre sessizce boş sayılmaz, hata verir.
    - Parametreler akış başlarken bağlama (`context.params`) kopyalanır; sürüm sabitlemenin parametre tarafı budur.
    - `pg_cron` her dakika `private.flow_tick()` çalıştırır. Her iş kendi alt işleminde (subtransaction) yürür. Tüm tik tek bir veritabanı işlemi olduğundan `FOR UPDATE SKIP LOCKED` satır kilidi süreli kilit (`locked_until`) işini görür: çöken işlem geri alınır, kilit düşer, iş bir sonraki dakikada yeniden alınır. Ayrı bir `locked_until` sütunu bu yüzden gerekmedi.
    - Başarısız iş 2, 4, 8 ve 16 dakika arayla yeniden denenir. Beşinci hatada akış `failed` olur ve outbox'a `flow_failed` bildirimi yazılır. Kilitli firmanın işleri çalışmaz, firma açılınca kaldığı yerden devam eder.
    - Bekleme olmadan 100 adımı aşan akış durdurulur (döngü sınırı).
    - Yetkiler: `flows.view` (akışlar ve çalışma geçmişi), `flows.manage` (taslak, yayın).
  - **Veri oku düğümü (PR F2.2a):** `{"type": "read", "source": ..., "fields": {"<değişken>": "<alan>"}, "next": ...}`. Kaynaklar: `employee` (personel kartı; alan listesi `personel-karti-alanlari.csv`'deki "Akışta Kullanılabilir" alanlarından gelir, iletişim, adres, SGK no ve acil durum kişisi okunamaz), `salary` (geçerli maaş: net, brüt, para birimi, ücret tipi), `discipline` (son N aydaki kayıt sayısı, `since_months`), `runs` (aynı akışın aynı çalışan için önceki çalışmaları, `since_days`, isteğe bağlı `outcome`; başarısız ve iptal edilenler sayılmaz). Okunan alan yayında denetlenir.
  - **Maaş akışta (karar 2026-12-17):** Maaş yalnızca hesap ve koşulda kullanılır. `context.secret`'a okunur, akış beklemeye girerken ya da biterken silinir, adım geçmişine yalnızca alan adları yazılır. Ham maaş bir değişkene atanamaz ve bildirimle gönderilemez (yayında reddedilir); türetilen sonuç (ör. oran) kalır. Firma "Ücret ve banka bilgileri" anahtarı kapalıysa maaş okunamaz, akış hata verir. Beklemeden sonra maaş gerekiyorsa akış yeniden okur.
  - **İnsan adımı: onay (PR F2.4a, karar 2026-12-21):** Düğüm `{"type": "approval", "approvers": [...], "quorum": "any" | "all", "approved": "<düğüm>", "rejected": "<düğüm>"}`. Bir düğüm onaylayıcı grubuna aynı anda sorar (paralel); sıralı onay, art arda gelen onay düğümleridir. `any` = ilk karar belirler ("biri yeter"), `all` = herkes onaylamalı, bir ret reddeder. Onaylayıcı türleri: `manager` (talep edenin yöneticisi; doğrudan yönetici, yoksa üst pozisyonun tek sahibi), `department_head` (departmanın yeni `manager_employee_id` alanı), `role` (rolün sahipleri; kapsamlı rol yalnızca kapsamı talep edeni içeriyorsa), `position`, `person`. Kimse kendi talebini onaylamaz ve yalnızca durumu "Çalışıyor" olan onaylar: talep eden olan ya da izinde, askıda, ayrılıyor, ayrıldı durumundaki onaylayıcının yerine kartındaki Vekil, uygun vekil yoksa yöneticisi, o da yoksa bir üst yönetici geçer (izin modülü gelene kadar izin durumu karttan okunur). Onaylayıcılar düğüm başlarken sabitlenir ve `flow_approvals`'a yazılır, outbox'a `approval_requested` düşer; hiç onaylayıcı bulunamazsa akış başlamaz. Karar `decide_approval` ile verilir ve akışı aynı işlemde sürdürür; çalışma geçmişine yalnızca karar yazılır, açıklama yazılmaz (en fazla 500 karakter, yalnızca `flows.view` olanlar ve onaylayıcı görür). Süre ve eskalasyon (PR F2.4b): düğümde isteğe bağlı `"sla": {"hours": n, "mode": "business" | "calendar"}` (varsayılan iş saati) ve `"on_timeout": "escalate" | "approve" | "reject" | "remind"` (varsayılan `escalate`) bulunur. İş saati, **onaylayıcının** çalışma takvimine göre sayılır (kartındaki takvim, yoksa firmanın varsayılanı, o da yoksa hafta içi 09:00–18:00); özel gün kaydı resmi tatilin önüne geçer, arifede çalışma 13:00'te biter, öğle arası sayılmaz. `pg_cron` her dakika `flow_approval_tick` çalıştırır. `escalate`: geciken onay iptal olur, onaylayıcının yöneticisine (vekil kuralları geçerli) yeni onay açılır ve yeni süre başlar; üstte kimse yoksa ya da 5 kademe aşılırsa akış başarısız olur ve firma sahibine bildirim gider. `approve` / `reject`: sistem karar verir, çalışma geçmişine `auto` yazılır. `remind`: bir kez hatırlatma gider, onay açık kalır. Panelde `/{firma}/onaylar` (Onay kutusu, menüde Genel bakış'ın altında; herkes kendi bekleyen taleplerini görür, onaylar ya da reddeder, isteğe bağlı açıklama yazar) ve Organizasyon ekranında departmanın adı yanında "Departman müdürü" seçimi vardır.
- **Yeniden deneme:** Başarısız adım üstel geri çekilmeyle yeniden denenir, kalıcı hatada akış durdurulur ve yöneticiye bildirilir (bkz. 8.4).
- **SLA/eskalasyon sayaçları** aynı kuyruktan işler, iş saati hesabı çalışma takvimi ve resmi tatillerle yapılır.

---

### 2.5 SMS / OTP altyapısı

**Karar (2026-12-16):** SMS sağlayıcısı **İleti Merkezi**'dir. BFF onu `SMS_PROVIDER=iletimerkezi` ile `sendSms()` arkasında kullanır (`POST https://api.iletimerkezi.com/v1/send-sms/json`). Panelden alınan API anahtarı ve API hash'i yalnızca BFF ortam değişkenlerindedir. Gönderilen SMS'ler yalnızca işlemseldir (doğrulama kodu, hesap bildirimi); ticari ileti gönderilmez, bu yüzden İYS kontrolü kapalıdır (`iys=0`). Gönderici başlığı İleti Merkezi'nde onaylanır ve ortam değişkeniyle verilir (en çok 11 karakter, Türkçe harf yok). Sağlayıcı hata verirse yalnızca durum kodu loglanır (ör. `iletimerkezi 402`: bakiye yetersiz), numara ve metin loglanmaz. **Teslim raporu (2026-12-16):** Hesap bildirimi SMS'inin sipariş numarası geçici kodun kaydına yazılır. İleti Merkezi'nin webhook'u (panel: Ayarlar → API → Webhook) `https://api.motivera.app/v1/hooks/iletimerkezi/<ILETIMERKEZI_WEBHOOK_TOKEN>` adresine gelir; sağlayıcı istekleri imzalamadığından adres gizli bir anahtar taşır. Rapor "ulaşmadı" derse kartta hesap durumu kırmızı "SMS ulaşmadı" olarak görünür ve İK numarayı kontrol edip yeni kod gönderir. Yalnızca ilk kesin rapor (ulaştı/ulaşmadı) sayılır; rapordaki numara ve metin (kod) saklanmaz ve loglanmaz. Supabase doğrulama kodlarının raporları bir kayda bağlı olmadığından yok sayılır. **HQ deneme gönderimi (2026-12-17):** HQ'da "Mobil uygulama" sayfasından, `hq.mobile.manage` yetkisiyle, yazılan numaraya sabit bir deneme SMS'i gönderilir (`POST /v1/hq/sms/test`; oturum başına saatte en çok 5). Sağlayıcı reddederse yalnızca durum kodu gösterilir; numara loglanmaz. Yedek sağlayıcı açık karardır.

Spechy yalnızca sesli arama altyapısı sunar, SMS/OTP sunmaz. Uygulama, sağlayıcıdan bağımsız kurulur: tüm SMS'ler BFF'deki tek bir `sendSms()` arayüzünden gider, sağlayıcı bu arayüzün arkasında değiştirilebilir.

**Supabase Auth SMS göndermez (karar 2026-12-17):** Hiçbir ürün akışı Supabase Auth'un telefon OTP'sini kullanmaz. Hesapların telefonu BFF tarafından (admin, onaylı) yazılır, geçici kod ve şifre sıfırlama kodları BFF'ten gider. Publishable anahtarı olan herkes Supabase'e doğrudan `signUp({ phone })` veya `signInWithOtp({ phone })` çağırabildiği için Send SMS Hook (`/v1/hooks/send-sms`) imzayı doğruladıktan sonra her isteği `403` ile reddeder; reddedilen telefonlu kayıt geri alınır, hesap açılmaz. Supabase'te yalnızca telefon kaydını kapatan ayrı bir ayar yoktur; genel kayıt kapatılırsa e-postayla firma kaydı da durur, bu yüzden ayar açık kalır.

**Değerlendirme kriterleri:**
- +90 numaralara yerel operatör rotası ve OTP teslim oranı
- BTK mevzuatı, gönderici başlığı (alfanumerik başlık) tescili ve gerekiyorsa İYS uyumu
- OTP/işlemsel SMS için ayrı hat, teslim raporu (delivery report) webhook'u
- REST API, Node.js örnekleri, Supabase hook ile uyum
- SMS başına fiyat, paket/kota, kullanım bazlı faturalama
- Yedek sağlayıcıya geçiş (failover) imkânı
- Veri işleme: sağlayıcının konumu, KVKK yurt dışı aktarım durumu, DPA
- SMS pumping/abuse korumaları (bkz. 16)


**Aday kategoriler (henüz doğrulanmadı, öneri değildir):** yerel SMS ağ geçitleri (ör. NetGSM, İleti Merkezi, Mutlucell, Verimor, Vatansms) ve global sağlayıcılar (ör. Twilio, Vonage). Seçim öncesi fiyat, teslim oranı ve sözleşme şartları karşılaştırılmalıdır.

### 2.6 Tasarım ilkesi ve araçları

- **Hedef:** Markaya özgü, ince işlenmiş, premium bir arayüz. "Yapay zeka şablonu" görünümü kabul edilmez: ortalanmış hero + üç eş kart, her yerde aynı mor gradyan ve yuvarlak köşe, emoji ikonlar, varsayılan tek yazı tipi, sahte veri ve anlamsız animasyon yasaktır.
- **Araçlar:** `ui-ux-pro-max` skill'i (tasarım sistemi `design-system/motivera/MASTER.md` olarak kalıcı kaydedilir), shadcn/ui bileşenleri markaya göre özelleştirilir, animate-ui benzeri bileşen kütüphaneleri lisansı uygunsa kullanılabilir.
- **İlham:** footer.design, navbar.gallery (özellikle Mega Menu, `motivera.app` için), scrolltide.co. Yalnızca ilham kaynağıdır, başka sitenin tasarımı veya kodu kopyalanmaz. Scrolltide şablonları ücretlidir, satın alınmadan kullanılmaz.
- **Marka:** Lacivert `#06123C`, ana mor `#6956E5`, mor gradyan `#5846C0 → #8A68E8 → #A474E8 → #CA85EA → #DFB0F2`, koyu mor `#3C2B87`, açık lavanta `#E6C5F6`. Değerler logo SVG'lerinden alınır; `brand/palette.svg` bunlara göre düzeltilmiştir. Logo ve amblem SVG'leri `brand/` altındadır, yeniden çizilmez. Renkler design token'dır.
- **Mobil:** Aynı tasarım sistemi token'ları kullanılır.

### 2.7 Referans dosyalar

`docs/referans/` altında: `avans-yonetmeligi-ornek.md` (flow motoru hedef davranışı, 26 parametre: P-01…P-26) ve `personel-karti-alanlari.csv` (personel kartı şeması, alan bazlı yetki, KVKK notları). Bunlar başlangıç noktasıdır, nihai şema değildir. Çelişkide bu doküman geçerlidir. TCKN, IBAN ve maaş şifreli saklanır ve firma düzeyindeki "Ücret ve banka bilgileri" anahtarıyla açılır (varsayılan kapalı, çalışandan rıza istenmez). Özel nitelikli veriler (engellilik, kan grubu, sağlık) şifreli saklanır; firma anahtarı ve çalışanın açık rızası birlikte gerekir (bkz. §6, §17). Seyahat avansının 30. günde maaş avansına dönüşümünde şart/limit kontrolü yapılmaz (`P-26`, karar 2026-12-15): dönüşüm engellenmez, geri ödeme `P-18` sınırıyla yayılır; limit aşılıyorsa kayıt "limit aşımlı dönüşüm" olarak işaretlenir ve çalışanın yöneticisine, İK ve Finans'a bildirim gider. Firma parametreyi değiştirebilir.

### 2.8 Araç kullanım güvenliği (Claude Code)

- **Hostinger bağlantısı** (site, alt alan adı, DNS, Node.js derleme, posta, alan adı): silme, DNS sıfırlama, alan adı ve fatura işlemleri onay olmadan yapılmaz. Ortam değişkeni güncellemede önce mevcut liste alınır, DNS değişikliğinden önce anlık görüntü alınır.
- **Supabase bağlantısı:** Şema değişikliği önce migration dosyası olarak depoya yazılır, sonra uygulanır. Üretimde veri silme/şema silme ve proje oluşturma/duraklatma onay ister. Her migration sonrası güvenlik taraması çalıştırılır.
- **Gizli anahtarlar** (`service_role`, Polar, Resend) sohbete yazılmaz, kullanıcı kendisi girer.
- **Model kullanımı:** Mimari, RLS, yetki, flow motoru, güvenlik ve ödeme için Opus; planlı ekran ve CRUD işleri için Sonnet.

---

## 3. Adresler (URL Yapısı)

- Firmalar `panel.motivera.app/{firma-slug}` üzerinden hizmet alır.
- **Ortak giriş ve kayıt (karar 2026-12-22):** Giriş `panel.motivera.app`, kayıt `panel.motivera.app/kayit` adresindedir; kimsenin firma adresini hatırlaması gerekmez. Slug girişten sonra devreye girer: tek firması olan kişi doğrudan `/{firma-slug}` adresine geçer, birden fazla firması olan kişi firmayı seçer, panel yetkisi olmayan kişinin oturumu kapatılır. Oturumsuz açılan bir panel adresi girişten sonra aynı sayfaya döner. Eski `/{firma-slug}/giris` ve `/{firma-slug}/sifremi-unuttum` adresleri ortak sayfalara, `motivera.app/kayit` ve `motivera.app/giris` panele yönlenir. Giriş sayfası Motivera markasını taşır; firmaya özel logolu giriş sayfası bu kararla kalktı.
- Slug kayıtta firma adından otomatik önerilir ve firma tarafından değiştirilebilir. Eski slug bir süre yeni adrese yönlendirilir. **Uygulama (2026-12-22):** Adresi Firma profili ekranından yalnızca firma sahibi değiştirir. Eski adres bir yıl boyunca aynı sayfaya yönlenir ve bu sürede başka firma alamaz; bir firmanın aynı anda en çok 3 eski adresi olur (`tenant_old_slugs`, `change_tenant_slug`, `moved_panel`). Yönlendirme yalnızca o panele girme yetkisi olan kişiye çalışır.
- **Ayrılmış slug'lar:** `hq`, `admin`, `api`, `login`, `app`, `m`, `www`, `destek` vb. alınamaz.
- Her adres kendi derlemesiyle yayınlanır ve Hostinger'da ayrı site/alt alan adı olarak tanımlanır (sınırsız site hakkı bunu karşılar). Üç site ortak kodu `packages/shared` ve `packages/ui` üzerinden paylaşır.
- Slug yolu tabanlı olduğu için **joker (wildcard) alt alan adı gerekmez**.
- **İleride (üst paket):** Firmanın kendi alan adı bağlanabilir (ör. `ik.firmaadi.com`). Bu özellik, Hostinger'da her özel alan adı için elle ekleme ve SSL gerektirdiğinden, otomasyon için ters vekil (ör. Cloudflare for SaaS) değerlendirilir ve üst pakete bu yüzden ertelenmiştir.

---

## 4. Çok Kiracılı Organizasyon Yapısı

**Hiyerarşi:**
`Firma (Kiracı) → Organizasyon (A, B, C) → Lokasyon/Şube → Departman → Ekip → Pozisyon → Çalışan`

- **Pozisyon kişiden bağımsızdır.** Kişi ayrılınca pozisyon ve ona bağlı onay akışları bozulmaz, yeni gelen kişi pozisyona atanır.
- **Bağlı yönetici** pozisyon hiyerarşisinden otomatik türetilir.
- **Vekalet:** Kullanıcı izindeyken onayları tanımlı vekiline gider.
- **Görsel organizasyon şeması:** Avatarlı ve sürükle-bırak ile düzenlenebilir.
- **Excel ile toplu aktarım:** Organizasyon, departman ve personel için.
- **Tarihli geçmiş:** Pozisyon, departman, organizasyon (A'dan B'ye transfer dahil) ve maaş değişiklikleri geçerlilik tarihiyle tutulur.
- **Uygulama (PR 1.8, karar 2026-12-15):** Organizasyon → Departman → Ekip zinciri kurulur; Lokasyon/Şube departmanın üstünde değil, organizasyona bağlı ayrı bir listedir ve pozisyona atanır. Böylece "Satış" departmanı birden çok şubede tek departman olarak kalır. Bağlı olduğu pozisyon seçilir ve bağlı yönetici bu zincirden türetilir. Pozisyon kendi altındaki bir pozisyona bağlanamaz. Her firmaya kayıtta firma adıyla bir varsayılan organizasyon açılır, son organizasyon silinemez; tek organizasyon varken panel bu katmanı göstermez. Yapıyı firmanın tüm üyeleri okur, `org.edit` yetkisi olan düzenler. Departman ve ekip başka bir üst kayda taşınmaz, yalnızca adı değişir; içinde kayıt olan departman, ekip, lokasyon veya organizasyon silinemez. Kişi ataması, tarihli geçmiş ve Excel aktarımı personel kartıyla gelir.
- **Yapının Excel'den aktarımı (karar 2026-12-15):** Organizasyon sayfasında "Diğer → Excel'den aktar" ile yapılır; `org.edit` ister. Tek şablon: Organizasyon, Departman, Ekip, Lokasyon, Pozisyon, Bağlı olduğu pozisyon, Kadro. Her satır bir pozisyondur; yalnızca departman veya lokasyon yazılan satır onu ekler. Var olan kayıtlar adıyla (büyük/küçük harf ayırmadan) eşleşir ve değişmez; aktarım yalnızca ekler. Departmanında aynı adlı pozisyon olan satır hata sayılır. Bağlı pozisyon mevcut pozisyonlardan veya dosyadaki satırlardan adıyla bulunur; ad birden çok pozisyonda varsa "Pozisyon · Departman" yazılır. Dosya tarayıcıda okunur, hatalı satırlar sebebiyle listelenip dışarıda kalır; geri kalanı `import_org_structure` ile tek işlemde eklenir, bir hata olursa hiçbiri eklenmez. Organizasyon sütunu firmada tek organizasyon varken boş bırakılabilir.
- **Pozisyon modeli düzeltmesi (karar 2026-12-15, PR 1.8'deki "bir pozisyon tek koltuktur" kararının yerine):** Pozisyon bir unvandır; birden çok çalışan aynı pozisyona atanabilir (ör. Aydın lokasyonundaki 20 saha çalışanı tek "Saha Satış Uzmanı" pozisyonunda). Pozisyonda isteğe bağlı kadro sayısı (`headcount`) tutulur; boşsa sınırsızdır. Dolu ve boş kadro, atanan çalışanlardan hesaplanır (personel kartıyla gelir). Kadro aşımı ileride engel değil uyarı olacaktır: atama yapılır, ekranda ve şemada aşım gösterilir. "Bağlı olduğu pozisyon" pozisyon seviyesinde kalır, o pozisyondaki herkesin yöneticisi aynı zincirden gelir; kişiye özel farklı yönetici ihtiyacı personel kartındaki "doğrudan yönetici" alanıyla çözülecektir.
- **Görsel org şeması (karar 2026-12-15):** Organizasyon ekranı "Şema | Liste" görünümü sunar; şema varsayılandır. Departman ve ekip iç içe kutu, pozisyon karttır; yerleşim otomatiktir ve kart konumu kaydedilmez. Bir kartın alt noktasından çekilen çizgi, bırakılan pozisyonun bağlı olduğu pozisyonu bu kart yapar; çizgi silinince pozisyon en üste çıkar. Lokasyon bir kap değil, kart üzerinde rozet ve filtredir; filtre eşleşmeyen kartları gizlemez, soluklaştırır, hiyerarşi bozulmaz. `org.edit` yetkisi olmayan şemayı yalnızca görür. Şimdilik kartta kadro görünür; doluluk, boş kadro ve kişi listesi personel kartıyla bağlanır.

---

## 5. Yetkilendirme: Tam Dinamik RBAC

Roller tamamen firmaya bırakılır. Firmalar kendi rollerini ve yetkilerini oluşturur.

- **Rol:** Firmanın oluşturduğu isim ve yetki seti. Örnekler: "İK Uzmanı", "Bölge Müdürü", "Finans Onaylayıcı".
- **Yetki:** Modül + işlem bazında tanımlanır (görüntüle / oluştur / düzenle / sil / onayla / dışa aktar). Örnek: `avans.talep.onayla`, `personel.maas.goruntule`.
- **Kapsam:** Rol bir kullanıcıya kapsamla atanır: tüm firma, belirli organizasyon(lar), belirli lokasyon/departman/ekip veya "sadece kendi ekibi".
  - **Uygulama (karar 2026-12-15, PR 2.7):** Kapsam yalnızca kişiye bağlı yetkileri daraltır: personel kartı yetkileri (`employees.*`, `employees.create` hariç; katalogda `permissions.scopable`), ileride talep ve onay yetkileri. Roller, ayarlar, abonelik, üyeler ve organizasyon yapısı gibi firma geneli yetkiler yalnızca "Tüm firma" kapsamlı atamadan gelir. Birim kapsamında kart, kişinin organizasyonu, geçerli lokasyonu (kart, yoksa pozisyon), pozisyonun departmanı (ekibin departmanı dahil) veya ekibiyle eşleşir. "Sadece kendi ekibi", rolü alanın kartına yönetici zincirinde bağlı herkestir (doğrudan yönetici alanı ve pozisyon hiyerarşisi, tüm kademeler; kişinin kendisi hariç). Kapsamlı kişi yeni kart açamaz ve rol atayamaz (bu yetkiler firma geneli). Kartta her rol için tek kapsam seçilir; veritabanı aynı rolün birden çok kapsamla atanmasına izin verir.
- **Alan bazlı yetki:** Personel kartındaki hassas alanlar (maaş, TCKN, IBAN, sağlık) için ayrı görüntüleme ve düzenleme yetkisi.
- **Bir kullanıcıya birden fazla rol** farklı kapsamlarla atanabilir.
- **Akışlarla entegrasyon:** Akışlarda onaylayıcı olarak bir rol seçilebilir. Örneğin "talep edenin organizasyonundaki Finans Onaylayıcı rolü".
- **Güvenlik önlemleri:**
  - Her firmada silinemeyen tek bir **Firma Sahibi** hesabı bulunur. Firmanın kendini panelden kilitleyerek dışarıda kalmasını önler.
  - Kullanıcı kendi yetkisinden daha geniş bir rolü başkasına atayamaz.
  - **Roller tamamen firmanındır (karar 2026-12-16):** Kayıtta hazır rol şablonu (İK, Finans, Yönetici, Çalışan) açılmaz. Kayıtta yalnızca tüm yetkileri taşıyan **"Firma Sahibi"** rolü açılır ve firma sahibine atanır; diğer rolleri firma kendisi oluşturur. Sahip yetkileri ayrıca sahiplikten de gelir, bu yüzden rol düzenlense de sahip dışarıda kalmaz. **Yeni yetki anahtarları (karar 2026-12-22):** Sonradan eklenen her yetki anahtarı, firma sahibine atanmış "Firma Sahibi" rolünün listesine bir tetikleyiciyle kendiliğinden eklenir (sahip veritabanında zaten tüm yetkilere sahiptir; bu, rolün kendi listesini güncel tutar). Diğer roller kendiliğinden yeni yetki almaz.
  - Rol ve yetki değişiklikleri denetim kaydına yazılır ve açık oturumlara anında yansır.
- **Uygulama notu:** Yetki kontrolü hem RLS politikalarında hem sunucu mantığında yapılır. Yetki anahtarları `packages/shared` içinde tek yerde tanımlanır, web, BFF ve mobil doküman aynı listeye bakar.

---

## 6. Personel Kartı

Personel kartı, flow motorunun okuduğu verinin kaynağıdır.

- **Standart bölümler:** Kimlik, iletişim, organizasyon, istihdam, ücret, banka, yasal/SGK, sağlık ve İSG, eğitim ve yetkinlik, acil durum, hesaplanan alanlar, ilişkili kayıtlar (zimmet, belge, talep). Detaylı liste: *Personel Kartı Alan Listesi (Motivera)* dosyası.
- **Avatar:** Organizasyon şemasında, akış editöründeki onay adımlarında, talep zaman çizelgesinde ("kimde bekliyor"), onay kutusunda ve bildirimlerde kullanılır. Avatar yüklenmemişse baş harfli renkli avatar gösterilir.
- **Özel alanlar:** Firma; metin, sayı, tarih, liste, çoklu seçim, dosya, evet/hayır ve kişi tiplerinde alan ekler. Alan organizasyon veya departman bazında görünür yapılabilir. Eklenen her alan **otomatik olarak akış koşullarında seçilebilir** hale gelir.
- **Firma özel alanları (karar 2026-12-15, PR 2.2b-2):** Alanları yeni `employees.fields.manage` yetkisi yönetir (varsayılan İK rolünde); ekran Personel sayfasındaki "Kart alanları"dır. Her alan eklenirken iş verisi (`employees.view/edit`) veya kişisel veri (`employees.personal.view/edit`) olarak işaretlenir; rol kapsamları ikisine de uygulanır. Tür ve veri sınıfı kayıttan sonra değişmez. Değerler `employees.custom` ve `employee_personal.custom` içinde alan kimliğiyle tutulur ve veritabanında tanıma göre doğrulanır. Silinen alan veya listeden çıkarılan seçenek kartlardan da kalkar. Görünürlük pozisyonun departmanına göredir (tüm firma, bir organizasyon veya bir departman). Alanlar kartta "Ek alanlar" sekmesinde, listede (işaret kapalı değilse) sütun ve filtre olarak görünür. Dosya türü belge modülüyle gelir. Akış koşullarında kullanım flow motoruyla gelir.
- **Personel tablosu (karar 2026-12-15, PR 2.5e):** Liste sütunları kart alanlarından üretilir; karta eklenen her alan (2.2b'de firma özel alanları da) kendiliğinden seçilebilir sütun olur, her sütunda türüne göre filtre (metin, liste, tarih aralığı, sayı aralığı) ve sıralama vardır. Her alanın "listede kullanılabilir" işareti vardır; hassas alanlarda (TCKN, IBAN, maaş, banka bilgileri, sağlık, engellilik, kan grubu) varsayılan kapalıdır ve kapalı alan tabloda sütun, filtre, sıralama veya arama olarak açılmaz, verisi listeye yüklenmez. Kişisel bilgi sütunları yalnızca `employees.personal.view` yetkisi olana yüklenir ve sunulur. Kullanıcının sütun seçimi ve sıralaması yalnızca kendi tarayıcısında (localStorage, firma ve kullanıcı başına) saklanır; kişisel veri saklanmaz.
- **Ücret ve banka (karar 2026-12-15, PR 2.2a-1):** TCKN, IBAN ve tarihli maaş geçmişi (geçerlilik başlangıcı, ücret tipi: aylık / saatlik / aylık prim dahil, para birimi, net, brüt) `private` şemasında, firma başına ayrı veri anahtarıyla şifreli (pgcrypto, AES-256) tutulur. Veri anahtarı Supabase Vault'tadır; istemci tablolara ve anahtara erişemez, yalnızca `employee_payroll`, `reveal_employee_payroll`, `set_employee_payroll`, `set_employee_salary`, `delete_employee_salary` fonksiyonlarını çağırır. Firma anahtarı (`tenants.payroll_data_enabled`, `settings.edit`) varsayılan kapalıdır; kapatılınca veri silinmez ama okunamaz ve yazılamaz, silme ayrı ve açık bir işlemdir. Yetkiler: `employees.payroll.view` (maskeli görür), `.reveal` (açık değeri görür; her açma denetim kaydına yalnızca alan adıyla yazılır), `.edit`. Varsayılan rollerde İK üçünü, Finans görme ve açmayı alır (yalnızca yeni firmalar). Anahtar açıkken yeni kartta TCKN zorunludur; mevcut kartta eksikse uyarı görünür. Banka adı IBAN'daki banka kodundan türetilir, ayrıca saklanmaz. TCKN ve IBAN sunucuda da doğrulanır; hata mesajı değeri içermez. Akışlar maaşı talep tarihinde geçerli kayıttan okur (`private.salary_at`). Çalışanın IBAN'ını kendisinin değiştirmesi flow motoruyla gelir.
- **Sağlık ve özel nitelikli veriler (karar 2026-12-15, PR 2.2a-2):** Engellilik (var/yok ve oran), kan grubu ve periyodik sağlık muayenesi tarihi `private.employee_special` tablosunda, ücret verisiyle aynı firma anahtarıyla şifreli tutulur. Firma ayarı (`tenants.special_data_enabled`, `settings.edit`, varsayılan kapalı) ve çalışanın geçerli açık rızası birlikte gerekir. Rızayı çalışan mobilde verir ve geri alır; o zamana kadar İK imzalı kâğıt rızayı tarih ve metin sürümüyle kaydeder (`employee_consents`, geçmiş saklanır). Rıza geri alınınca değerler silinir. Yetkiler: `employees.special.view` (değerleri görür, her görüntüleme denetim kaydına değer olmadan yazılır), `.edit` (değer ve kâğıt rıza). Varsayılan İK rolü ikisini de alır (yalnızca yeni firmalar). Kartta ayrı "Sağlık ve özel" sekmesindedir; listede hiçbir zaman sütun olmaz.
- **Kalan standart bölümler (karar 2026-12-15, PR 2.2b-1):** Yasal (SGK sicil no, emeklilik, askerlik, ehliyet sınıfları ve geçerlilik bitişi), Eğitim ve İSG (öğrenim durumu, okul ve bölüm, son İSG eğitimi, yabancı diller ve seviyeleri, sertifikalar: ad, kurum, bitiş), Acil durum kişisi (ad, yakınlık, telefon), maaş bandı ve masraf merkezi. Maaş bandı ve masraf merkezi firmanın tanımladığı listelerden seçilir; listeleri `org.edit` yönetir (Organizasyon sayfası). Öğrenim, ehliyet, İSG, maaş bandı ve masraf merkezi iş verisidir (`employees.view/edit`); SGK no, emeklilik, askerlik, okul ve acil durum kişisi kişisel veridir (`employees.personal.view/edit`). Dil ve sertifika kayıtları kartın yetkisine ve rol kapsamına bağlıdır. Bitişe 60 gün kalan veya süresi geçen sertifika kartta işaretlenir. Ertelenenler: disiplin kayıtları (şifreli, avans akışından önce ayrı PR), çalışma takvimi (izin modülüyle), sertifika dosyası (belge modülüyle). Çalışanın acil durum, dil ve sertifika kayıtlarını kendisinin düzenlemesi mobil hesapla (2.4) gelir; o zamana kadar İK girer.
- **Net maaş sistemde tutulur.** Şifreli saklanır ve alan bazlı yetkiyle korunur. Maaş geçmişi geçerlilik tarihiyle tutulur; akışlar talep tarihindeki maaşı kullanır.
- **Hesaplanan alanlar:** Kıdem, yaş, izin hakkı, izin bakiyesi, açık avans bakiyesi, yıllık avans sayısı.
- **Disiplin:** Ayrı bir modüldür. Personel kartında, yetkisi olana özet ve link görünür.
- **Disiplin kayıtları (karar 2026-12-15):** Modülden önce kartta "Disiplin" sekmesi gelir: tür (sabit liste: sözlü uyarı, yazılı uyarı/ihtar, kınama, ücret kesme, diğer), karar tarihi, bitiş tarihi (boşsa süresiz) ve açıklama. Tür ve tarihler açık tutulur, çünkü akış koşullarında kullanılır; açıklama firma anahtarıyla şifrelenir ve her açılışı denetim kaydına geçer (yalnızca alan adı). Yeni yetkiler `employees.discipline.view` ve `employees.discipline.edit` varsayılan İK rolündedir, rol kapsamları uygulanır. Kayıtlar yalnızca sunucu fonksiyonlarıyla yazılır. Avans P-05 için "aktif ceza": bitiş tarihi geçmemiş (veya bitişi boş) ve karar tarihi son N ay içinde olan kayıt. Tutanak → savunma → karar → tebliğ süreci 6. aşamadaki modülle gelir.
- **Excel'den personel aktarımı (karar 2026-12-15, PR 2.3):** Personel sayfasındaki "Excel'den aktar" ile yapılır; `employees.create` ve `members.invite` ister ("Personel ekle" ile aynı). Şablon kart alanlarından üretilir (firma özel alanları dahil; durum, ayrılış ve hassas alanlar hariç), zorunlu sütunlar `*` ile işaretlidir, liste alanlarının geçerli değerleri şablonun "Seçenekler" sayfasındadır. Dosya tarayıcıda okunur, sunucuya yüklenmez; her satır kartın kendi kurallarıyla doğrulanır ve hatalı satırlar sebebiyle listelenip aktarılmaz. Aktarım yalnızca yeni kart açar: sicil numarası firmada olan satır hata sayılır, mevcut kart değişmez. Her satır bir kart ve giriş hesabı açar, geçici kod gönderilmez; İK sonra "Bildirimleri gönder" ile gönderir. Kart mevcut bir Motivera hesabına bağlanırsa (e-posta ve telefon aynı hesabın) o kişiye "eklendiniz" e-postası hemen gider, çünkü geçici kodu yoktur. Satırlar 25'erlik parçalarla gönderilir.
- **Uygulama planı (karar 2026-12-15):** Personel kartı parçalar halinde gelir: 2.1a çekirdek veri, 2.1b liste ve kart ekranları ile org şemasında doluluk, 2.2a hassas alanlar ve tarihli geçmiş, 2.2b kalan standart bölümler ve firma özel alanları, 2.3 Excel aktarım, rol kapsamları (organizasyon, lokasyon, departman, ekip, kendi ekibi) ayrı PR olarak 2.4'ten önce, 2.4 personelin mobil hesabı (SMS sağlayıcısına bağlı). Avansın ilk uçtan uca senaryosu 2.1 ve 2.2a'yı gerektirir.
- **Alan bazlı yetki:** RLS satır seviyesinde çalıştığı için her hassasiyet katmanı ayrı tablodur. `employees` (kimlik, organizasyon, istihdam) `employees.view` ile, `employee_personal` (doğum tarihi, cep telefonu, adres, kişisel e-posta, medeni durum…) `employees.personal.view` ile okunur. Şifreli alanlar (2.2a) istemcinin doğrudan okuyamadığı bir tabloda durur; yetkiye göre maskeli veya açık değer bir fonksiyonla döner, her açma denetim kaydına yazılır. Personel panelden silinmez, ayrılır (durum "Ayrıldı", tarih ve SGK çıkış kodu zorunlu). Denetim kaydı personel satırlarında yalnızca değişen sütun adlarını tutar, değerleri tutmaz.
- **Zorunlu alanlar:** Ad, soyad, sicil no (firmada tekil), işe giriş tarihi, pozisyon, sözleşme tipi ve cep telefonu. Belirli süreli sözleşmede bitiş tarihi zorunludur.
- **Organizasyon bilgisi:** Departman, ekip ve organizasyon pozisyondan gelir, kişide ayrıca tutulmaz. Lokasyon pozisyondan gelir, kişi bazında aynı organizasyondaki başka bir lokasyonla değiştirilebilir. Pozisyonda kişi varken pozisyon silinemez.
- **Bağlı yönetici:** Kişinin doğrudan yöneticisi seçiliyse odur. Seçili değilse bağlı olduğu pozisyonda ayrılmamış tam bir kişi varsa o kişidir. Bağlı pozisyon boşsa veya birden çok kişi varsa yönetici belirsizdir; ekran uyarır ve doğrudan yönetici seçilir. Doğrudan yönetici zinciri döngü oluşturamaz.
- **Personel belgeleri (karar 2026-12-22, PR D1):** Kartta "Belgeler" sekmesi (`employees.documents.view` / `.edit`, ikisi de kişiye bağlı, rol kapsamı geçerli; varsayılan İK rolünde; çalışan kendi belgelerini okur). Özel `documents` Storage alanı, yol `{firma}/{çalışan}/{uuid}.{uzantı}`, yalnızca PDF, JPEG, PNG, WebP ve dosya başına en fazla 10 MB; açma 2 dakikalık imzalı bağlantıyla. Belge türü serbest metindir (öneri listesi panelde: Kimlik, Diploma, İş sözleşmesi, Sağlık raporu, Adli sicil, Ehliyet), isteğe bağlı başlık ve geçerlilik bitişi (30 gün kala uyarı rozeti). Eklemeler ve silmeler denetim kaydına alan adlarıyla düşer. Silmede önce dosya, sonra satır silinir. Henüz yok: zararlı yazılım taraması, kiracı kota ve saklama süresi (KVKK imha), ayrılan çalışanın belgelerinin süreli imhası; ilgili modül/KVKK kararıyla gelecek. Akış formundaki dosya/fotoğraf alanı bu altyapıyı kullanacak (F2.5b).
- **Avatar:** Özel Storage alanında `{firma}/{çalışan}` yoluyla, yalnızca görsel (WebP, JPEG, PNG), en fazla 1 MB. Ücretsiz planda görsel dönüştürme olmadığı için tarayıcıda küçültülür. `employees.view` okur, `employees.edit` yükler.
- **Şifreleme (karar 2026-12-15, 2.2a):** pgcrypto (`pgp_sym_encrypt`, AES-256) ile, firma başına bir veri anahtarı Supabase Vault'ta tutulur; anahtarı yalnızca `private` şemadaki fonksiyonlar okur. Firmanın anahtarı silinince o firmanın şifreli verisi yedekler dahil açılamaz (anonimleştirme). 2.2a şunları içerir ve test eder: (1) Yedekten geri yükleme: Vault'un kök anahtarı Supabase'de durduğundan, yedek başka bir projeye yüklenirse şifreli alanlar açılmaz. Firma veri anahtarları ayrıca dışa aktarılır (anahtar yedeği), veritabanı yedeğinden ayrı ve erişimi kısıtlı yerde saklanır; geri yükleme anahtarları yeni projenin Vault'una yeniden yazarak yapılır ve bu senaryo ayrı bir projede denenerek belgelenir. (2) Anahtar ve çözülmüş değer hiçbir log'a, `pg_stat_statements`'a veya hata mesajına düşmez; bunun testi yazılır.
- **Kimlik ve giriş (karar 2026-12-15):** Kişinin tek kimlik kaydı personel kartıdır; giriş hesabı karta bağlıdır (`employees.user_id`, firmada tekil; aynı kişi grup şirketlerinde birden çok kartta aynı hesabı kullanabilir). Giriş yüzeyi iki, hesap ve şifre tektir:
  - **Mobil:** Personel kartı olan herkes içindir, panel erişimi olan yetkililer dahil. Telefon numarası + şifre ile girilir. SMS kodu yalnızca **ilk girişte** (numara doğrulama ve şifre belirleme) kullanılır. Yetkililer de kendi taleplerini (avans, izin) mobilden, aynı akışla normal personel gibi açar.
  - **Firma web paneli:** Bir rol yetkisidir (`panel.access`). Bu yetkisi olmayan kişi panele giremez, paneli ve HQ adresini görmez. E-posta + şifre ile girilir. HQ paneli yalnızca Motivera ekibi içindir.
  - Çalışan olmayan yetkili desteklenmez. **Panel erişimi yalnızca roldür (karar 2026-12-15, PR 2.5d):** Kişinin rollerinden birinde `panel.access` varsa panele girer. Roller personel kartındaki "Roller" satırından atanır (`members.edit` ve "kendi yetkinden geniş rol atanamaz" kuralı). Ayrı bir yetkili daveti, kabul bağlantısı ve "Yetkililer" ekranı yoktur; personel listesindeki "Panel erişimi" filtresi panele girebilenleri gösterir. Bir firma üyeliğinden çıkarma, kartı "Ayrıldı" yapmakla olur.
  - Her firma üyesinin o firmada bir personel kartı olmalıdır; veritabanı bunu işlem sonunda denetler (PR 2.5b).
  - Firma sahibinin kartı kayıtta oluşur: belirsiz süreli sözleşme, kayıttaki telefon. **Kayıt organizasyon, departman veya pozisyon açmaz (karar 2026-12-16);** sahibin kartı hiçbir organizasyonda ve şemada yer almaz, istenirse sonradan bir pozisyona atanır. Pozisyonsuz kart yalnızca firma sahibine izinlidir, diğer her kartta pozisyon zorunludur. Kayıttaki telefon giriş hesabına da yazılır; sahip mobilde bu numara ve kayıt şifresiyle girer. İşe giriş tarihi kayıt tarihidir ve "doğrulanmadı" işaretlidir (`hire_date_verified`); izin hakedişi bu tarihe dayandığı için kurulum sihirbazı sahibine sorar. Tarih değişince veya olduğu gibi onaylanınca doğrulanmış sayılır.
  - Personel "Ayrıldı" olunca firmadaki üyeliği ve rolleri kalkar, kart ve hesap bağı geçmiş olarak kalır. Firma sahibi ayrıldı olarak işaretlenemez.
  - Mevcut yetkililer e-posta eşleşmesiyle (iş, sonra kişisel e-posta; yalnızca tek eşleşme) kartlarına bağlanır. PR 2.5b uygulandığında canlı veritabanında kartsız üye yoktu (test firmaları silinmişti), bu yüzden "personel kartı yok" işareti ve elle bağlama ekranı yapılmadı.
  - **Hesap kartla açılır (karar 2026-12-15, PR 2.5c):** Personel kartı açılınca (BFF, `employees.create` ve `members.invite` yetkisiyle, kullanıcının oturumu ve firma kapsamıyla denetlenir) giriş hesabı da açılır ve kişi firmaya üye olur; kart, hesap ve üyelik tek işlemdir. Hesabın e-postası kartın iş e-postasıdır, yoksa kişisel e-postası; telefonu kartın cep telefonudur. Veritabanı adımı başarısız olursa yeni açılan hesap geri silinir.
    - **Mevcut hesap:** Karttaki e-posta ve telefon **ikisi birden aynı mevcut hesaba** aitse kart o hesaba bağlanır, kod gönderilmez, kişiye "X firmasına eklendiniz" bildirimi gider. Yalnızca biri eşleşirse, ikisi farklı hesaplara aitse veya kartta tek tanımlayıcı varsa ve o başka hesaba aitse kart açılmaz; hangi hesap olduğu söylenmeden "Bu e-posta veya telefon başka bir hesaba ait" hatası döner.
    - **Geçici kod:** Yeni hesabın şifresi rastgeledir, gösterilmez ve saklanmaz. Kişiye 6 haneli, kriptografik rastgele bir geçici kod gider: "X firmasında personel hesabınız açıldı. Geçici kodunuz: ...... (7 gün geçerli). İlk girişte yeni şifre belirlemeniz istenecek." Kod e-postayla gider; kartta cep telefonu varsa aynı metin `sendSms()` ile SMS olarak da gider (İleti Merkezi, bkz. 2.5). Kartta e-posta yoksa hesap yine açılır, kart "Bildirim gönderilemedi: e-posta yok" der. E-posta gönderilemezse kart ve hesap silinmez, hata kartta görünür.
    - **Kod kuralları:** 7 gün geçerli, tek kullanımlık. Kod yalnızca `TEMP_CODE_SECRET` anahtarlı HMAC-SHA256 özetiyle saklanır (6 hane düz özetle tahmin edilebilir); düz kod log'a, hata mesajına ve veritabanına yazılmaz. Giriş ekranı aynıdır: kod şifre alanına yazılır (gerçek şifre en az 10 karakter olduğundan 6 rakam yalnızca kod olabilir). Turnstile açıktır. Hesap başına 5 hatalı denemede 15 dakika kilit (genel giriş kilidiyle aynı sayaç), toplam 10 hatalı denemede kod iptal edilir. Hatalı kod, iptal edilmiş kod ve olmayan hesap aynı "E-posta veya şifre hatalı" cevabını alır. Deneme, kilit ve iptal yalnızca olay adıyla log'lanır (`temp_code_fail`, `temp_code_locked`, `temp_code_revoked`).
    - **Yeni şifre:** Doğru kod oturum açmaz; 10 dakikalık, tek hesaplık bir "yeni şifre belirle" bileti verir (sunucu tarafında zorunlu). Şifre kuralı aynıdır (en az 10 karakter, büyük/küçük harf, rakam; Supabase politikası gevşetilmez). Şifre belirlenince kod ve bilet silinir, kişi yeni şifresiyle normal girer.
    - Karttaki "Yeni geçici kod gönder" eski kodu geçersiz kılar. Personel listesindeki "Bildirimleri gönder" bildirimi gitmemiş hesaplara (ör. Excel aktarımı bildirimsiz hesap açar, 2.3) kod gönderir; tıklama başına 25 kişi.
    - Firma sahibi kendi şifresiyle kaydolur; geçici kod yalnızca personel kartları içindir.
    - **Bir numara, bir kişi (karar 2026-12-16):** Bir cep telefonu yalnızca bir kişiye kayıtlıdır: firmada tek kartta, Motivera'da tek hesapta. Kart formu numarayı adım geçilirken ve kaydederken `phone_in_use` ile sorar; numara firmanın başka kartında veya başka birinin hesabında kayıtlıysa alanda "Bu telefon numarası daha önce kaydedilmiş" der (aynı e-postalı hesap aynı kişidir, bağlanır). Başka firma bu soruyla bir şey öğrenemez. Şifresini henüz belirlememiş hesapta kartta düzeltilen numara hesabın telefonuna da yazılır, böylece yeni kod doğru numaraya gider. Mobil ilk girişte ek güvenlik sorusu sorulmaz. Kalan risk: kimsede kayıtlı olmayan yanlış bir numara bu kontrolden geçer; kodu o numara alır.
    - **Son panel kullanıcısı:** Firma her zaman panele girebilen birini korur: firma sahibi rolsüz de `panel.access` taşır ve ayrıldı olarak işaretlenemez (test ile güvence altında).
    - **Mobil giriş (karar 2026-12-16, PR 2.4a):** Mobil giriş BFF üzerinden geçer (`POST /v1/auth/mobile/login`): telefon + şifre, ilk girişte aynı alana geçici kod. Kod doğruysa oturum verilmez, kişi önce şifresini belirler. Oturum yalnızca ayrılmamış personel kartı olan hesaba verilir. Kilit, IP sınırı ve Turnstile web paneli girişiyle aynıdır.
    - **Kodu tekrar isteme (karar 2026-12-16):** Şifresini henüz belirlememiş kişi mobilde "Kodu tekrar gönder" ile yeni kodu SMS'le ister (`POST /v1/auth/mobile/resend-code`): numara başına saatte en fazla 3, IP başına 10; Turnstile'ı BFF doğrular (`TURNSTILE_SECRET_KEY`). Cevap her zaman aynıdır, numaranın hesabı olup olmadığını söylemez. Şifresini belirlemiş hesaba bu uçla kod gitmez.
    - **Kendi kartım (PR 2.4b):** Kart sahibi rolsüz kendi kartını, kişisel alanlarını, dil ve sertifikalarını ve fotoğrafını görür; acil durum kişisini, yabancı dillerini ve sertifikalarını kendisi düzenler. Telefon ve diğer alanları İK değiştirir. Disiplin, ücret ve özel nitelikli veriler mobilde gösterilmez. Ayrılmış kart ve kilitli firmadaki kart kendi kartı sayılmaz. Panelde aynı bilgiler "Profilim" sayfasındadır (kenar menünün altında, PR 2.4d).
    - **Şifre değiştirme (PR 2.4d):** Oturumu açık kişi mevcut şifresini girerek yeni şifre belirler (`POST /v1/auth/change-password`, panel ve mobil). Mevcut şifre, girişle aynı kilit ve Turnstile'dan geçer; yanlış şifre kilide sayılır.
    - **Mobilde şifremi unuttum (karar 2026-12-16):** Şifresini unutan kişi mobilde telefonuna SMS'le gelen kodla yeni şifre belirler; kodu tekrar istemeyle aynı sınırlar (numara başına saatte 3, Turnstile, her zaman aynı cevap) geçerlidir. Kod, yalnızca ayrılmamış kartı olan hesaba gider ve 30 dakika geçerlidir; şifresini henüz belirlememiş kişiye ilk giriş kodu yeniden gider (`POST /v1/auth/mobile/forgot-password`, PR 2.4c). Kod girişi, kilit ve şifre belirleme ilk girişle aynıdır. Kartta hesap "Açık" görünmeye devam eder.
    - **Giriş numarası (karar 2026-12-16):** Şifresini belirlemiş kişinin giriş numarası kart değişince kendiliğinden değişmez. Kart "Giriş numarası karttaki cep telefonundan farklı" der; `members.invite` yetkisi olan İK "Giriş numarasını güncelle" ile hesabın numarasını kartınkine taşır. Numara başka hesapta kayıtlıysa reddedilir.

---

## 7. Yönetmelik (Politika) ve Parametreler

- Yönetmelik, akıştan **ayrı bir veri nesnesidir.** Akış sayıları içinde taşımaz, yönetmelikteki parametrelere başvurur (ör. `P-02 Asgari çalışma süresi = 90 gün`).
- **Parametre seviyesi:** Firma seviyesinde varsayılan değerler tanımlanır. Her organizasyon (A, B, C) bunları devralır ve istediğini değiştirir. Departman seviyesi ileride yapı bozulmadan eklenebilir.
- **Parametre tipleri:** sayı, gün, saat, yüzde, para, evet/hayır, seçim, çoklu seçim, rol, tarih aralığı.
- Yönetmelik metni (doküman) ve parametreleri birlikte versiyonlanır. Yeni sürüm çalışanlara duyuru olarak gider ve okundu onayı istenebilir.
- Referans örnek: `docs/referans/avans-yonetmeligi-ornek.md` (26 parametre, onay matrisi, akış karşılığı). İlk uçtan uca test senaryosudur.
- **Uygulama (PR F2.2a, 2026-12-17):**
  - Tablolar: `policies`, `policy_versions` (metin + sürüm; taslak / yayında / arşiv), `policy_parameters`, `policy_parameter_overrides` (organizasyon bazında değer). Yeni taslak `create_policy_draft` ile yayındaki sürümden kopyalanır, `publish_policy_version` ile yayınlanır; yayınlanan sürüm değişmez.
  - Tipler: `number` (birim etiketiyle: gün, saat, %, TL, ay, iş günü…; dokümandaki sayı, gün, saat, yüzde ve para bunun karşılığıdır), `boolean`, `choice`, `multi_choice`, `role`, `range` (ör. P-10 "ayın 1–20'si"), `date_range`. Değer tipine uymazsa kaydedilmez; başka firmanın rolü seçilemez.
  - Akış bir yönetmeliğe bağlanır (`flows.policy_id`). Akış başlarken yayındaki sürümün değerleri, çalışanın organizasyonundaki değişiklikle birlikte `context.params`'a kopyalanır; hangi sürümün kullanıldığı `flow_runs.policy_version_id`'de durur. Yayında sürümü olmayan yönetmeliğe bağlı akış başlamaz. Akışta kullanılan yönetmelik silinemez.
  - Yetkiler: `policies.view`, `policies.manage`. Çalışanın yönetmelik metnini görmesi ve yeni sürümün duyurusu sonraki PR'larla gelir.
  - **Panel ekranı (PR F2.2b):** `/{firma}/yonetmelikler`, menüde Şirket altında; `policies.view` veya `policies.manage` olan görür. Solda yönetmelik listesi, sağda seçili yönetmeliğin parametre tablosu (kod, ad, firma değeri, organizasyona özel değerler) ve metni. Taslakta parametre eklenir, düzenlenir, silinir; organizasyona özel değer aynı pencerede verilir. "Yeni sürüm hazırla" yayındaki sürümü taslağa kopyalar, "Taslağı yayınla" onay ister. Taslak ile yayındaki sürüm arasında geçiş yapılabilir.
  - **Şablonlar ve kural cümleleri (karar 2026-12-17, PR U2a):** Motivera hazır yönetmelik şablonları tutar (`policy_templates`, `policy_template_parameters`; yalnızca migration yazar, herkes okur). İlk şablon Avans Yönetmeliği'dir (26 kural, `avans-yonetmeligi-ornek.md`).
  - **Yönetmelik ekranı (PR U2b):** Firma yönetmeliği bir şablondan ya da boş oluşturur. Kurallar konu başlıkları altında cümle olarak okunur, değer cümlenin içinde vurgulanır; kural kodu kullanıcıya gösterilmez. Firma kendi kuralını üç adımlı rehberle ekler: konu ve cümle (değer yeri `[değer]`), cevap türü (örnekli kartlar, birim), değer. Kod otomatik verilir. Kuralı olmayan taslak yayınlanamaz.
    - Firma yönetmeliği şablondan başlatır (`create_policy_from_template`) ya da boş başlatıp kendi kurallarını ekler.
    - Her kuralın bir konusu (ör. "Kimler avans isteyebilir"), değer yeri `{value}` olan bir cümlesi (ör. "Tek seferde istenen tutar net maaşın {value} oranını geçemez.") ve açıklaması vardır. Seçim kurallarında saklanan değerin görünen adı tutulur (`option_labels`; ör. `indefinite` → "Belirsiz süreli").
    - Arayüz kuralları konu başlıklarıyla ve cümle içinde değerle gösterir; kod kullanıcıya gösterilmez (PR U2b).

---

## 8. Flow Motoru (Projenin Kalbi)

### 8.1 Düğüm tipleri
| Tip | İşlev |
| --- | --- |
| **Tetikleyici** | Form gönderimi, zamanlama/tarih (ör. sözleşme bitişine 30 gün kala), olay (yeni çalışan, statü değişikliği), manuel başlatma |
| **Veri oku** | Personel kartı, geçmiş talepler, modül kayıtları, organizasyon bilgisi, yönetmelik parametreleri |
| **Hesapla** | Gün farkı, oran, toplam, sayım; açılır menülerle, kod yazmadan |
| **Koşul / Dallanma** | Eğer-değilse, çoklu dal, VE/VEYA grupları |
| **İnsan adımı** | Onay, bilgi iste, görev ata. Sıralı/paralel, "biri yeter"/"hepsi" |
| **Bekle** | Süre, tarih veya bir olay gerçekleşene kadar |
| **Aksiyon** | Kayıt oluştur/güncelle, belge üret, bildirim (push, e-posta, SMS), webhook |
| **Döngü / Hatırlatma** | Belirli aralıklarla tekrar (ör. 3 günde bir hatırlat) |
| **Alt akış** | Başka bir akışı çağırma |

### 8.2 Onay davranışları
- **Dinamik onaylayıcı:** Talep edenin yöneticisi, departman müdürü, belirli bir rol (kapsamlı), belirli bir pozisyon veya belirli bir kişi.
- **SLA:** Her insan adımında süre tanımlanır. Akış bazında **iş saati** (varsayılan) veya takvim saati seçilir. İş saati hesabında çalışma takvimi ve resmi tatiller dikkate alınır.
- **Eskalasyon:** Süre dolunca üst yöneticiye veya belirli bir role gider, ya da otomatik onay/ret yapılır. İkinci aşım davranışı ayrıca tanımlanır.
- **Vekalet:** Onaylayıcı izindeyse vekiline gider.
- **Kendi talebini onaylayamama (karar 2026-12-15, Adım 2):** Yetkililer de talep açtığı için onay zincirinde talep eden kişi kendi adımına düşebilir. Kimse kendi talebini onaylayamaz; bu durumda adım vekile, vekil yoksa bir üst onaylayıcıya geçer.
- **E-postadan onay/ret:** Tek kullanımlık, süreli, güvenli link ile.

### 8.3 İstisna talebi
- Her akış için kiracının **açıp kapatabildiği** bir özelliktir.
- Kiracı, hangi kuralların istisnaya açık olacağını seçer. Örneğin kıdem şartı istisnaya açıkken "açık avans varken yeni avans verilmez" kuralı kapalı tutulabilir.
- Kural ihlali olduğunda çalışana "Şartı sağlamıyorsunuz. Gerekçenizle istisna talep etmek ister misiniz?" seçeneği çıkar.
- İstisna talepleri kiracının tanımladığı ayrı bir onay zincirine gider.
- İstisna kapalıysa talep otomatik reddedilir ve hangi kuralın, hangi değerle sağlanmadığı gerekçeli olarak bildirilir.
- **Uygulama (F2.6, karar 2026-12-21):** Akışta `rules` düğümü kuralları sınar (`checks[]`: kod, ad, sağlandığında doğru olan koşul, çalışana gösterilecek değer, `exception` açık/kapalı). Hepsi sağlanırsa `pass`. Sağlanmayan kural varsa ve düğümün `exception` dalı olup sağlanmayan her kural istisnaya açıksa talep bekler: çalışan bildirim alır, Taleplerim'de hangi kuralın hangi değerle sağlanmadığını görür ve ya gerekçe (5–500 karakter) yazarak istisna ister ya da vazgeçer. `wait_hours` (varsayılan 48) içinde karar vermezse talep reddedilir. İstisna kapalıysa (dal yok) ya da istisnaya kapalı bir kural bozulduysa talep hemen `reject` dalına gider ve çalışana bozulan kurallar bildirilir. İstisna zinciri, `exception` dalındaki sıradan onay düğümleridir; onaylayıcılar gerekçeyi görür (`vars.exception_reason`). Firma istisnayı akış bazında dal ekleyerek ya da çıkararak açıp kapatır; görsel kurulum akış editörüyle (F2.8) gelir.

### 8.4 Yaşam döngüsü ve güvenilirlik
- **Versiyonlama:** Taslak → Yayında → Arşiv. Yeni sürüm sadece yeni talepleri etkiler, süren talepler başladıkları sürümle tamamlanır.
- **Kalıcı çalışma:** Akışlar sunucuda çalışır ve günlerce bekleyebilir (onay, süre, tarih). Altyapı 2.4'te tanımlıdır.
- **Çalışma geçmişi:** Her talebin adım adım kaydı tutulur: hangi düğüm, hangi veri, hangi karar, ne kadar sürdü.
- **Test modu:** Akış, seçilen örnek bir personel ve örnek form verisiyle gerçek kayıt oluşturmadan simüle edilir.
- **Hata yönetimi:** Başarısız adımlar yeniden denenir. Kalıcı hatada akış durdurulur ve firma yöneticisine bildirilir.
- **Şablon kütüphanesi:** Hazır akış şablonları (avans, izin, masraf, zimmet iadesi, işe giriş, işten çıkış…). Firma şablonu kopyalayıp düzenler.
- **Webhook güvenliği:** Giden webhook'lar imzalanır (HMAC), yeniden denenir, hedef adres için SSRF koruması uygulanır (iç ağ adreslerine çağrı engellenir).
- **Akış editörü (F2.8a, karar 2026-12-21):** Panelde `/akislar`: firmanın akışları (yeni akış, silme) ve `/akislar/{id}`: sürükle-bırak tuval. Adımlar kartlardır; bir adımın sağındaki çıkış noktaları (onaylanırsa/reddedilirse, koşul dalları, şartlar sağlanırsa/sağlanmazsa/istisna) başka bir adıma sürüklenerek bağlanır, bağlantı Delete ile silinir, adımlar taşınır (yerleşim `definition.editor.positions` içinde, motor yok sayar). Sağ panel seçili adımın ayarlarını form olarak açar; ifadeler "değer" ya da "iki değerin karşılaştırması/hesabı" olarak seçilir, daha karmaşıkları JSON olarak yazılır. Düzenleme her zaman taslak üzerindedir (yayınlı akışta ilk düzenleme yayınlının taslak kopyasını açar); her değişiklikte `check_flow_definition` ile veritabanı akışı doğrular ve Türkçe hatayı üstte gösterir; "Yayınla" yalnızca hata yokken açıktır ve `publish_flow_version` ile sürümü dondurur. **Talep formu (F2.8b):** üst çubuktaki "Talep formu" düğmesi alan editörünü açar: ad, tür, zorunluluk, en az/en çok, koşullu gösterme, kart alanından doldurma, liste seçenekleri; alan kodu addan otomatik üretilir (Türkçe karakterler çevrilir, çakışma numaralanır). Aynı pencerede kötüye kullanım korumaları (mükerrer bekleme, saatlik sınır, ret sonrası bekleme) ayarlanır. **Test modu (F2.9a):** üst çubuktaki "Dene" düğmesi açık taslağı seçilen bir kişi ve örnek form değerleriyle baştan sona çalıştırır (`test_flow`; `flows.manage` + `employees.view` ister). Çalıştırma her zaman geri alınan bir alt işlemde yapılır: geçici akış, talep, onay, bildirim ve giden kutusu satırları kalmaz, e-posta/SMS gönderilmez; yalnızca sonuç (sonuç, izlenen adımlar, gidecek mesajlar) döner. Onaylayanın kararı ve istisna istenip istenmeyeceği pencerede seçilir, beklemeler atlanır, hata Türkçe mesaj olarak döner. **Hazır şablonlar (F2.9b):** Motivera şablon kütüphanesini tutar (`flow_templates`; yalnızca migration yazar, herkes okur). "Yeni akış" penceresinde "Başlangıç" olarak bir şablon seçilir; `create_flow_from_template` (`flows.manage`) şablonu firmanın akışına kopyalar (taslak), akışı firmanın yayındaki yönetmeliğine bağlar (yoksa "önce yönetmeliği oluşturup yayınlayın" der). İlk şablon **Maaş avansı**: avans yönetmeliği EK-2'nin karşılığıdır (P-01…P-03, P-05…P-08 kontrolü ve istisna, P-09 asgari tutar, P-12 üstü yönetici + departman müdürü, P-11 altı otomatik onay, aksi halde yönetici onayı) ve ilk uçtan uca senaryodur (`flow_templates.test.sql`). Bilerek dışarıda: P-04 (açık avans) ve P-10 (talep penceresi) avans modülü/takvim işleci gerektirir; onay süresi 48 iş saati sabittir (motor süreyi sayı olarak alır, P-13 bağlanmaz); İK/Finans onayı ve ödeme görevi rolleri firmaya özel olduğu için firma editörden ekler. Maaş okuması "Ücret ve banka bilgileri" anahtarı açık değilse akış anlaşılır bir hatayla durur.
- **Döngü sınırı:** Sonsuz döngü ve alt akış özyinelemesine karşı üst sınırlar tanımlıdır.

### 8.5 Kötüye kullanım korumaları (akış seviyesinde)
- **Mükerrer talep engeli:** Aynı türde talep kısa sürede tekrar gönderilemez.
- **Ret sonrası bekleme:** Kiracı parametresi. Örneğin "24 saatte 3 kez otomatik reddedilen çalışan, aynı talep türünü 24 saat açamaz".
- **Kullanıcı başı hız limiti:** Talep ve dosya yükleme için.

### 8.6 Başarı kriteri
Kod bilmeyen bir İK kullanıcısı, Avans yönetmeliğini ve akışını panelden kendisi kurup uçtan uca çalıştırabilir.

---

## 9. Form Oluşturucu

- Her talep türünün formunu firma tasarlar.
- Alan tipleri: metin, sayı, para, tarih, tarih aralığı, liste, dosya/fotoğraf, imza, kişi seçimi.
- Alanlar personel kartından ön doldurulabilir. Koşullu alanlar desteklenir ("Tür = Seyahat ise göster").
- Form doğrulama kuralları yönetmelik parametrelerine bağlanabilir (ör. asgari tutar = P-09).
- Formlar hem web panelde hem mobilde aynı tanımdan çizilir.
- **Uygulama (F2.5a, karar 2026-12-21):** Form akış sürümünün parçasıdır (`definition.form`): sürümle birlikte yayınlanır ve sabitlenir. Bu PR'daki alan tipleri: metin, sayı, para, tarih, tarih aralığı, liste, kişi seçimi. **Dosya ve onay kutusu (F2.5b, karar 2026-12-22):** `file` (PDF/JPEG/PNG/WebP, en fazla 10 MB; çalışan seçer seçmez özel `request-files` alanına `{firma}/{çalışan}/{uuid}.{uzantı}` yoluna yükler, forma yalnızca yol girer; sunucu dosyanın var ve çağıranın olduğunu doğrular, talep başlayınca `flow_run_files`'a yazılır, ekli dosya silinemez; dosyayı talep eden, o talebin onaylayıcıları ve `flows.view` sahipleri 2 dakikalık imzalı bağlantıyla açar, onaylayıcının Onay kutusu ekranında "Dosyayı aç" bağlantısı görünür) ve `consent` (onay kutusu; "okudum, onaylıyorum" metni alan adıdır, `required` ise işaretlenmeden talep açılmaz; kim ve ne zaman, talebin kendisidir: başlatan ve başlangıç zamanı). Çizilen imza kapsam dışıdır (karar: onay kutusu ve kayıt yeter). Test modunda yükleme olmadığından dosya alanı zorunlu sayılmaz. **Masraf satırları (karar 2026-12-22):** `expense_lines` tipi; türler (`options`), para birimleri (`currencies`), tür başına tek fiş limiti (`limits`, yönetmelik değerine bağlanabilir) ve fiş zorunluluğu (`receipt_required`) akış editöründe ayarlanır. İfadeler alanın `total` (TL), `over` (limiti aşan satır sayısı), `first_date` ve `last_date` değerlerini kullanır. **Mobil push (Faz 3, karar 2026-12-22):** Expo Push; uygulama anahtarını `register_push_token` ile kaydeder (cihaz anahtarları `private.push_tokens`, istemciden okunmaz). Anahtarı olan kişinin her uygulama içi bildirimi giden kutusuna bir `push` satırı yazar, BFF dakikada bir Expo'ya gönderir; ölü anahtar silinir, 7 günden eski gönderilmemiş push temizlenir. Kilit ekranı metni türe göre sabittir ve yalnızca talep türü adını taşır (kişi adı ve form değeri yok). Expo erişim jetonu isteğe bağlıdır (`EXPO_ACCESS_TOKEN`). Teslim makbuzu (receipt) sorgulanmaz. Deneme araçları: kişi kendine deneme bildirimi gönderebilir, cihazlarını (anahtar olmadan) ve son push'un durumunu görür (Profilim sayfası).

**E-postadan onay (Faz 3, karar 2026-12-22):** onay ve hatırlatma e-postasındaki bağlantı `api.motivera.app/v1/approval/{kod}` sayfasını açar: talep özeti (form alanları etiketleriyle) ve "Onayla" / "Reddet" düğmeleri. Giriş gerekmez; kod 256 bit rastgeledir, veritabanında yalnızca SHA-256 özeti durur, 3 gün geçerlidir ve o onay bekleme durumundan çıkınca kapanır. Karar yalnızca düğmeyle (POST) verilir; e-posta tarayıcıları bağlantıyı açsa bile karar çıkmaz. Dosyalar sayfada açılmaz (panel girişi gerekir). Kararı motor panelle aynı kodla işler (`flow_apply_decision`). Kod üretilemezse e-posta panel Onay kutusuna bağlanır. SMS bağlantısı panel sayfasına gider (değişmedi).

**Talep zaman çizelgesi (Faz 3):** `request_timeline(run)` talebin yolunu sırayla döner (gönderildi, şart kontrolü, istisna, onay istendi, karar ya da süre aşımı, bitti); talep eden, onaylayıcılar ve `flows.view` sahipleri okur, onay yorumları ve form değerleri içermez. "Taleplerim" sayfasında her satırda "Geçmiş" düğmesi vardır. Gönderilmeyen taleplerde yüklenmiş dosya sahipsiz kalabilir; temizlik ve zararlı yazılım taraması KVKK/saklama kararıyla gelir. Her alanda `required`, `show_if`, `min`/`max` (ifade; `{"param": "P-09"}` yönetmelik değerine bağlar) ve `prefill` (yalnızca akışta kullanılabilir kart alanları) vardır. Doğrulama sunucuda yapılır; istemci yalnızca gizli alanları saklar. Talebi başlatan kişi kendi kartı adına açar (başkası adına talep ve iptal sonraki PR). Talep başlatma korumaları (§8.5): aynı akış 10 dakika içinde tekrar gönderilemez, kişi başına saatte en çok 10 talep, ret sonrası bekleme kapalı; hepsi formda `duplicate_minutes`, `limit_per_hour`, `reject_cooldown` ile firma tarafından değiştirilir. Form tasarım ekranı akış editörüyle (F2.8) gelir; o zamana kadar form tanımı akış tanımında yazılır.

---

## 10. Modüller

Tüm modüller flow motoru üzerinde kurulur.

| Modül | Öncelik |
| --- | --- |
| Avans (maaş, seyahat, acil) | Referans senaryo, ilk modül |
| İzin (İş Kanunu hakedişi, devreden izin, yarım gün/saatlik, ekip takvimi) | İkinci modül, motorun genelliğini kanıtlar |
| Genel talep | Erken |
| Duyuru (hedefleme, okundu raporu, zorunlu okuma, anket) | Erken |
| Disiplin (tutanak → savunma → karar → tebliğ) | Orta |
| Evrak (versiyon, okudum-onayladım, geçerlilik takibi) | Orta |
| Zimmet (QR etiket, dijital teslim tutanağı, çıkışta iade) | Orta |
| Masraf | Orta |
| İşe giriş / İşten çıkış | Orta |
| Ekip içi sohbet (yalnızca panel kullanıcıları) | Orta |
| Motivasyon (kudos, doğum günü, yıl dönümü, anonim öneri) | Sonra |
| Vardiya / PDKS, İSG, eğitim takibi | Sonra |

**İzin, ilk parça (F4.1, karar 2026-12-22):** Yıllık izin hakedişi hesaplanır, saklanmaz: işe giriş tarihinin her yıl dönümünde 1–5. yıl (5 dahil) 14, 6–14. yıl 20, 15. yıl ve sonrası 26 gün (İş Kanunu md. 53); on sekiz yaşından küçük ve elli yaşından büyük çalışana (yıl dönümündeki yaş) en az 20 gün. Sayılar "Yıllık İzin Yönetmeliği" şablonunun L-01…L-04 parametreleridir (firma kanuni alt sınırın üstüne çıkarabilir; yönetmelik yoksa kanuni değerler geçerlidir). Kullanılmayan izin süresiz devreder. Bakiye defteri `leave_entries`: `opening` (go-live günündeki bakiye, kişi başına bir; öncesindeki hakediş ve kayıtlar sayılmaz), `adjust` (İK düzeltmesi, işaretli) ve `used` (akış motoru yazar, F4.2). Yetkiler `employees.leave.view` ve `employees.leave.edit` (kişiye bağlı, rol kapsamı uygulanır); çalışan kendi iznini okur. Personel kartında "İzin" sekmesi. Sınır: parametre değişince geçmiş hakediş yeniden hesaplanır. **İzin talebi (F4.2, karar 2026-12-22):** "Yıllık izin talebi" akış şablonu (yönetmelik şablonu `annual_leave` ile birlikte kopyalanır): form = tarih aralığı + "Tam gün / Yarım gün" + açıklama. Akış motorunda `read` kaynağı `leave` (`balance`, `pending`, `days`, `single`) iş günlerini çalışanın takviminden sayar (hafta sonu ve resmi tatil izin günü değildir, arife yarım gün sayılır), yarım gün 0,5'tir ve tek tarih ister; açık diğer taleplerin günleri bakiyeden ayrılır (`pending`), böylece iki açık talep aynı günleri harcayamaz. Kurallar: yarım gün izni açık (L-05), yarım gün tek günde, en az bir iş günü, bakiye yeterli (istisna yolu yok: bakiye aşan talep reddedilir). Onay: yönetici, 48 iş saati, süre dolunca üst onaylayıcıya geçer. Bitiş düğümünün `effect.leave_use.days` alanı onaylanan talebin günlerini defterden düşer (talep başına tek `used` kaydı). Aynı tarihlere örtüşen talepler henüz denetlenmez; ekip takvimi F4.3'tedir.

**İzin takvimi ve çakışma (F4.3, karar 2026-12-22):** `leave` okumasına `overlap` alanı eklendi: aynı kişinin aynı akıştaki açık ya da onaylı diğer taleplerinden tarihleri kesişenlerin sayısı. Şablon "Aynı tarihlerde başka izin talebi yok" kuralıyla bunu 0 ister; şablonu daha önce kopyalayan firmalar kuralı kendi akışlarına eklemedikçe eski halini korur. `leave_calendar(firma, başlangıç, bitiş)` bir aralıkta (en çok 93 gün) kimin izinde olduğunu verir: onaylı ve onay bekleyen talepler, yalnızca çağıranın izin bilgisini görebildiği kişiler için (`employees.leave.view` ya da kendi kartı). Panelde "İzin takvimi" sayfası aylık ızgara gösterir. İzin yetkisi olmayan çalışan takvimi menüde görmez; ekip arkadaşlarını görme (aynı bölüm) ayrı karardır.

**Mazeret izni (karar 2026-12-22):** Ücretli izin: sabit günlü evlilik, yakın vefatı ve babalık izni ile aylık saat sınırlı kişisel mazeret. "Mazeret İzni Yönetmeliği" şablonu (`excuse_leave`) gün sınırlarını parametre olarak taşır: M-01 evlilik (örnek 3), M-02 yakın vefatı (örnek 3), M-03 babalık (örnek 10; İş Kanunu ek madde 2, 7578 sayılı Kanunla 1 Mayıs 2026'da 5 günden 10 güne çıktı), M-04 kişisel mazeretin aylık toplam saati (örnek 9; kanunda sayı yoktur, firma belirler). Değerler başlangıç örneğidir, yasal güvence değildir; firma tabi olduğu mevzuat ve toplu sözleşmeye göre kontrol eder ve değiştirir. "Mazeret izni talebi" akış şablonu: tür + tarih aralığı + açıklama; iş günleri çalışanın takviminden sayılır; seçilen türün gün sınırı ve aynı akıştaki başka talebin çakışmaması kurallardır; yönetici onaylar (48 iş saati, sonra üst onaylayıcı). Yıllık izin bakiyesine dokunmaz (defter kaydı yok); izin takvimi, akışta `leave` kaynağı olduğu için bunu da gösterir. Kişisel mazeret tam gün, yarım gün ya da saatlik istenir; saatler çalışanın takvimindeki çalışma saatlerinden sayılır, yarım gün o günün saatlerinin yarısıdır. Aynı takvim ayında başlayan açık ve onaylı kişisel mazeret talepleri toplanır, toplam M-04'ü aşarsa talep reddedilir; ay sonunu aşan talep başladığı aya yazılır. Aynı günde saatleri kesişmeyen iki saatlik izin çakışma sayılmaz. Saatlik izin takvimde yarım günle aynı açık renkte, saatiyle görünür. Henüz yok: raporlu izin (özel nitelikli veri, KVKK kararı bekliyor).

**Analık izni (karar 2026-12-22):** "Analık İzni Yönetmeliği" ve "Analık izni talebi" şablonları (`maternity_leave`). Yalnızca tarih aralığı istenir; rapor, gebelik haftası, çoğul gebelik ve açıklama sorulmaz, belge alınmaz. Sınır takvim günüyle hesaplanır: A-01 (24 hafta) + A-02 (çoğul gebelik eki, 2 hafta); dayanak İş Kanunu madde 74 (7578 sayılı Kanunla değişik, 1 Mayıs 2026). Çoğul gebelik sorulmadığı için 24 ile 26 hafta arasındaki talep kendiliğinden reddedilmez, yönetici değerlendirir. Yıllık izin bakiyesine dokunmaz. Evlat edinme, koruyucu aile ve engelli çocuk izinleri şablonda yoktur.
**Ücretsiz izin (karar 2026-12-22):** "Ücretsiz İzin Yönetmeliği" şablonu (`unpaid_leave`) tek parametre taşır: U-01 tek talepte en fazla iş günü (örnek 30; kanunda sabit sınır yoktur, firma belirler). "Ücretsiz izin talebi" akış şablonu: tarih aralığı + açıklama; iş günleri çalışanın takviminden sayılır; en az bir iş günü, U-01 sınırı ve aynı akıştaki başka talebin çakışmaması kurallardır; yönetici onaylar (48 iş saati, sonra üst onaylayıcı). Yıllık izin bakiyesine dokunmaz, defter kaydı yazmaz. Sınır: ücret kesintisi hesaplanmaz ve bordroya aktarılmaz (bordro dışa aktarma sonraki faz); onaylı talep kayıttır.
**Raporlar (karar 2026-12-22):** Panelde "Raporlar" sayfası dört hazır tablo sunar; her biri yalnızca o veriyi okuma yetkisi olana görünür: personel listesi (`employees.view`; sicil, ad, bölüm, pozisyon, yönetici, durum, tarihler, sözleşme, çalışma şekli; kimlik, maaş ve banka verisi yoktur), yıllık izin bakiyeleri (`employees.leave.view`), zimmet durumu (`assets.manage`) ve evrak onayları (`documents.manage`; kim onayladı, kim onaylamadı). Kişi bazlı raporlar rol kapsamına uyar (kapsam dışı kişi satırı gelmez). Ekranda ilk satırlar önizlenir, tamamı CSV olarak tarayıcıda üretilip indirilir (noktalı virgül ayraçlı, UTF-8 BOM'lu, Excel'de doğrudan açılır; `=`, `+`, `-`, `@` ile başlayan hücreler formül çalışmasın diye tırnakla başlar). Rapor başına en çok 2000 satır. Yeni yetki ve yeni veri işleme yoktur; indirme kararı kullanıcıya aittir, dosya sunucuda saklanmaz. Tarih aralığı seçilen iki rapor daha vardır (2026-12-22): izin kullanımı (`employees.leave.view`, rol kapsamına uyar; izin verisini okuyan bütün akışların onaylanmış talepleri, talebin toplam iş günüyle; mazeretin türü gösterilmez) ve avans ve masraf talepleri (`flows.view`; formunda tutar alanı olan bütün talepler, türü ve sonucuyla). Henüz yok: bordro dışa aktarma (firmanın bordro programına göre biçim kararı bekliyor), devamsızlık raporu. Bütün raporlar kişiye göre, bölüm sütunu olanlar bölüme göre de süzülür (2026-12-22); önizleme ve CSV aynı süzülmüş satırları verir. **Kayıtlı ve zamanlanmış rapor (karar 2026-12-22):** Kişi bir raporu bölüm, kişi ve dönem seçimiyle adıyla kaydeder (`saved_reports`, kişi başına en çok 20); kaydı yalnızca kendisi görür. Tarihli raporlarda dönem seçilir (bu yıl, bu ay, geçen ay, geçen hafta ya da sabit tarih) ve her açılışta o güne göre hesaplanır. Kayda hatırlatma konabilir: her pazartesi ya da her ayın 1'i, saat 09.00; sabit tarihli rapora konmaz. Kişiye bildirim, push ve e-posta gider. **E-postaya dosya eklenmez**, yalnızca raporu panelde açan bağlantı gider: personel verisi posta kutusuna çıkmaz ve satırlar o anki yetkiyle okunur. Kişi ayrıldıysa, panel erişimi ya da raporun yetkisi alındıysa veya firma kilitliyse gönderilmez.

**Özet ekranı (karar 2026-12-22):** Panelin ana sayfası iki bölümlü: "Sizi bekleyenler" (onaylarım, görevlerim ve gecikenler, onaylanacak evrak, teslim onayı bekleyen zimmet) ve "Firma durumu". Firma durumu yetkiye göre gelir: kim izinde ve bugünün kutlamaları (her üye), aktif çalışan sayısı, son 30 günde girenler, deneme süresi bitenler (`employees.view`), onay bekleyen talepler (`flows.view`), süresi dolan ve onayı eksik evraklar (`documents.manage`), açık ve geciken süreç görevleri (`checklists.manage`), zimmet durumu ve ayrılanlarda kalanlar (`assets.manage`). Yalnızca sayı ve birkaç ad döner (`overview` RPC, kendi yetkisiyle okunabilen verilerden); her satır ilgili sayfaya gider; söyleyecek bir şey yoksa satır görünmez. Yeni yetki ya da veri işleme yoktur. Henüz yok: geçmiş ve trend, bölüm kırılımı, ek göstergeler.

**Süreçler: işe giriş ve işten çıkış listeleri (karar 2026-12-22):** Yeni gelen ya da ayrılan kişi için yapılacak işleri tek kontrol listesinde toplar; akış motorundan ayrıdır (onay ve karar için değil, "yapıldı mı" takibi için). Firma başına iki liste vardır (`checklist_templates`: işe giriş, işten çıkış); ilk açılışta hazır bir örnek liste kurulur (örnek madde adları, yasal ya da zorunlu madde iddiası taşımaz), firma maddeleri değiştirir. Madde: ad, kim yapar (İK = `checklists.manage` yetkililer, kişinin yöneticisi, kişinin kendisi) ve gün sayısı (işe başlama ya da son çalışma gününe göre, eksi değer öncesi). "Süreç başlat" kişi, liste ve tarihle maddeleri gerçek son günlü ve sahipli görevlere çevirir (`checklist_runs`, `checklist_tasks`); yöneticisi olmayan kişide yönetici maddesi İK'ya düşer. Kişi ve tür başına tek açık liste olur. Görev sahiplerine bir kez uygulama içi bildirim ve push gider ("Size yeni görev atandı" + "N görev", kişi adı yok). Sistem maddeleri veriden kendiliğinden tamamlanır, saklanmaz: zimmetler iade edildi, onay isteyen evraklar onaylandı. Herkes kendi görevlerini ("Görevlerim") işaretler, İK ortak görevleri yetkililer işaretler; İK "Takip" sekmesinde ilerlemeyi ve geciken maddeleri görür, listeyi kapatır; kişi kartında "Süreçler" sekmesi ve ayrılan kişide başlatılmamış çıkış listesi için hatırlatma vardır. Şablon değişince başlamış listeler değişmez. İK, açık bir listeyi yalnızca o kişi için düzenler: görev ekler, bitmemiş görevi başka bir çalışana ya da İK'ya devreder, uymayan görevi siler. Yeni sorumlu, aynı firmada hesabı olan etkin bir çalışan olmalıdır ve bildirim alır; kendiliğinden izlenen madde devredilmez, tamamlanan görev silinmez. Liste kendiliğinden de başlayabilir: her liste için ayrı anahtar vardır, varsayılan kapalıdır. İşe giriş listesi, işe giriş tarihi en çok 7 gün önce ya da ileride olan yeni kartta başlar (mevcut personelin ilk aktarımı herkese liste açmasın diye); işten çıkış listesi, kartta durum "Ayrılış sürecinde" ya da "Ayrıldı" olup ayrılış tarihi girilince başlar, bu çalışma dönemi için çıkış listesi varsa yenisi açılmaz. Sonradan değişen ayrılış tarihi başlamış listenin son günlerini kaydırmaz. Kişi "Ayrıldı" olunca açık listelerdeki bitmemiş görevleri İK'nın ortak görevine döner ve İK'ya tek bildirim gider. Denetim kaydı liste ayarı, şablon maddeleri, listeler ve görevler için yazılır. Geciken görev için son günün ardından 1., 8. ve 15. günde sabah 09:00'da hatırlatma gider (kişi başına tek bildirim, "N görev", kişi adı yok); sahibi ayrılmış ya da hesabı olmayan görev İK'ya hatırlatılır, sistem maddeleri hatırlatılmaz. Karttaki işe giriş ya da ayrılış tarihi değişince o tarihe göre başlamış açık listenin bitmemiş görevleri aynı gün sayısı kadar kayar (elle eklenenler dahil, bildirim gitmez); bitmiş görevler ve başka bir tarihle elle başlatılan listeler değişmez, ayrılış tarihi silinirse liste olduğu gibi kalır ve İK kapatır. Henüz yok: dış sistem adımları (hesap kapatma, bordro bildirimi), mobilde ekran.

**Masraf (karar 2026-12-22):** "Masraf Yönetmeliği" şablonu (`expense`) dokuz parametre taşır: E-01 tek talepte en çok tutar (örnek 5000 TL), E-02 harcamadan sonra en geç kaç gün içinde talep açılır (örnek 30 gün), E-03 müdür onay eşiği (örnek 2500 TL), E-04…E-09 tür başına tek fiş limiti (Yemek 500, Ulaşım 1000, Konaklama 3000, Müşteri ağırlama 2000, Ofis gideri 1000, Diğer 500 TL; 0 ise limit yok). Değerler başlangıç örneğidir; firma kendi politikasına göre belirler. "Masraf talebi" akış şablonu iki alandır: **masraf satırları** ve açıklama. Bir talepte 1–20 satır olur; her satır kendi türünü, tarihini, tutarını, para birimini (TRY, USD, EUR, GBP), fişini ve isteğe bağlı notunu taşır. Toplam sunucuda TL olarak hesaplanır. Aynı dosya iki satırda kullanılamaz. Kurallar: hiçbir satırın tarihi bugünden sonra olamaz, en eski satır E-02'yi aşmaz, toplam E-01'i aşmaz (aşan talep otomatik reddedilir). Toplam E-03'e kadarsa ve hiçbir fiş kendi türünün limitini aşmıyorsa yönetici onaylar. Aksi durumda yöneticiden sonra departman müdürü de onaylar; limiti aşan satır onay ekranında "Limit üstü" işareti taşır, talep reddedilmez (her onay 48 iş saati, sonra bir üst onaylayıcı). "Avans ve masraf talepleri" raporunda her satır ayrı görünür. Ödeme görevi şablonda yoktur (finans rolü firmaya özeldir; firma akışa kendi onay ya da görev adımını ekler). Henüz yok: KDV ayrımı, muhasebe ya da bordro dışa aktarma.

**Bölüm masraf bütçesi (karar 2026-12-22):** Firma, bölüm başına aylık masraf bütçesi girer (Organizasyon, "Departmanı düzenle"; `department_budgets`, yalnızca `org.edit` okur ve yazar). Bütçe girilmemişse sınır yoktur. Talep açılırken, çalışanın bölümünde aynı ay (İstanbul saati, talebin açıldığı ay) açılmış bekleyen ve onaylanmış bütün masraf talepleri toplanır. Reddedilen ve iptal edilen talepler sayılmaz. Bu talep toplamı bütçenin üstüne çıkarıyorsa reddedilmez, yöneticiden sonra departman müdürü de onaylar. Onaylayıcılar aylık bütçeyi ve o talepten önce kullanılan tutarı görür. Hesap talep açıldığı anda yapılır, sonradan yenilenmez; kişi bölüm değiştirirse talepleri yeni bölümünde sayılır. Akış editöründe karşılığı "Bölümün aylık masraf bütçesi" veri okumasıdır (`expense`: `budget`, `spent`, `over`).

**Döviz kuru (karar 2026-12-22):** Döviz tutarı, harcama tarihindeki TCMB döviz satış kuruyla TL'ye çevrilir. O gün bülten yoksa (hafta sonu, tatil, henüz yayımlanmamış gün) önceki son bülten kullanılır; 15 günden eskisi kullanılmaz ve satır "kuru bulunamadı" hatası alır. Kullanılan kur ve bülten tarihi talebe yazılır, sonradan değişmez. Kurlar `exchange_rates` tablosundadır (kişisel veri değildir, bütün firmalar için ortaktır; oturum açan okur, yalnızca sunucu yazar). BFF'in saatlik `/v1/cron/lifecycle` görevi son 120 günün eksik iş günlerini, çalışma başına en çok 10 bülten olarak TCMB'den alır; geçmiş bir iş gününde dosya yoksa o gün boş kaydedilir. TCMB'ye ulaşılamazsa görevin diğer işleri etkilenmez, sonraki çalışma yeniden dener.

**Süreç görevlerine yorum (karar 2026-12-22):** Görevin o anki sorumlusu ve `checklists.manage` yetkilileri her göreve yorum yazar ve okur (en çok 1000 karakter, görev başına 200 yorum; `checklist_task_comments`). Listenin konusu olan kişi, sorumlusu olmadığı görevin yorumlarını görmez. Görev devredilirse yorumları yeni sorumlu okur, eskisi artık okuyamaz; ekran bunu yazarken söyler. Kapalı listeye yorum yazılmaz. Yorumu yazan ya da yetkili siler, liste kapandıktan sonra da. Sorumlu yazınca yetkililere, yetkili yazınca sorumluya ve o göreve daha önce yazmış yetkililere bildirim ve push gider ("Bir süreç görevine yorum yazıldı"; yorum metni ve kişi adı yok). Görev başına tek okunmamış bildirim olur, yorumlar açılınca okundu sayılır.

**Ekip içi sohbet (karar 2026-12-22):** `panel.access` yetkisi olan kişiler aynı firmada birebir ya da grup halinde yazışır; mobil kapsam dışıdır. Bir konuşmayı yalnızca içindeki kişiler okur: Firma Sahibi içinde olmadığı konuşmayı, Motivera ekibi hiçbir konuşmayı açamaz; bunun için bir ekran ya da yetki yoktur. Gruba sonradan eklenen kişi önceki mesajları görmez. Grubu kuran kişi yönetir (ad, ekleme, çıkarma); yöneticilerin hiçbirinin panel erişimi kalmadıysa grubun her üyesi yönetebilir. Sınırlar: grupta en çok 100 kişi, mesajda en çok 10 dosya, dosya başına 20 MB (PDF, görsel, Office, TXT, CSV). Yazan kişi mesajını düzenleyebilir ya da silebilir; silinen mesajın yerinde "Bu mesaj silindi" yazar. Saklama süresini firma seçer (`tenants.chat_retention_months`: 1, 3, 6 ay, 1, 2, 3, 5 yıl); seçilmedikçe mesaj silinmez, seçilince süresi dolan mesaj ve dosyalar her gece silinir. Tablolar `private` şemasındadır (`chat_conversations`, `chat_members`, `chat_messages`, `chat_files`) ve yalnızca üyeliği denetleyen RPC'lerle okunur. Gerçek zamanlı kanal kişiye özeldir (`tenant:<firma>:chat:<kişi>`) ve yalnızca kimlik taşır, mesaj metni taşımaz. Yeni mesaj `notifications` tablosuna yazılmaz; açık panelde sayaç ve kısa uyarı gösterilir. Kilitli firmada sohbet kapalıdır.

**Evrak kütüphanesi, ilk parça (karar 2026-12-22):** Firmanın yönetmelik, el kitabı ve formları (`company_documents`: başlık, kategori, kısa açıklama, geçerlilik bitişi, "okudum, onayladım" isteği, durum etkin / arşiv). Her yükleme bir sürümdür (`document_versions`, PDF, en fazla 10 MB, özel `library` alanı, yol `{firma}/{uuid}.pdf`, açma 2 dakikalık imzalı bağlantı). Yeni sürüm sayıyı artırır; onay isteyen evrakta herkes yeniden onaylar (`document_acks`: kim, hangi sürüm, ne zaman). `documents.manage` yetkisi (İK şablonunda) yükler, sürüm ekler, düzenler, arşivler ve onay raporunu görür; hesabı olan her etkin personel etkin evrakları okur ve onaylar (`my_documents`, `ack_document`). Onay isteyen evrak eklenince ya da yeni sürüm çıkınca hesabı olan herkese uygulama içi bildirim ve push gider ("Okumanız gereken evrak" + başlık, kişi verisi yok). Geçerlilik bitişine 30 gün kala rozet çıkar ve `documents.manage` rolü olan kişilere bir kez bildirim gider (süre dolunca bir kez daha; tarih değişirse yeniden başlar). Onay istenen evrakta onaylamayanlara yayından 3 gün sonra, sonra haftalık, sürüm başına en çok 3 kez hatırlatma gider (her gün 09:00, `run_document_reminders`). Yazma yalnızca fonksiyonlarla, denetim kaydı üç tabloya da yazar. Evrak tüm firmaya ya da seçili bölüm, lokasyon veya kişilere gösterilir (2026-12-22, `document_targets`). Üyelik canlı okunur: bölüme ya da lokasyona sonradan gelen evrakı görür, ayrılan görmez. Hedef dışındaki kişi evrakı listede görmez, dosyasını açamaz, onaylayamaz; onay sayısı, rapor, hatırlatma, Özet ve Süreçler yalnızca hedefi sayar. Hedef değişince yeni kişilere bildirim gider, çıkanların bildirimi silinir. Seçilen bölüm ya da lokasyon silinirse hedeften düşer; hedefi kalmayan evrakı yalnızca yöneticiler görür. Henüz yok: arşivdeki dosyanın silinmesi (saklama süresi KVKK kararı), zararlı yazılım taraması, kota.

**Zimmet, ilk parça (karar 2026-12-22):** Kalem (`assets`: firma içinde benzersiz zimmet numarası, ad, kategori, seri no, not; durum depoda / zimmetli / kullanım dışı) ve zimmet kaydı (`asset_assignments`: kime, ne zaman, kim verdi, kişinin teslim onayı, iade ve durum notu; bir kalemin aynı anda tek açık zimmeti olur). `assets.manage` yetkisi (İK şablonunda) kalem ekler/düzenler, zimmet verir, iade alır, kalemi kullanım dışı bırakır (yalnızca depodaki kalem; geçmiş silinmez). Zimmet verilince kişiye uygulama içi bildirim ve push gider ("Size zimmet verildi", gövde kalem adı); kişi uygulamadan ya da panelden "Teslim aldım" diyerek dijital teslim tutanağını onaylar (`confirmed_at`). Herkes yalnızca kendi zimmetlerini görür (`my_assets`); yönetici kişinin zimmet geçmişini okur (`employee_assets`). Tablolar yalnızca yöneticiye okunur, yazma RPC'lerledir; denetim kaydı her iki tabloya da yazar. Çalışan kartında `assets.manage` yetkisi olana "Zimmet" sekmesi (açık ve iade edilmiş zimmetler) görünür. Ayrılan kişinin kartında açık zimmet varsa uyarı çıkar (engellemez). Panelde toplu ekleme (satır satır yapıştırma) ve kategori önerisi vardır. Toplu ekleme tek istekte hep ya da hiçtir (`import_assets`, en çok 200 satır; yapıştırma ya da CSV). "Etiketleri yazdır" QR etiket sayfası açar (QR yalnızca zimmet numarasını taşır, kişisel veri yok); zimmetli kalemde "Tutanağı yazdır" teslim tutanağını yazdırır (PDF olarak kaydedilebilir). Etiketler A4 kağıda 2 sütun ya da etiket yazıcısına her etiket ayrı sayfa olarak basılır; yazıcı etiketinin ölçüsü (en 25–150 mm, boy 15–100 mm) yazdırırken girilir ve o tarayıcıda hatırlanır, çünkü ölçü firmaya değil yanındaki yazıcıya bağlıdır. Kişi teslimi Motivera'da onayladıysa "Belgelere kaydet", tutanağı onay tarihi ve saatiyle kişinin Belgeler sekmesine "Zimmet tutanağı" olarak ekler (PNG; `employees.documents.edit` yetkisi gerekir, aynı tutanak ikinci kez kaydedilmez). Kağıda imzalanan tutanak taranıp Belgeler'e elle yüklenir.
**Duyuru, ilk parça (karar 2026-12-22):** Yayınla ve okundu onayı. Taslak `announcements.manage` yetkisiyle hazırlanır (başlık, metin, kitle: tüm firma, seçilen bölümler ya da seçilen kişiler, isteğe bağlı "okundu onayı iste"). Yayınlanan duyurunun metni değişmez (onaylanan şey sonradan değişmesin), yalnızca arşivlenir; taslak silinir. Yayınlanırken alıcılar o an kitleye uyan, ayrılmamış çalışanlar olarak sabitlenir (sonradan işe girenler eski duyuruyu almaz), her alıcıya uygulama içi bildirim (`announcement`) düşer ve push gider (başlık: "Yeni duyuru", gövde: duyuru başlığı). Alıcı duyuruyu açınca `read_at`, "Okudum, anladım" deyince `acked_at` yazılır; yönetici "Kim okudu" raporunda kişi bazında görür. Panelde herkes "Duyurular" sayfasında kendi duyurularını okur; yetkili ayrıca yönetim bölümünü görür. **KVKK:** kimin duyuruyu ne zaman okuduğu ve onayladığı kişisel veri işlemedir (iş ilişkisinin gereği, aydınlatma metnine eklenmeli); saklama süresi §20 listesinde tanımlanacak. **Tür ve kapak (karar 2026-12-22):** duyurunun on türü vardır (genel, İK, operasyon, politika, acil, eğitim, etkinlik, doğum günü, aramıza katılan, yıl dönümü); kapak türden otomatik seçilir, görseller `brand/announcement-covers/` altındadır (web SVG'leri doğrudan kullanır, mobil paketler). Yönetici türü kart seçiciden seçer; politika ve acil türlerinde "okundu onayı iste" varsayılan olarak açık başlar. **Otomatik kutlamalar (karar 2026-12-22):** doğum günü, aramıza yeni katılan ve çalışma yıl dönümü kimse tarafından duyuru olarak yazılmaz; sistem personel kartından (doğum tarihi, işe giriş tarihi; yalnızca aktif ve izinli kişiler) üretir ve mobilde/panelde her gün "Bugün" olarak gösterir (avatar ya da ad-soyad baş harfleri, ad soyad, bilgi, görev). Firma hangi türlerde push gitsin seçer (varsayılan kapalı; `announcements.manage`); push 09:00'dan sonra günde bir kez, kutlanan kişiler hariç herkese, isimsiz genel metinle gider. Doğum yılı gösterilmez; 29 Şubat ortak yıllarda 28 Şubat'ta kutlanır; yeni katılan 7 gün görünür; yıl dönümü 1. yıldan başlar. Doğum tarihi KVKK'da kişisel veridir: yalnızca gün ve ay kullanılır, yıl ve yaş açığa çıkmaz. Kutlama bildirimi diğer bildirimlerle aynı süre saklanır (90 gün).
**Zamanlı yayın ve hatırlatma (karar 2026-12-22):** Taslak, gelecekteki bir zamana (en çok bir yıl) zamanlanabilir; zamanlanan duyuru yayındaki gibi değiştirilemez (değiştirmek için zamanlama kaldırılır, taslağa döner). Her dakika çalışan görev vakti gelenleri manuel yayınla aynı mantıkla yayınlar; o sırada alıcı kalmadıysa duyuru taslağa döner. Yayındaki duyuru için yönetici okumayanlara (okundu onayı isteniyorsa onaylamayanlara) hatırlatma gönderebilir: duyuru başına günde en fazla bir kez, uygulama içi bildirim ve push ("Duyuru hatırlatması", gövde duyuru başlığı). Hatırlatma bildirimi diğerleriyle aynı süre saklanır (90 gün). Duyuruda "Okumayana otomatik hatırlat" açılırsa (2026-12-22, varsayılan kapalı) aynı hatırlatma yayından 3 gün sonra, sonra haftalık, en çok 3 kez kendiliğinden gider (her gün 09:00, `run_announcement_reminders`); elle gönderilen hatırlatma sonraki otomatik olanı bir hafta öteler. Kitle seçeneklerine lokasyon eklendi (2026-12-22): alıcılar yine yayın anında sabitlenir, pozisyonu olmayan personel de tüm firma duyurularını alır.
**Anket (karar 2026-12-22):** Duyuruya tek soruluk anket eklenebilir (2-10 seçenek, tek ya da çoklu seçim). Yönetici oylamanın gizli (varsayılan) ya da isimli olacağını seçer; yayından sonra değişmez ve alıcıya oy vermeden önce söylenir. Gizli oylamada seçim kişiyle birlikte saklanmaz, yalnızca "oy verdi" bilgisi tutulur (ikinci oyu önlemek için, kimse okuyamaz) ve sonuçlar 3 oydan sonra görünür. İsimli oylamada kimin neyi seçtiğini yalnızca `announcements.manage` sahipleri görür. Alıcı bir kez oy verir, oyunu değiştiremez, oy verince toplamları görür. Duyuru arşivlenince oylama kapanır.

**Editör (karar 2026-12-22):** duyuru metni zengin editörle yazılır (başlık, kalın/italik/üstü çizili, liste, alıntı, bağlantı, ayraç; geri al/yinele, karakter sayacı) ve Markdown alt kümesi olarak `body` içinde saklanır (şema değişmedi; HTML saklanmaz, böylece web ve mobil aynı metni güvenle çizer; bağlantılar yalnızca http/https/mailto). Editörün yanında "Telefonda böyle görünür" önizlemesi (kapak, tür, başlık, biçimli metin, onay düğmesi) bulunur. Yayın bir soru onayıyla yapılır ("Duyuru yayınlansın mı?"; ne olacağı üç maddeyle). Tür ikonları `brand/announcement-icons/` altındadır (web SVG, mobil PNG üçlüsü). Doğum günü, aramıza katılan ve yıl dönümü türlerinin personel verisinden otomatik duyuru üretmesi (kişi seçimi, saklama ve KVKK onayı) ayrı bir karardır. Eksikler: ek dosya, ekip hedefleme.

---

## 11. Bordro Yaklaşımı

- Motivera **bordro hesaplamaz.** Bordronun **girdilerini** üretir: izin, avans kesintisi, fazla mesai, prim, eksik gün.
- Ay sonunda girdiler bir **bordro dönemi** olarak kilitlenir. Excel olarak veya Logo/Mikro içe aktarma formatında dışa aktarılır.
- **İleride:** API ile Logo, Mikro, Netsis gibi bordro yazılımlarına otomatik aktarım.
- **İleride (bilgilendirme amaçlı):** Net-brüt hesaplayıcı ve tahmini bordro görünümü.

---

## 12. Bildirimler

- **Kanallar:** Mobil push (Expo Push), e-posta (Resend), SMS (İleti Merkezi), uygulama içi bildirim merkezi.
- **Bildirim matrisi:** Firma, hangi olayın hangi kanaldan gideceğini belirler. Çalışan izin verilen ölçüde kendi tercihlerini ayarlar.
- **Uygulama içi bildirim merkezi (PR, karar 2026-12-21):** `notifications` tablosu, kişi başına bir satır: `kind` (`approval_requested`, `approval_reminder`, `approval_escalated`, `approval_decided`, `flow_failed`) ve küçük bir `data` nesnesi (akış adı, talep edenin adı, karar). Metni istemci üretir (panel şimdi, mobil sonra), yani söz değişikliği migration istemez. Motor bildirimi outbox satırının yanında kendisi yazar: onay istenince onaylayıcıya, süre dolmak üzereyken hatırlatma, süre aşımında geciken onaylayıcıya ve yeni onaylayıcıya, karar verilince talep edene, akış durunca firma sahibine. Kişi yalnızca kendi satırlarını okur ve yalnızca `read_at` alanını değiştirir; Realtime açık paneli anında günceller (RLS geçerli). Panelde üst çubukta zil vardır. Bildirimler 90 gün sonra, okunanlar 30 gün sonra silinir. Akış `notify` düğümü şimdilik uygulama içi kanalı kullanmaz.
- **Sessiz saatler:** Kritik olmayan bildirimler mesai dışında ertelenir.
- **Deep link:** Push bildirimine dokunulunca mobil uygulama ilgili kaydın ekranında açılır.
- **Kotalar:** SMS paket bazlı kotaya tabidir.
- **E-posta teslim edilebilirliği:** SPF, DKIM ve DMARC kayıtları doğrulanır, sistem e-postaları ile ticari e-postalar ayrı gönderim akışlarında tutulur. Resend'de açılma ve tıklama izleme kapalıdır (bağlantılar yeniden yazılmaz). E-postadaki bağlantılar `motivera.app` alanına gider; tek kullanımlık token sayfadaki butona basılınca harcanır, böylece bağlantıyı önceden açan e-posta tarayıcıları (Outlook Safe Links) token'ı tüketmez.
- **E-posta şablonları (karar 2026-12-14):** Sistemin gönderdiği her e-posta, yer tutucularıyla birlikte `packages/shared/src/email-templates.ts` kayıt defterinde tanımlıdır; yeni e-posta veya değişken önce buraya eklenir. HQ panelinde, HQ yetkisine bağlı bir ekranda tüm şablonlar görüntülenir ve düzenlenir: kod düzenleyici (CodeMirror 6), masaüstü/mobil canlı önizleme, yer tutucu otomatik tamamlama ve bilinmeyen yer tutucu uyarısı, örnek veri ve kendi adresine test gönderimi. Auth e-postaları (doğrulama, şifre sıfırlama, davet) Supabase **Send Email Hook** ile BFF'e gelir, BFF şablonu veritabanından işleyip Resend ile gönderir. Şimdilik yalnızca HQ düzenler (global şablon); firma bazında özelleştirme ayrı bir karardır. Sıra: HQ temeli (PR 1.4) sonrası, PR 1.6.

---

## 13. Mobil Uygulama (Expo) Entegrasyonu

- Mobil uygulama ayrı bir kod tabanında **Expo** ile geliştirilir. Web/backend deposu (Claude Code ile geliştirilen) backend'in ve dokümanın sahibidir.
- **Mobil teknik doküman** web/backend deposunda `docs/mobile/` altında tutulur:
  - Giriş akışı (telefon + şifre, ilk girişte SMS kodu, oturum yenileme)
  - Firma tespiti ve çoklu firma seçimi
  - API uçları, istek/yanıt örnekleri, hata kodları
  - Veri modeli ve yetki kuralları
  - Gerçek zamanlı kanallar
  - Push bildirim kaydı ve deep link şeması
  - Dinamik form tanımının mobilde çizimi
  - Sürüm uyumu ve zorunlu güncelleme. **PR 2.4f:** HQ "Mobil uygulama" sayfasında (`hq.mobile.manage`) iOS ve Android için minimum ve son sürümü ve mağaza adresini ayarlar (`mobile_app_versions`). Uygulama açılışta `GET /v1/mobile/config` sorar; minimumun altındaysa durur ve mağazaya yönlendirir, son sürümün altındaysa güncelleme önerir. Başlangıç değeri `0.0.0`'dır, yani HQ ayarlayana kadar hiçbir sürüm engellenmez.
  - Değişiklik günlüğü (her API değişikliği tarihli)
- **Kural:** Backend'de yapılan her değişiklikte mobil doküman aynı anda güncellenir. Bu kural `CLAUDE.md` dosyasına kalıcı talimat olarak yazılır.
- **Firma tespiti:** Kullanıcı telefonunu veya e-postasını girer, sistem firmasını bulur. Birden fazla firmada kaydı varsa seçim ekranı çıkar.
- **Tek uygulama:** "Motivera" adıyla tek mağaza uygulaması. Firmaya özel uygulama (white-label) ileride üst paket olarak değerlendirilir.
- **Demo firma:** Hazır personel ve taleplerle dolu sabit bir test firması. Hem geliştirmede hem mağaza incelemesinde demo hesap olarak kullanılır.
- **Mağaza kuralları:** Apple uygulama içinden hesap silme talebi seçeneği istiyor. Çalışan hesabı firmaya bağlı olduğundan bu talep İK onay akışına bağlanır. Kesin kural mağaza başvurusu öncesi kontrol edilir.
- **Mobil API yolu:** Mobil uygulama veriye Supabase üzerinden (RLS korumalı) ve gerekli yerlerde BFF'teki versiyonlu uçlar (`/v1/...`) üzerinden erişir. Hangi işlemin hangi yoldan gittiği `docs/mobile/` içinde belirtilir.

---

## 14. Kayıt, Kurulum ve Firma Yaşam Döngüsü

### 14.1 Kayıt formu
| Alan | Not |
| --- | --- |
| Ad Soyad | Firma Sahibi hesabı |
| İş e-postası | Resend ile doğrulama linki |
| Cep telefonu | İlk girişte SMS kodu ile doğrulama, sadece +90 |
| Şifre | Sızdırılmış şifre kontrolü (Supabase Pro'ya geçilince açılır; ücretsiz planda kapalı) |
| Firma adı | Slug önerisi buradan üretilir |
| Çalışan sayısı aralığı | 1–10 / 11–50 / 51–200 / 201–500 / 500+ |
| Sektör | Sektöre uygun şablonlar |
| Unvan | İK / Yönetici / Sahip / Diğer |
| Kullanım koşulları + KVKK aydınlatma onayı | Zorunlu |
| Ticari ileti izni | İsteğe bağlı, ayrı kutu (İYS) |
| Bizi nereden duydunuz? | İsteğe bağlı |

Fatura bilgileri (unvan, vergi dairesi/no veya TCKN, adres, e-fatura mükellefiyeti) **ödeme adımında** istenir.

### 14.2 Kurulum sihirbazı (ilk giriş, atlanabilir adımlar)
1. Logo, marka rengi, slug; firma sahibinin işe giriş tarihinin doğrulanması (izin hakedişi bu tarihe dayanır)
2. Yapı tipi: tek organizasyon / çoklu organizasyon (kayıt organizasyon açmaz, ilk organizasyon burada açılır)
3. Departmanlar (sektöre göre öneri)
4. Roller (firma kendi rollerini oluşturur; hazır şablon yoktur)
5. Çalışma takvimi ve resmi tatiller
6. Personel aktarımı (Excel şablonu veya tek tek ekleme)
7. İlk akış şablonları (avans, izin)
8. Ekip arkadaşlarına rol verme (personel kartından)

İlerleme durumu HQ'da görünür. Kurulumu yarım kalan firmalar satış ekibi tarafından takip edilir.

**İlk sürüm (PR U3, 2026-12-17):** Sihirbaz yerine Genel bakışta bir kurulum listesi vardır. Adımlar: organizasyon, roller, personel, aydınlatma metni, ilk yönetmelik. Her adımın bitip bitmediği firmanın verisinden okunur, ayrıca saklanmaz (`setup_steps`). Bir adımın "Başla" düğmesini yalnızca o işin yetkisi olan görür. Listeyi yalnızca firma sahibi gizler ve yeniden açar (`tenants.setup_hidden_at`). HQ, Firmalar listesinde her firmanın ilerlemesini görür (`hq_setup_progress`, `hq.tenants.view`). Marka rengi, sahibin işe giriş tarihinin doğrulanması, çalışma takvimi ve akış şablonları kendi ekranları geldikçe listeye eklenir. **Firma profili (2026-12-22):** Listenin ilk adımıdır, ticari unvan girilince tamamlanır. Profilde logo, genel bilgiler, ticari ve vergi bilgileri, iletişim ve merkez adresi, SGK ve iş güvenliği bilgileri vardır; hepsi isteğe bağlıdır. `settings.edit` yetkisi olan düzenler, diğer panel kullanıcıları salt okunur görür. HQ aynı profili Firmalar altında salt okunur görür (`hq.tenants.view`).

### 14.3 Yaşam döngüsü
| Durum | Süre | Davranış |
| --- | --- | --- |
| **Deneme** | 14 gün | Tam erişim. 7., 11., 13. ve 14. gün e-posta ve panel uyarısı |
| **Aktif** | — | Ödeme alındı |
| **Kilitli** | 30 gün | Çalışanlar giriş yapamaz. Firma Sahibi sadece ödeme yapmak ve verisini dışa aktarmak için girebilir. 1., 15., 25. ve 29. gün hatırlatma |
| **Anonimleştirmeye hazır** | 30. günden sonra | HQ'da kuyrukta listelenir |
| **Anonimleştirildi** | — | HQ'dan onayla tetiklenir, geri alınamaz |

- Anonimleştirmede kişisel veriler anonimleştirilir. **Fatura ve ödeme kayıtları** Vergi Usul Kanunu gereği saklanır.
- Anonimleştirme işlemi denetim kaydına yazılır.
- **Anonimleştirme, uygulama (2026-12-22):** HQ "Firmalar" panelinde, yalnızca "Anonimleştirmeye hazır" firmada ve `hq.tenants.manage` yetkisiyle açılır. Firma adı yazılır, veri kopyasının teslim edildiği işaretlenir, gerekçe girilir. Polar aboneliği sürüyorsa reddedilir. `hq_anonymize_tenant` tek işlemde firmanın `tenant_id` taşıyan bütün tablolarını siler; yeni tablo kendiliğinden kapsanır, satır kalırsa işlem geri alınır. **Kalanlar:** adı ve adresi nötr yapılmış firma satırı, durum geçmişi, abonelik kaydı (Polar'daki ödeme kayıtlarına bağ) ve içeriği boşaltılmış denetim kayıtları. Başka firması olmayan ve HQ ekibinde bulunmayan kişilerin giriş hesabı da silinir; bu yüzden anonim firmanın sahibi yoktur (`owner_user_id` boş). Storage dosyalarını saatlik lifecycle cron'u siler (`anonymized_tenant_files`), yarıda kalan silme sonraki çalışmada sürer.
- **Firma verisinin kopyası (karar 2026-12-22):** Yalnızca Firma Sahibi, panelde `/{firma}/veri-kopyasi` sayfasından indirir; firma kilitliyken de açıktır. Biçim tek ZIP: Excel'de açılan CSV tablolar ve yüklenen dosyalar. Kapsam: personel, organizasyon, izin, talep ve onaylar, duyuru, evrak, zimmet, süreçler, disiplin, yönetmelik ve yasal metinler. TCKN, SGK sicil no, IBAN, maaş, sağlık bilgisi, disiplin açıklaması, personel belgeleri ve talep dosyaları yalnızca ayrıca işaretlenince eklenir; "Ücret ve banka" ve özel nitelikli veri anahtarları ile çalışanın rızası burada da geçerlidir. İndirmeden önce şifre yeniden yazılır; veritabanı son 15 dakikada şifreyle açılmış oturum ister (`export_tenant_data`). Dosyalar indirmeden sonra bir saat okunabilir. ZIP tarayıcıda oluşur, sunucuda kopya kalmaz.
- **Dışa aktarma izi:** Her indirme `audit_log`'a `action = 'export'` olarak yazılır: firma, kişi, zaman, kapsam (hassas, ücret, sağlık), dosya ve çalışan sayısı; kişisel veri yazılmaz. HQ ekibi bu kaydı firma bazında okur.
- **HQ denetim ekranı (2026-12-22):** "Firmalar" yan panelinden açılır (`/firmalar/{id}/denetim`, `hq.tenants.view`). Firmadaki işlemleri yeniden eskiye listeler: zaman, kişi, işlem, konu ve kısa ayrıntı. Türe göre süzülür: veri kopyası, hassas bilgi görüntüleme, değişiklik. Aynı işlemde yazılan kayıtlar tek satırda toplanır. Verinin içeriği (eski ve yeni değer) HQ'da gösterilmez, istemciye de istenmez. Kişi ve tarih aralığıyla da süzülür.
- **HQ'nun kendi kayıtları (2026-12-22):** HQ'da "Denetim kayıtları" (`/denetim`, `hq.staff.view`): HQ ekibi, HQ rolleri, paketler ve hazır rol şablonlarındaki değişiklikler. Veritabanı da aynı ayrımı uygular: firma kayıtlarını okumak `hq.tenants.view`, firmasız kayıtları okumak `hq.staff.view` ister; yetkisiz HQ hesabı kayıt okuyamaz.
- **Firma denetim ekranı (2026-12-22):** Aynı liste firma panelinde "Denetim kayıtları" sayfasındadır (`/{firma}/denetim`, `audit.view`; varsayılan olarak yalnızca Firma Sahibi). Kişiler personel kartındaki adla görünür, ayrılanlar dahil; Motivera ekibinin işlemleri isimsiz, "Motivera ekibi" olarak listelenir. Seçime uyan kayıtlar CSV olarak iner (en çok 10.000 kayıt).
- HQ'dan **deneme uzatma** ve **manuel aktifleştirme** (havale ile ödeme) yapılabilir.
- Durum değişiklikleri gerçek zamanlıdır. Kilitleme, açık oturumlara anında uygulanır.
- **Uygulama (PR 1.7, karar 2026-12-14):** Geçişleri Supabase'de pg_cron 15 dakikada bir çalıştırır (`private.run_tenant_lifecycle`). Süresi dolan deneme kilitlenir. 30 gün kilitli kalan firma "Anonimleştirmeye hazır" olur. Kilidin başlangıcı, durum geçmişindeki son kilit kaydıdır. "Anonimleştirmeye hazır" firma, anonimleştirme yapılana kadar kilitli gibi davranır: Firma Sahibi girip ödeme yapabilir, ödeme gelirse firma aktif olur. Sona eren Polar aboneliği bu firmayı kilitliye geri çekmez. Hatırlatma e-postalarını BFF gönderir: Hostinger cron saatte bir `/v1/cron/lifecycle` adresini `CRON_SECRET` ile çağırır, `claim_tenant_notices()` her hatırlatmayı bir kez verir, gönderilemeyen hatırlatma bir sonraki çalışmada yeniden denenir. Deneme hatırlatmaları kalan güne göre hesaplanır, böylece HQ denemeyi uzatınca yeniden başlar. Denemenin son 7 gününde panelin her sayfasında uyarı görünür; Firma Sahibi abonelik bağlantısını görür.

### 14.4 Deneme kötüye kullanımı
- Aynı telefon numarası veya aynı kurumsal e-posta alan adı ile ikinci deneme açılamaz.
- Kişisel e-posta adresleriyle (Gmail vb.) yapılan kayıtlar kabul edilir ama HQ'da işaretlenir.

---

## 15. Paketler ve Ödeme

- **Model:** Aktif çalışan başı aylık ücret, kademeli paketler (Başlangıç / Profesyonel / Kurumsal).
- Modüller, özellikler ve kotalar (depolama, SMS, akış sayısı) pakete göre açılır. Paket yönetimi HQ'dan yapılır.
- Aylık ve yıllık ödeme seçeneği; yıllıkta indirim.
- **Ödeme sağlayıcı: Polar** (hesap kuruldu, entegrasyon bağlandı). Abonelik ve ödeme olayları Polar webhook'ları ile BFF'e gelir (imza doğrulaması zorunlu), paket ve kota durumu HQ'da bu olaylara göre güncellenir.
- **Açık karar:** Polar'ın düzenlediği fatura ile Türkiye'deki fatura/e-fatura yükümlülüğünün (muhasebeci ile) netleştirilmesi; ek e-fatura entegratörü gerekip gerekmediği.
- **Karar (2026-12-14):** Faturalanan "aktif çalışan", çıkışı yapılmamış her kayıtlı personeldir. Polar'da koltuk (seat) olarak tutulur. Personel modülü gelene kadar ilk ödemede koltuk sayısını Firma Sahibi seçer; sonra BFF koltuk sayısını aktif personel sayısına göre günceller.
- **Tanımlanacak:** Ay içi çalışan artış/azalışında ücret hesabı, ödeme başarısızlığında yeniden deneme ve uyarı süreci.
- **Uygulama (PR 1.6a):** Paketler HQ "Paketler" ekranından yönetilir (`hq.plans.manage`). Her pakette çalışan başı aylık ve yıllık fiyat, en az kişi sayısı ve kotalar bulunur (depolama, SMS, akış); boş kota sınırsızdır. Paket, BFF üzerinden Polar'da iki ürün olarak oluşturulur (aylık ve yıllık, TRY, koltuk bazlı fiyat). Fiyat değişikliği yalnızca yeni ödemelere uygulanır, mevcut abonelikler eski fiyatla sürer. Arşivlenen paket yeni ödemede sunulmaz. Paket isimleri, fiyatlar ve kotalar hâlâ açık karardır (bkz. Açık Kararlar 3); HQ'dan girilir, koda yazılmaz. Modül eşleştirmesi modüller geldikçe eklenir.
- **Fatura (karar 2026-12-22, muhasebeciyle teyit edildi):** Abonelik faturalarını Motivera kesmez; ödeme, vergi hesabı ve fatura Polar üzerinden yürür ve Firma'ya Polar iletir (Kullanım Koşulları 6.3). Motivera'da e-fatura entegratörü ya da kendi fatura kesme akışı kurulmaz. Firma, fatura bilgilerini (unvan, vergi no, adres) abonelik sırasında Polar'a girer. Bu karar §21 madde 2'yi kapatır; o bölüm yönergeye uygun olarak ayrıca düzenlenmedi.
- **Koltuk senkronu (PR 1.6c, 2026-12-15):** Saatlik lifecycle cron'u (BFF) `seat_drift()` ile koltuk sayısı aktif çalışan sayısından farklı olan abonelikleri bulur ve Polar'da koltuk sayısını günceller (`PATCH /v1/subscriptions/{id}`). Koltuk hiçbir zaman paketin en az kişi sayısının ve 1'in altına inmez. İptal edilmiş veya dönem sonunda iptal edilecek aboneliğe dokunulmaz. Dönem içi fark Polar'ın orantılama ayarına göre faturalanır. Yeni değer imzalı `subscription.updated` webhook'uyla geri yazılır. Mobil API değişmez.
- **Uygulama (PR 1.6b):** Abonelik panelde `/{firma-slug}/abonelik` sayfasından yönetilir; bu sayfayı yalnızca Firma Sahibi açar, kilitli firmada da açar. Sahip paketi, ödeme dönemini ve çalışan sayısını seçer. BFF bir Polar ödeme oturumu açar. Sayfa yataydır: solda paket, dönem, çalışan sayısı, fatura e-postası ve toplam; sağda Polar ödeme formu sayfanın içinde (gömülü, Türkçe) açılır. Form açılmazsa Polar sayfasına bağlantı verilir. Polar müşterileri e-postayla tekil olduğundan her firma ayrı bir fatura e-postası kullanır; birden fazla firmanın sahibi olan kişi her firma için ayrı adres girer. Gömme için Polar'da `panel.motivera.app` izinli adres olarak tanımlıdır. Firma kimliği Polar müşterisinin dış kimliği (`external_customer_id`) olur. Kart, çalışan sayısı, fatura ve iptal işlemleri Polar müşteri portalındadır. Polar webhook'u (`/v1/webhooks/polar`, Standard Webhooks imzası) `tenant_subscriptions` tablosunu günceller. Abonelik aktif, denemede veya ödeme bekliyor durumuna geçince firma aktif olur. Abonelik sona erince (iptal, ödenmedi, süresi doldu) firma kilitlenir. Firma durumu yalnızca abonelik durumu değişince değişir, böylece HQ'nun kilidi çalışan sayısı güncellemesiyle açılmaz. Sırası bozuk gelen eski olaylar yok sayılır. Her değişiklik firma durum geçmişine yazılır.

---

## 16. Güvenlik ve Bot Koruması

**Kayıt ve formlar**
- Cloudflare Turnstile (görünmez doğrulama). **Karar (2026-12-14):** Supabase Auth CAPTCHA açık; giriş, kayıt ve şifre sıfırlama dahil tüm Auth çağrıları (web ve mobil) Turnstile token'ı ister. Bu, BFF'teki giriş kilidini atlayan doğrudan Supabase denemelerini de yavaşlatır (bkz. Giriş)
- Honeypot alanı
- Geçici e-posta engeli
- IP bazlı hız limiti (ör. saatte en fazla 3 kayıt)

**SMS koruması (SMS pumping'e karşı)**
- Sadece +90 numaralar
- Numara başı saatte en fazla 3, IP başı saatte en fazla 10 kod (karar 2026-12-16: bir firmanın çalışanları ilk gün aynı ofis ağından kod isteyebilir)
- Mobil uygulama Turnstile'ı WebView'de `motivera.app/mobil/dogrulama` sayfasından yükler; site key yalnızca Motivera alan adlarında geçerlidir
- SMS formu Turnstile arkasında

**Giriş**
- 5 hatalı denemede 15 dakika kilit, tekrarında kademeli artış ve kullanıcıya bildirim. Ücretsiz planda Supabase Auth hook'u olmadığı için kilit BFF'te tutulur (giriş BFF üzerinden geçer). **Uygulama (PR 1.3a):** her kilit bir öncekinin 4 katı sürer (15 dk, 1 sa, 4 sa, 16 sa), üst sınır 24 saat; 24 saat hatasız geçince sayaç ve kademe sıfırlanır. Kilidi başlatan denemede, adres gerçek bir hesaba aitse hesap sahibine BFF'ten (Resend) bildirim gider. Kilit bilinmeyen adreslerde de aynı davranır, hesap varlığı sızmaz. Sınır: Supabase'e doğrudan yapılan giriş denemeleri BFF kilidini atlar, ancak her deneme yeni bir Turnstile token'ı ister ve Supabase'in kendi hız sınırına takılır Şifre değişince (sıfırlama bağlantısı veya ayarlar) o adresin kilidi veritabanı tetikleyicisiyle kalkar (PR 1.3b).
- Şifre sıfırlamada hız limiti
- Sızdırılmış şifre kontrolü: **ertelendi**, Supabase Pro plana geçilince Auth ayarından açılır
- 2FA: HQ'da zorunlu, firma yöneticilerinde önerilen, firma isterse tüm kullanıcılarda zorunlu

**Uygulama**
- Tüm kural ve yetki kontrolleri sunucuda
- Dosya yüklemede tür ve boyut kontrolü (ve zararlı dosya taraması, bkz. 22)
- Kullanıcı başı istek limitleri
- HTTP güvenlik başlıkları (CSP, HSTS, X-Frame-Options) Hostinger üzerinde tanımlanır
- Gizli anahtarlar yalnızca sunucu ortam değişkenlerinde

**HQ izleme**
- Güvenlik olayları ekranı
- IP, telefon ve firma engelleme
- Olağandışı artışlarda e-posta uyarısı

---

## 17. KVKK ve Yasal

- Bu ilişkide Motivera **veri işleyen**, firmalar **veri sorumlusu**dur. Her firmayla **veri işleme sözleşmesi** yapılır.
- Sunucuların yurt dışında olması **yurt dışına veri aktarımı** kapsamındadır. 2024 değişikliğine göre standart sözleşme ve Kurul'a bildirim yükümlülüğü değerlendirilmelidir. **Bir KVKK avukatıyla erken görüşülmesi önerilir.** Supabase bölgesi ve Hostinger sunucu konumu bu değerlendirmeye girdi olarak verilir.
- **Kayıt verisi (`tenant_signups`):** Firma Sahibi'nin telefonu, e-posta alan adı, form cevapları, kullanım koşulları/KVKK onayının versiyonu ve zamanı, ticari ileti izni ve zamanı. Yalnızca HQ (2FA ile) okur; deneme kötüye kullanımı kontrolü (14.4) için tutulur. Firma anonimleştirilince silinir. Log'a telefon yazılmaz.
- **Firma profili (`tenant_profiles`, `tenant_old_slugs`, `logos` dosyaları):** Firmanın ticari, vergi, iletişim ve işyeri bilgileri. Amaç firmanın tanınması ve hesabının yönetilmesi; firmanın panel yetkilileri ve yetkili HQ ekibi (2FA ile) okur, logoyu firmanın üyeleri görür. Şahıs firmasında vergi no TCKN olabildiği için alan yalnızca 10 haneli VKN kabul eder, TCKN saklanmaz. Değişiklikler denetim kaydına değer yazılmadan girer. Firma anonimleştirilince profil, eski adresler ve logo silinir.
- **Üçüncü taraflar (kayıt):** Cloudflare Turnstile kayıt formunda ziyaretçi IP'sini ve tarayıcı sinyallerini işler. Auth e-postaları (doğrulama, şifre sıfırlama, davet) Resend üzerinden gider; Resend'deki `motivera.app` alan adı **eu-west-1 (İrlanda)** bölgesine taşındı (2026-12-14; eski ap-northeast-1/Tokyo kaydı silindi). Konum avukat değerlendirmesine ve veri envanterine girdi olarak eklenir.
- **Yasal metinler:** Kullanım koşulları, KVKK aydınlatma metni ve çerez politikası `apps/site/content/legal/` altında Markdown olarak tutulur (`/kullanim-kosullari`, `/kvkk-aydinlatma`, `/cerez-politikasi`). Metinlerdeki `version` değeri `TERMS_VERSION` ile aynı olmalıdır (aksi halde site derlemesi durur); kabul edilen sürüm her kayıtla saklanır. Kayıt formu (`panel.motivera.app/kayit`) `SIGNUP_OPEN` depo değişkeni açılana kadar kapalıdır. Çerez politikasındaki anahtar tablosu, panel girişi (PR 1.3) ve her yeni istemci depolaması eklendiğinde yeniden kontrol edilir.
- **Giriş kilidi (`private.login_failures`):** Panel girişinde hatalı deneme sayısı, kilit kademesi ve kilit bitişi. E-posta adresi yerine SHA-256 özeti tutulur; amaç hesap güvenliği (meşru menfaat, m.5/2-f). Başarılı girişte satır silinir, 30 gün hareketsiz kalan satır silinir. İstemciden okunamaz, yalnızca BFF erişir. Kilit bildirimi Resend üzerinden gider.
- **Ödeme (Polar, PR 1.6b):** Ödeme oturumu açılırken Polar'a firma kimliği, firmanın fatura e-posta adresi (Firma Sahibi'nin girdiği) ve vergi ülkesinin belirlenmesi için istemci IP adresi gönderilir. Kart ve fatura bilgilerini Polar işler; Motivera kart verisi tutmaz. `tenant_subscriptions` tablosunda yalnızca abonelik kimliği, paket, dönem, çalışan sayısı ve durum bulunur. Bu tabloyu Firma Sahibi ve HQ okur. Polar, Motivera adına ödeme işleyen hizmet sağlayıcıdır (yurt dışına aktarım; aydınlatma metninde belirtilmeli). Fatura kayıtları Vergi Usul Kanunu gereği saklanır (bkz. 14.3).
- **Yaşam döngüsü hatırlatmaları (`private.tenant_notices`, PR 1.7):** Hangi firmaya hangi hatırlatmanın gittiği tutulur: firma kimliği, tür, gün ve gönderim zamanı. Kişisel veri içermez. E-posta adresi gönderim anında `auth.users` tablosundan okunur ve log'a yazılmaz. Firma silinince satırlar da silinir.
- **Kullanıcı profilleri (`public.user_profiles`, PR 1.3b):** Panelde gösterilen ad soyad ve e-posta, `auth.users`'tan tetikleyiciyle kopyalanır (istemci `auth.users`'ı okuyamaz). Amaç sözleşmenin ifası (m.5/2-c): firma, panelini kimin kullandığını görür. Yalnızca kişinin kendisi ve üyesi olduğu firmada `members.view` yetkisi olanlar okur. Hesap silinince satır silinir. HQ ekip daveti Supabase Auth (Resend SMTP) ile gider.
- **Bekleyen davetler (`public.member_invitations`, PR 2.5b):** PR 2.5d ile tablo ve verisi silindi (kaldırıldığında canlıda açık davet yoktu).
- **Geçici giriş kodları (`private.temp_codes`, PR 2.5c):** Şifresini henüz belirlememiş hesap için kodun anahtarlı özeti (HMAC-SHA256), geçerlilik sonu, hatalı deneme sayısı, bildirim zamanı ve bildirim hatası (`no_email`, `send_failed`), yeni şifre biletinin özeti. Düz kod hiçbir yerde saklanmaz. Amaç hesabın ilk girişi (sözleşmenin ifası, m.5/2-c). Şifremi unuttum kodu da aynı tabloda `kind = 'reset'` ile tutulur (30 dakika; ilk giriş satırları `first`). Kişi şifresini belirleyince satır silinir; hesap, kart veya firma silinince de silinir. Süresi dolan veya iptal edilen kod ve biletin özeti her gece silinir (`expired-temp-codes` cron işi); ilk giriş satırı İK yeni kod gönderebilsin diye kalır, süresi bir saatten fazla geçmiş şifre yenileme satırı silinir. İstemciden okunamaz; kart yalnızca durumu görür (`employee_account`). Kod e-postası Resend, SMS'i İleti Merkezi üzerinden gider. SMS'in sipariş numarası ve teslim durumu (`sms_order_id`, `sms_status`) da bu satırdadır; yeni kodla sıfırlanır.
- **Yedekler:** Manuel veritabanı yedekleri (bkz. 19, 22.2) kişisel veri işleme kapsamındadır; konumu ve saklama süresi veri envanterine yazılır.
- **Özel nitelikli veriler** (sağlık, kan grubu, engellilik) için açık rıza kaydı tutulur. Bu alanlar sadece yetkili rollere görünür.
- **Ücret ve banka bilgileri ile özel nitelikli veri ayrımı (karar 2026-12-15):** TCKN, IBAN ve maaş özel nitelikli veri değildir; işleme dayanağı iş sözleşmesinin ifası ve kanuni yükümlülüktür. Bu alanlar firma düzeyindeki "Ücret ve banka bilgileri" anahtarıyla açılır (varsayılan kapalı), çalışandan açık rıza alınmaz. Özel nitelikli veriler (sağlık, kan grubu, engellilik) için firma anahtarı ve çalışanın açık rızası birlikte gerekir. Bu ayrım KVKK avukatı görüşmesine (Açık Karar 4) girdi olarak götürülür.
- **Ücret ve banka verisi (`private.employee_secure`, `private.employee_salaries`, `private.tenant_keys`, PR 2.2a-1):** TCKN, IBAN ve maaş geçmişi firma başına ayrı veri anahtarıyla şifreli tutulur; anahtar Supabase Vault'tadır, Vault'un kök anahtarı Supabase projesinde kalır. Amaç iş sözleşmesinin ifası ve kanuni yükümlülük (m.5/2-c, ç). Açık değeri yalnızca `employees.payroll.reveal` yetkilisi görür ve her açma denetim kaydına değer olmadan yazılır. Değer log'a, hata mesajına ve sorgu istatistiğine yazılmaz (test: `supabase/tests/payroll_data.test.sql`). Kart silinince satırlar silinir. Firma anonimleştirilince veya silinince satırlar ve firmanın veri anahtarı silinir (kripto imha); o andan sonra eski yedeklerdeki şifreli değerler de çözülemez.
- **Acil durum kişisi (`employee_personal.emergency_*`, PR 2.2b-1):** Çalışanın yakınının adı, yakınlığı ve telefonu üçüncü kişi verisidir; yalnızca acil durumda iletişim amacıyla, kişisel bilgi yetkisi olanlarca görülür. Kartla birlikte saklanır ve silinir. Dil ve sertifika kayıtları kartla birlikte silinir.
- **Firma özel alanları (`custom_fields`, `employees.custom`, `employee_personal.custom`, PR 2.2b-2):** Firmanın tanımladığı alanların değerleri kartla birlikte saklanır ve silinir; alan silinince değerleri de bütün kartlardan silinir. Kişisel veri olarak işaretlenen alan yalnızca kişisel bilgi yetkisi olanlarca görülür. Değişiklikler denetim kaydına geçer.
- **Duyuru anketi (`announcement_polls`, `announcement_poll_votes`):** İsimli oylamada çalışanın seçimi, gizli oylamada yalnızca oy verdiği bilgisi saklanır. Amaç firmanın çalışanlarından görüş toplaması; oylar duyuruyla ya da personel kaydıyla birlikte silinir, firma anonimleştirilince tamamı silinir. Özel nitelikli veri (sağlık, inanç, sendika vb.) anketle sorulmamalıdır.
- **Analık izni talebi (`flow_runs`, akış şablonu `maternity_leave`):** Yalnızca tarih saklanır; sağlık bilgisi ve belge istenmez. İzin türü yine de gebelik ya da doğum hakkında bilgi verir; onaylayan yönetici ve talebi görme yetkisi olanlar görür. İzin takvimi tür adını göstermez.
- **Kayıtlı raporlar (`saved_reports`):** Rapor satırı saklanmaz; yalnızca raporun adı, seçilen bölüm, dönem ve kişi araması tutulur (ad ve arama metni kişi adı içerebilir). Kaydı yalnızca sahibi görür ve siler; hesabı silinince kayıtları da silinir. Hatırlatma e-postası raporun adını ve panel bağlantısını taşır, dosya ve kişi verisi taşımaz. Push'ta raporun adı yoktur.
- **Süreç görevi yorumları (`checklist_task_comments`):** Serbest metindir, kişi hakkında bilgi içerebilir. Amaç işe giriş ve çıkış işlerinin takibi; yalnızca görevin sorumlusu ve `checklists.manage` yetkilileri okur. Denetim kaydına metin yazılmaz. Yorum görevle, liste ve personel kaydıyla birlikte silinir; saklama süresi personel kartıyla aynıdır.
- **Ekip içi sohbet (`private.chat_*`, `chat-files` dosyaları):** Mesaj metni, dosyalar, konuşma üyeliği ve son okuma zamanı saklanır. Serbest metindir, kişi hakkında bilgi içerebilir. Amaç panel kullanıcılarının iş yazışması; yalnızca konuşmanın üyeleri okur, firma ve HQ için okuma ekranı yoktur. Metin ayrıca şifrelenmez; veritabanının ve depolamanın genel korumasındadır. Saklama süresini veri sorumlusu olarak firma seçer; seçmedikçe silinmez. Firma anonimleştirilince tamamı silinir. İçerik denetim kaydına, bildirimlere ve firma verisinin kopyasına yazılmaz. Sohbeti açan panel kullanıcısı, `employees.view` yetkisi olmasa da firmanın diğer panel kullanıcılarının adını, unvanını, bölümünü ve fotoğrafını görür. Veritabanı yedekleri mesajları da içerir.
- **Disiplin kayıtları (`employee_discipline`):** Açıklama firma anahtarıyla şifreli saklanır, firma anonimleştirilince kayıtlar silinir. Kayıt kartla birlikte silinir; saklama süresi personel kartıyla aynıdır.
- **Excel aktarım dosyası (PR 2.3):** Yüklenen dosya yalnızca kullanıcının tarayıcısında okunur; sunucuya ve depolamaya gitmez, saklanmaz. Sunucuya yalnızca doğrulanmış kart alanları gider ve tek tek kart açmayla aynı şekilde işlenir.
- **Özel nitelikli veri ve rıza (`private.employee_special`, `public.employee_consents`, PR 2.2a-2):** Engellilik ve oranı, kan grubu, sağlık muayenesi tarihi; dayanak çalışanın açık rızasıdır (m.6). Rıza kaydında kaynak (mobil veya imzalı kâğıt), metin sürümü, tarih ve geri alma zamanı tutulur; rıza kayıtları geçmiş olarak saklanır, kart silinince silinir. Rıza geri alınınca değerler hemen silinir. Firma anonimleştirilince değerler ve anahtar silinir. Değer log'a ve denetim kaydına yazılmaz (test: `supabase/tests/special_data.test.sql`).
- **Veri anahtarı yedeği:** Veritabanı yedeği (`pnpm db:backup`) anahtarları içermez; başka projeye geri yüklenen yedek, anahtar yedeği olmadan çözülemez. Anahtarlar `pnpm db:keys-export` ile parola korumalı (AES-256, PBKDF2) bir dosyaya alınır; varsayılan konum `~/motivera-key-backups`, veritabanı yedeklerinden ayrı tutulur. Parola parola yöneticisinde saklanır, dosyanın yanına konmaz. Her veritabanı yedeğiyle birlikte alınır (yeni firma ilk değeri girdiğinde yeni anahtar oluşur). Geri yükleme `pnpm db:keys-import <dosya>` ile yapılır. Anahtar yedeği, onu gerektiren en eski veritabanı yedeği kadar saklanır; firma kripto imha edildiyse o firmanın eski anahtarı yedekten de çıkar (sonraki dışa aktarmada yer almaz, eski dosyalar saklama süresi dolunca silinir).
- **SMS (İleti Merkezi, karar 2026-12-16):** Doğrulama kodu ve hesap bildirimi için İleti Merkezi'ne alıcının cep telefonu ve ileti metni (geçici kod veya doğrulama kodu, firma adı) gönderilir. İleti Merkezi, Motivera adına SMS ileten hizmet sağlayıcıdır (alt veri işleyen); veri konumu ve veri işleme sözleşmesi KVKK değerlendirmesine girdi olarak verilir (Açık Karar 4). Motivera gönderilen metni saklamaz; log'a numara ve metin yazılmaz.
- **Personel verisi (`employees`, `employee_personal`, PR 2.1a):** Kimlik, organizasyon, istihdam, iletişim ve kişisel bilgiler. Firma veri sorumlusu, Motivera veri işleyendir. Yalnızca ilgili yetkisi olan firma yetkilileri okur; kilitli firmada kimse okuyamaz. Denetim kaydına değer yazılmaz, yalnızca değişen sütun adı yazılır. Log'a kişisel veri yazılmaz. Firma silinince satırlar silinir.
- **Çalışma takvimleri (`work_calendars`, `calendar_exceptions`, `holidays`, PR F2.3):** Firmanın çalışma düzeni; kişisel veri içermez. Personel kartındaki takvim seçimi personel kartıyla birlikte saklanır.
- **Yönetmelikler (`policies`, `policy_versions`, `policy_parameters`, PR F2.2a):** Firmanın kuralları ve değerleri; kişisel veri içermez. Akışlar maaşı okuyabilir ama saklamaz (bkz. §2.4).
- **İstisna talepleri (`flow_exceptions`):** Çalışanın talebi, bozulan kurallar ve varsa gerekçesi. Yalnızca çalışanın kendisi okur. Talep sonuçlanınca firmayla birlikte silinir; ayrıca bildirimler gibi akış çalışma geçmişinin parçasıdır.
- **Bildirimler (`notifications`):** Kişiye giden olay özeti (akış adı, talep edenin adı, karar); alıcı o kişidir ve yalnızca kendisi okur. Amaç talebin zamanında yürütülmesidir. 90 gün sonra (okunduysa 30 gün sonra) silinir; firmayla birlikte silinir.
- **Akış çalışmaları (`flow_runs.context`, `flow_run_steps`, `private.outbox`, PR F2.1):** Akışın girdisi (form verisi), başlangıçta kopyalanan parametreler, hesaplanan değerler ve adım adım geçmiş saklanır; bildirim bekleyen mesajların alıcısı ve verisi outbox'ta durur. Amaç talebin yürütülmesi ve denetlenebilirliğidir (sözleşmenin ifası, m.5/2-c). Kayıtlar firmayla birlikte silinir; çalışma geçmişinin ayrı saklama süresi talep modülüyle (F2.5) belirlenir. Hata kayıtlarına form değeri yazılmaz.
- **Avatar (`avatars` Storage alanı, PR 2.1a):** Çalışan fotoğrafı, isteğe bağlı. Özel alan, süreli imzalı bağlantıyla gösterilir.
- **Ayrılan personelin saklama süresi:** Firma ayarıdır (`tenants.employee_retention_years`), varsayılan 10 yıl. Süre dolunca personel kaydı anonimleştirilir (kişisel alanlar boşaltılır, avatar ve şifreli alanlar silinir). Alt sınır KVKK avukatına sorulacak (Açık Karar 4'e girdi); şimdilik en az 1, en çok 50 yıl girilebilir.
- Çalışanın KVKK aydınlatma ve rıza onayı ilk mobil girişte alınır, tarih ve versiyonla saklanır.
- **Personel metinleri firmanındır (karar 2026-12-16, PR 2.4e):** Çalışan verisinin sorumlusu firma olduğundan aydınlatma metni ve özel nitelikli veri açık rıza metni firma adına gösterilir. Motivera şablon verir; `settings.edit` yetkisi olan yetkili panelde "Yasal metinler" sayfasında metni düzenleyip sürüm olarak yayınlar (`tenant_legal_texts`). Yayınlanan sürüm değiştirilemez; değişiklik yeni sürümdür. Çalışan aydınlatma metninin son sürümünü mobilde onaylar (`employee_consents`, `kind = 'privacy_notice'`); yeni sürüm yayınlanınca bir sonraki girişte yeniden onaylar, eski onay tarihçe olarak kalır. Firma metin yayınlamadıysa mobil bu adımı atlar. Şablon hukuki görüş yerine geçmez; firma kendi danışmanına kontrol ettirir.
- Veri dışa aktarma, anonimleştirme ve silme talepleri desteklenir.
- **Yasal metinler, güncel taslak (2026-12-22, sürüm 1.1):** Site metinleri `apps/site/content/legal/` altında: kullanım koşulları, KVKK aydınlatma metni, çerez politikası, gizlilik politikası ve veri işleme sözleşmesi (kullanım koşullarının ayrılmaz parçası; kayıtta kullanım koşullarıyla birlikte kabul edilir). Metinler 6698 sayılı Kanun'un 7499 sayılı Kanun'la değişik 6. ve 9. maddeleri, Aydınlatma Tebliği (aydınlatma ve açık rıza ayrı yürütülür, aydınlatma bir onaya bağlanmaz), Kişisel Verileri Koruma Kurumu'nun çerez rehberi ve Yurt Dışına Aktarım Yönetmeliği (standart sözleşmenin beş iş günü içinde bildirimi) esas alınarak hazırlandı. Firma metinleri (çalışan aydınlatma ve özel nitelikli veri açık rıza metni) `packages/shared/src/legal-templates.ts` içinde şablondur; firma panelde "Yasal metinler" sayfasında alanları doldurur, önizler ve sürüm olarak yayınlar. Özel nitelikli veri için hukuki sebep olarak açık rıza korunur; m.6/3'teki istihdam ve iş sağlığı güvenliği sebebi aydınlatma metninde anılır, arka uçtaki rıza davranışı KVKK avukatının cevabına kadar değişmez. **Bu metinler avukat onayı olmadan nihai sayılmaz.** Hizmet seviyesi taahhüdü (SLA) ayrı metin olarak hazırlanmadı: kullanım koşulları 7. madde belirli bir erişilebilirlik oranı taahhüt etmez; oran verilecekse ticari karardır.
- **Tam yasal set (2026-12-22, sürüm 1.2):** Avukatın ön bilgisiyle set tamamlandı. Yeni sayfalar: mesafeli satış sözleşmesi ve ön bilgilendirme, teslimat ve iade, işlem rehberi, iletişim, güvenlik açığı bildirimi (`/guvenlik` ve `/.well-known/security.txt`), güven merkezi. Dayanak: Mesafeli Sözleşmeler Yönetmeliği, 6563 sayılı Kanun ve 29.12.2022 tarihli e-ticaret yönetmeliği (m.5 "iletişim", m.7 "işlem rehberi" ana sayfadan doğrudan ulaşılabilir olmalı; bu yüzden alt bilgide bu adlarla durur). Abonelikte satıcı Polar (merchant of record), hizmet sağlayıcı Motivera'dır; metinler buna göre yazıldı. Alt işleyenlerin **tek listesi** Kullanım Koşulları 5.4'tür; diğer metinler oraya bağlantı verir. İleti Merkezi ve Expo listeye eklendi, kodda bağlantısı olmayan Sentry ve Spechy çıkarıldı; bağlanmadan önce listeye eklenir ve firmalara bildirilir (veri işleme sözleşmesi 7.2).
- **Yasal metinler, sürüm 1.3 (2026-12-22):** Kullanım Koşulları 5.5, Veri İşleme Sözleşmesi 8.1, Teslimat ve İade 3.5 ve Güven Merkezi, verinin kopyasının panelden indirildiğini anlatır; e-posta yolu yedek olarak kalır.
- **Satın alma onayı:** Panelde ödeme formu, Mesafeli Satış Sözleşmesi ile Teslimat ve İade Koşulları onaylanmadan açılmaz (`checkoutSchema.acceptTerms`). Onaylanan sürüm (`TERMS_VERSION`) Polar ödeme oturumunun `terms_version` üst verisine yazılır; Polar bunu sipariş ve aboneliğe kopyalar. Migration gerekmez.

---

## 18. HQ Paneli Kapsamı

- **Firmalar:** Liste, detay, durum (deneme/aktif/kilitli/anonimleştirme), kurulum ilerlemesi, kullanım istatistikleri
- **Yaşam döngüsü işlemleri:** Deneme uzatma, manuel aktifleştirme, kilitleme/açma, anonimleştirme kuyruğu **Uygulama (PR 1.5):** HQ "Firmalar" ekranı liste, detay ve durum değiştirmeyi içerir (`hq.tenants.view`, `hq.tenants.manage`). Kilidi açmak, denemeyi uzatmak veya aktifleştirmek demektir. Her değişiklik gerekçe ister ve `tenant_lifecycle_events` tablosuna yazılır. Durum değişikliği firmanın açık panellerine gerçek zamanlı ulaşır. Deneme süresinin kendiliğinden bitmesi ve hatırlatma e-postaları PR 1.7'dedir (bkz. 14.3); anonimleştirme 14.3'te anlatılır.
- **Paketler:** Paket ve fiyat tanımı, modül/özellik/kota eşleştirmesi
- **Ödemeler ve faturalar**
- **Destek:** Destek talepleri, kayıt altında "firma olarak görüntüle"
- **Ürün analitiği:** Aktif kullanıcı, modül kullanımı, kaybedilme riski olan firmalar
- **Sistem duyuruları:** Firmalara duyuru, değişiklik günlüğü
- **Güvenlik:** Güvenlik olayları, engelleme listeleri, denetim kaydı
- **Şablonlar:** Global akış, form, yönetmelik ve departman şablonları (sektör bazlı)
- **E-posta şablonları:** Sistemin gönderdiği tüm e-postalar; HQ yetkisine bağlı görüntüleme ve düzenleme, canlı önizleme, test gönderimi (bkz. 12)
- **Mobil:** Desteklenen minimum uygulama sürümü
- **HQ ekibi:** HQ kullanıcıları, rolleri ve zorunlu 2FA. **Uygulama (PR 1.4):** HQ yetkileri dinamik rollerle verilir (`hq_roles`, yetki anahtarları `packages/shared` `HQ_PERMISSIONS`); her HQ yetkisi ayrıca 2FA (aal2) oturumu ister. Kimse kendi yetkisinden geniş bir rol veremez; `hq.staff.manage` ve `hq.roles.manage` yetkisine sahip en az bir kişi her zaman kalır. Giriş BFF üzerinden panelle aynı kilitle yapılır; HQ ekibinde olmayan hesap "hatalı şifre" ile aynı yanıtı alır. 2FA uygulaması (TOTP) ilk girişte kurulur; kaybedilen cihazın sıfırlanması şimdilik sunucudan yapılır.

---

## 19. Operasyon

- **Yedekleme ve kurtarma:** Ücretsiz planda otomatik yedek ve PITR olmadığı için yedek elle alınır: `scripts/db-backup.sh` (`pg_dump`, `public`, `private`, `auth` ve migration geçmişi; Storage dosyaları dahil değildir). Her migration uygulamasından önce ve ilk müşteri verisinden sonra düzenli olarak çalıştırılır; geri yükleme ilk müşteri verisinden önce yerel Docker ortamında denenir. Pro plana geçilince Supabase otomatik yedekleri ve PITR devreye alınır. Felaket kurtarma planı ve firma bazlı geri yükleme ihtiyacı değerlendirilir. Hostinger'daki web dosyaları depodan yeniden derlenerek geri getirilebildiği için ayrıca yedeklenmesi gerekmez, ancak ortam değişkenleri güvenli bir yerde yedeklenir.
- **Demo firma:** Geliştirme, test, satış demoları ve mağaza incelemesi için
- **İzleme:** Hata takibi (Sentry; organizasyon AB veri bölgesinde (Frankfurt) açılır, session replay açılmaz, olaylara kişisel veri yazılmaz), akış hataları, performans, çalışma süresi izleme (uptime) ve flow kuyruğu gecikme uyarısı
- **Destek hattı:** Spechy 0850 ve IVR kuyrukları
- **Yayın disiplini:** Üretime çıkışta bakım penceresi duyurusu ve geri dönüş planı (bkz. 2.3).

---

## 20. Yol Haritası

| Adım | Kapsam | Sonuç |
| --- | --- | --- |
| **0. Kurulum (yeni)** | Monorepo, `CLAUDE.md`, Supabase projesi (Motivera SaaS APP), Hostinger alt alan adları, CI/CD, ilk migration ve RLS test iskeleti (Sentry ilk müşteriden önce eklenir) | Claude Code ile güvenle geliştirme ve yayın yapılabilir |
| **1. Temel** | Çok kiracılı yapı; HQ paneli (firma, yaşam döngüsü temeli); kayıt formu ve bot koruması; organizasyon → departman → pozisyon; dinamik RBAC; personel kartı (özel alanlar, avatar, maaş geçmişi); Excel aktarım; org şeması; gerçek zamanlı altyapı; mobil dokümanının ilk sürümü | Bir firma kayıt olup kendi yapısını, rollerini ve personelini kurabilir |
| **2. Motor ve editör** | Flow motoru (kuyruk ve çalıştırıcı dahil, bkz. 2.4); görsel akış editörü; form oluşturucu; yönetmelik ve parametre ekranı; istisna; test modu | Avans akışı panelden kodsuz kurulur |
| **3. Talep deneyimi** | Talep API'si (Expo için); web onay kutusu; bildirimler (Resend, Expo Push); talep zaman çizelgesi; e-postadan onay | Avans uçtan uca çalışır, Expo uygulaması bağlanabilir |
| **4. Genelleme** | İzin modülü; şablon kütüphanesi; duyuru | Motorun genel olduğu kanıtlanır |
| **5. Ticarileşme** | Paketler, ödeme, e-fatura, kurulum sihirbazı, tanıtım sitesi, SMS sağlayıcısı ve Spechy (sesli) entegrasyonu, yasal metinler | Satışa hazır ürün, pilot firmalar |
| **6. Genişleme** | Disiplin, evrak, zimmet, masraf, işe giriş/çıkış, raporlar, bordro dışa aktarma | Tam idari paket |
| **7. Büyüme** | Logo/Mikro API, PDKS/vardiya, motivasyon modülü, AI destekli akış kurma, white-label | Rekabet avantajı |

---

## 21. Açık Kararlar

1. ~~Ödeme sağlayıcı~~ Karar verildi: Polar (bkz. 15)
2. Polar faturası ve Türkiye fatura/e-fatura yükümlülüğü (muhasebeci ile), gerekirse e-fatura entegratörü
3. Paket isimleri, fiyatlar ve kotalar
4. KVKK avukatı görüşmesi ve veri konumu değerlendirmesi
5. ~~Marka kimliği: logo ve renkler~~ Karar verildi: `brand/` içindeki logo, amblem ve renkler; renklerde logo SVG değerleri esastır (bkz. 2.6)
6. **Hostinger planının Node.js sınırları** (işlem sayısı, bellek, arka plan süreçleri, SSH/Git dağıtımı) doğrulanacak; yetersizse BFF ve worker için VPS
7. **Supabase planı** (PITR, kota). Bölge Frankfurt, proje açıldı.
8. ~~Flow çalıştırıcısı~~ Karar verildi (2026-12-16): motor Postgres içinde, adım geçişi tek işlem, vadesi gelen işler `pg_cron`, dış işler outbox üzerinden BFF (bkz. 2.4)
9. ~~SMS/OTP sağlayıcısı seçimi~~ Karar verildi (2026-12-16): İleti Merkezi, BFF'teki `sendSms()` arkasında; Supabase Auth Send SMS Hook aynı arayüze bağlıdır (bkz. 2.5). Açık kalan: yedek sağlayıcı (failover)
10. **Dosya zararlı yazılım taraması** yaklaşımı
11. **Geçici e-posta engeli listesi:** BFF'teki kısa, elle seçilmiş liste (`apps/bff/src/email-domains.ts`) kayıt formu herkese açılmadan önce bakımı yapılan bir listeyle değiştirilecek. Seçenekler: düzenli güncellenen açık kaynak liste (npm paketi veya depoya periyodik kopya) ya da doğrulama servisi (ücret ve KVKK etkisiyle). Karar: kaynak, güncelleme sıklığı ve yanlış pozitifte itiraz yolu

---

## 22. Operasyonel ve Teknik Ek Kararlar (yeni)

Aşağıdakiler 1.0 dokümanında bulunmayan, geliştirme başlamadan netleşmesi gereken konulardır.

### 22.1 Mobil yayın
- Apple Developer ve Google Play Console hesapları, uygulama mağaza bilgileri, gizlilik beyanları (Apple Privacy Labels, Google Data Safety) ve KVKK metinleriyle tutarlılık.
- EAS Build ile derleme, EAS Update ile anlık düzeltme (OTA). Zorunlu güncelleme yalnızca mağaza sürümü gerektiren değişikliklerde kullanılır.
- Çevrimdışı davranış: uygulama bağlantı yokken ne yapar (salt okunur önbellek, talep taslağı kuyruğu) belirlenir.

### 22.2 Veri yönetimi
- **Saklama süreleri:** Her veri türü için (talep, denetim kaydı, bildirim, dosya) saklama ve silme süresi tanımlanır.
- **Manuel veritabanı yedekleri:** Kişisel veri içerir (personel, kullanıcı hesapları). Depoya girmez; yalnızca şifreli diskte (FileVault vb.), erişimi kısıtlı klasörde tutulur. Saklama süresi tanımlanana kadar en fazla son 14 gün tutulur, eskiler silinir.
- **Veri ihlali prosedürü:** KVKK gereği ihlal bildirim süresi ve sorumlu kişi belirlenir, firmalara bildirim şablonu hazırlanır.
- **Firma veri dışa aktarma biçimi:** Karara bağlandı (2026-12-22), bkz. §14.3 "Firma verisinin kopyası".
- **Dosya depolama:** Kiracı başı kota, dosya türü beyaz listesi, zararlı yazılım taraması, imzalı ve süreli indirme linkleri.
- **Arama:** Personel, talep ve evrak için arama ihtiyacı (Postgres tam metin arama ile başlanır).

### 22.3 Güvenlik ve erişim
- **HQ "firma olarak görüntüle" (impersonation):** Gerekçe zorunlu, süre sınırlı, tüm eylemler ayrı denetim kaydına yazılır, firma yöneticisi isterse bu kayıtları görür.
- **Oturum yönetimi:** Oturum süresi, cihaz listesi, uzaktan çıkış, şifre politikası.
- **Sızma/yetki testi:** Pilot öncesi kiracı izolasyonu için ayrı güvenlik gözden geçirmesi.

### 22.4 Kalite
- **Test stratejisi:** RLS ve yetki testleri (zorunlu), flow motoru senaryo testleri (avans ve izin yönetmelikleriyle uçtan uca), arayüz için kritik akış testleri (kayıt, giriş, onay).
- **Erişilebilirlik ve tarayıcı desteği:** Desteklenen tarayıcılar ve temel erişilebilirlik düzeyi (klavye kullanımı, kontrast) belirlenir.
- **Performans hedefleri:** Örn. sayfa yüklenme süresi, bir flow adımının gecikme sınırı, kiracı başına çalışan sayısı üst sınırı.

### 22.5 İş ve destek
- **Genel API / entegrasyon (ileride):** Müşterilere açık API anahtarları, webhook'lar, hız limitleri.
- **Özellik bayrakları:** Pakete ve kiracıya göre özellik açma/kapama (HQ'dan).
- **Destek süreci:** Destek talebi önceliği, yanıt süreleri, bilgi tabanı, uygulama içi yardım.
- **Müşteri başarısı:** Pilot firmalar için kurulum desteği ve geri bildirim döngüsü.

---

## Ekler
- *Örnek Avans Yönetmeliği (Motivera)*: 26 parametre ve flow karşılığı
- *Personel Kartı Alan Listesi (Motivera)*: 77 alan, tip, yetki ve KVKK notları
