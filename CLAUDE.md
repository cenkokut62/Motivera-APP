# CLAUDE.md — Motivera APP

Bu dosya her oturumda okunur. Kısa tutulur; ayrıntı `docs/karar-dokumani.md` içindedir (tek gerçek kaynak, v1.7). Çelişki olursa doküman geçerlidir. Şüphede kal ve sor, varsayım yapma.

## Ürün
Motivera: çok kiracılı (multi-tenant) İK ve süreç SaaS'ı (izin, avans, talep, duyuru, belge, zimmet, org şeması, flow motoru). Motivera veri işleyen, firmalar veri sorumlusudur (KVKK). Dil: kaynak dil Türkçe; panel ve mobil beş dillidir (çevrilen dosyalarda yeni metin `t()` ile yazılır ve dört kataloga eklenir). Kod, değişken ve commit mesajları İngilizce.

**Adlandırma:** Kiracı kodda ve veritabanında `tenants` / `tenant_id`; arayüzde ve dokümanda "Firma". Tablo, sütun, tip ve fonksiyon adları İngilizce. Dokümandaki `firma_id` kodda `tenant_id` demektir.

## Depo yapısı (monorepo)
- `apps/site` → motivera.app (tanıtım sitesi)
- `apps/hq` → hq.motivera.app (Motivera ekibi paneli)
- `apps/panel` → panel.motivera.app/{firma-slug} (firma yetkilileri paneli)
- `apps/bff` → api.motivera.app (Node.js: webhook, Resend, SMS, Spechy, Polar, mobil API ince katmanı)
- `packages/shared` → tipler, doğrulama şemaları, yetki anahtarları
- `packages/ui` → ortak tasarım sistemi (token'lar, bileşenler)
- `supabase/` → migration'lar, RLS, seed · `docs/` → karar dokümanı, `docs/mobile/` · `brand/` → logo ve renk dosyaları
- Expo mobil uygulama AYRI depodadır (`motivera-mobile`).

## Teknoloji
Supabase (Postgres + RLS, Auth, Realtime, Storage) · React + TypeScript + Vite + Tailwind + shadcn/ui (hq, panel) · tanıtım sitesi için Next.js önerilir (SEO), Adım 0'da onaylanır · Node.js BFF (Hostinger) · Resend (e-posta) · Polar (ödeme/abonelik) · Spechy Voice (yalnızca HQ sesli arama: destek hattı, IVR; firmalara ve personel girişine sunulmaz) · Cloudflare Turnstile · Sentry. SMS/OTP sağlayıcısı henüz seçilmedi: `sendSms()` arayüzünün arkasında yaz, sağlayıcıya bağımlı kod yazma.

## Değişmez kurallar
1. **Şema değişikliği yalnızca migration ile.** Panelden elle değişiklik yok. Her migration kendi RLS politikasını ve testini içerir.
2. **Her tablo için RLS testi:** başka kiracının verisi okunamaz ve yazılamaz. Yetki kontrol testleri ve flow motoru birim testleri zorunlu.
3. **Gizli anahtarlar:** `.env` depoya girmez. Supabase `service_role` anahtarı yalnızca BFF ve worker'da durur, asla web paketine girmez. Webhook'larda imza doğrulaması zorunlu (Polar, vb.).
4. **Firmaya özel kural koda yazılmaz.** Davranış parametre ve flow ile yapılandırılır.
5. **Giriş kuralı:** Kişi başına tek kimlik ve tek hesap vardır: personel kartı (`employees.user_id`). Giriş yüzeyi iki tanedir. Firma web paneline yalnızca rolünde `panel.access` yetkisi olan kişi girer (e-posta + şifre). Mobil, personel kartı olan herkes içindir, yetkililer dahil (telefon + şifre, SMS yalnızca ilk girişte). Çalışan olmayan yetkili desteklenmez. `panel.access` yetkisi olmayan kişi web paneline giremez ve HQ adresini görmez. HQ paneli yalnızca Motivera ekibi içindir.
6. **Backend'de her değişiklikte `docs/mobile/` aynı anda güncellenir.** Mobil API versiyonlu ve geriye uyumludur.
7. **Git:** `main` korumalı. Özellik dalı → PR → birleştirme. Doğrudan `main`'e push yok. Küçük, odaklı PR'lar.
8. **İş akışı:** Her görev sırasıyla: migration → sunucu mantığı → arayüz → test → mobil doküman. Test geçmeden görev bitmiş sayılmaz.
9. **Gerçek zamanlı kanallar** tarayıcıdan doğrudan Supabase Realtime'a bağlanır, Hostinger paylaşımlı Node.js üzerinden geçmez. Flow motoru Postgres durum + kuyruk üzerinde çalışır (bkz. doküman 2.4).
10. **Kişisel veri:** Log'lara kişisel veri yazma. Yeni bir veri işleme eklenirse dokümandaki KVKK ve saklama bölümüne işle.

## Tasarım ilkesi: "yapay zeka tasarımı" hissi vermeyecek
Hedef: markaya özgü, ince işlenmiş, premium bir arayüz. Sıradan şablon görünümü kabul edilmez.

**Başlamadan önce:** `ui-ux-pro-max` skill'ini kullan. Önce Motivera için tasarım sistemini üret ve `design-system/motivera/MASTER.md` olarak kalıcı kaydet (`--persist`). Sonraki tüm ekranlar buna uyar. Yeni sayfa için önce sayfa yapısını ve hiyerarşisini kısaca yaz, sonra kodla.

**Marka (kaynak: `brand/`, renklerde logo SVG değerleri esastır):** Lacivert `#06123C` (metin/zemin), ana mor `#6956E5`, mor gradyan aralığı `#5846C0 → #8A68E8 → #A474E8 → #CA85EA → #DFB0F2`, koyu mor `#3C2B87`, açık lavanta `#E6C5F6`. Logo ve amblem SVG'leri `brand/` içindedir; yeniden çizme, olduğu gibi kullan. Renkleri design token olarak tanımla (CSS değişkenleri), koda sabit renk yazma. Açık ve koyu tema desteklenir.

**Yasak (tipik yapay zeka kalıpları):**
- Ortalanmış hero + 3 eş kart + gradyan blob'lu şablon sayfa düzeni
- Emoji ikonlar, anlam taşımayan rastgele lucide ikonlarıyla dolu kartlar, "Sparkles" ikonu ve genel "AI" estetiği
- Her yerde aynı yuvarlak köşe, aynı gölge, aynı mor gradyan
- Varsayılan Inter/Roboto tek başına. Yazı tipi çifti bilinçli seçilir (başlık + metin), ölçek tutarlıdır
- Lorem ipsum, sahte "John Doe" verisi. Gerçekçi Türkçe örnek içerik kullan
- Anlamsız animasyon. Hareket yalnızca yön, hiyerarşi veya geri bildirim içindir; `prefers-reduced-motion` desteklenir

**Panel renkleri (karar 2026-12-23, seçili satır 2026-12-25):** Zemin nötr gri ve beyaz; mor yalnızca birincil düğme, seçili menü satırı, adım ve ilerleme, bağlantı ve odakta; pembe ve leylak yok. Değerler: `design-system/motivera/MASTER.md` §2.

**İkon ve illüstrasyon (karar 2026-12-23):** Paneller canlı ve premium görünür. Her modülün, göstergenin ve durumun tek ve sabit bir ikonu vardır (menüdekiyle aynı), metnin yanında kullanılır. Boş ya da "her şey yolunda" durumlarında marka illüstrasyonu bulunur (özet ekranlarında karşılama kartı yoktur, yalnızca sade başlık; karar 2026-12-26), blok başına en fazla bir tane. Ayrıntı: `design-system/motivera/MASTER.md` §7.

**İstenen:** Güçlü tipografi ve boşluk ritmi, sınırlı ve disiplinli renk kullanımı (mor vurgudur, zemin değil), gerçek ürün ekranları ve veri, ince mikro etkileşimler, erişilebilirlik (kontrast, klavye, odak halkası), mobilde kusursuz görünüm. shadcn/ui bileşenleri olduğu gibi bırakılmaz, tasarım sistemine göre özelleştirilir. `animate-ui` ve benzeri bileşen kütüphaneleri kullanılabilir, lisansı uyumluysa ve markaya uyarlanarak.

**İlham kaynakları (yalnızca ilham, kopya değil):**
- footer.design (footer örnekleri), navbar.gallery (özellikle Mega Menu, zorunlu değil), scrolltide.co (scroll animasyonları). Bu siteler görsel galeridir veya ücretli şablon satar. Başka bir sitenin tasarımını, kodunu veya ekran görüntüsünü birebir kopyalama. Bir örneğin fikrini al, Motivera'nın tasarım sistemiyle yeniden çiz.
- scrolltide.co şablonları ücretlidir ve lisansı satın alınmadan kullanılamaz. Kullanıcı açıkça satın alıp koda eklemediği sürece o şablonları kullanma.
- Mega Menu: `apps/site` için uygun. Panellerde (hq, panel) sade ve hızlı kenar menü öncelikli.

## Yayın
Üç web sitesi ve BFF ayrı Hostinger sitesi/uygulaması olarak GitHub Actions ile yayınlanır; yalnızca değişen uygulama dağıtılır. **Tek ortam** vardır: geliştirme doğrudan Supabase projesi **Motivera SaaS APP** ve canlı alt alan adları üzerinde yapılır. Staging yoktur. Şema değişikliği yine yalnızca migration dosyalarıyla yapılır.

**Geçici: elle kontrol ve yayın (2026-12-24'ten GitHub Actions yeniden açılana kadar).** Actions hakkı dolduğu için CI ve Deploy işleri başlamadan düşer; kırmızı işaret kod hatası sayılmaz, önce hata mesajının ödeme/limit olduğu doğrulanır.
- **PR'dan önce:** `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm turbo run lint typecheck test build`; `supabase/` değiştiyse veritabanı testleri. Sonuç PR açıklamasına yazılır, hata varken birleştirmeye sunulmaz. PR'ı kullanıcı birleştirir.
- **Birleştikten sonra:** `origin/main` ayrı ve temiz bir klasöre klonlanır; çalışma klasöründen yayın yapılmaz. Önce migration uygulanır (aşağıdaki kurallar); başarısızsa uygulama yayınlanmaz. Uygulamalar `deploy.yml`'deki `paths-filter` listesinden, derleme değişkenleri aynı dosyadaki `env` bloğundan alınır (`gh variable list --json name,value`; `VITE_RELEASE` main'in SHA'sı, `VITE_SENTRY_DSN` uygulamaya göre). Her uygulama ayrı ve sırayla: `pnpm turbo run lint typecheck test build --filter=@motivera/<app>...`, sonra `GITHUB_SHA=$(git rev-parse HEAD) scripts/deploy.sh <app>`.
- **Yayından önce ve sonra:** `deploy/<app>` dalının eski SHA'sı not edilip kullanıcıya yazılır (geri dönüş noktası). Sitelerin yeni sürümü sunduğu ve `https://api.motivera.app/health` adresinin 200 döndüğü kontrol edilir. Kullanıcıya açıkça "canlıda" ya da "yalnızca birleşti, canlıda değil" yazılır.

## Referans dosyalar (`docs/referans/`)
- `avans-yonetmeligi-ornek.md`: Örnek yönetmelik ve flow motorunun hedef davranışı. 26 parametre (`P-01`…`P-26`), onay matrisi ve EK-2'deki akış karşılığı. Flow motoru ve parametre sistemi bu dosyayı karşılayacak şekilde tasarlanır; avans akışı **ilk uçtan uca test senaryosu** ve seed verisi olarak kullanılır. Yönetmelik değerleri koda gömülmez, parametre olarak tutulur.
- `personel-karti-alanlari.csv`: Personel kartı alanlarının tam listesi (alan kodu, tip, zorunluluk, kim görür/düzenler, akışta kullanılabilirlik, KVKK notu). Personel kartı şeması, alan bazlı yetki ve "özel alan" altyapısı bu tablodan çıkarılır. `Akışta Kullanılabilir = Evet` olan alanlar flow motorunda seçilebilir değişken olur.
- Bu dosyalar **örnektir ve başlangıç noktasıdır**, nihai şema değildir. Karar dokümanı ile çelişirse doküman geçerlidir ve çelişkiyi kullanıcıya bildir. CSV'de bu çelişki giderildi. Güncel kural: personel mobilde telefon + şifre ile girer, SMS yalnızca ilk girişte. `P-26` (seyahat avansı dönüşümü) karara bağlandı (2026-12-15): şart/limit aranmaz, limit aşımı işaretlenir ve bildirilir.
- TCKN, IBAN ve maaş şifreli/maskeli tutulur, alan bazlı yetkiye bağlıdır ve firma düzeyindeki "Ücret ve banka bilgileri" anahtarıyla açılır (varsayılan kapalı, çalışandan rıza istenmez). Özel nitelikli veriler (engellilik, kan grubu, sağlık muayenesi) de şifreli ve alan yetkisine bağlıdır; firma anahtarı ve çalışanın açık rızası birlikte gerekir (karar 2026-12-15, doküman §6 ve §17).

## Hostinger aracı kullanım kuralları
Hostinger bağlantısı site oluşturma, alt alan adı, DNS, Node.js derleme/ortam değişkenleri/yeniden başlatma, cron, posta kutusu ve alan adı işlemlerini yapabilir. Bu yetki geniştir, şu kurallara uy:
- **Onaysız yapma:** site silme, alt alan adı silme, DNS kaydı silme/sıfırlama/geri yükleme, alan adı satın alma/transfer/kilit değişikliği, fatura ve abonelik işlemleri, posta kutusu silme.
- **Ortam değişkenleri:** `replaceNode_jsEnvironmentVariables` mevcut değişkenlerin tamamını değiştirir. Önce mevcut listeyi al, sonra eksiksiz birleştirip yaz. Gizli anahtarları (service_role, Polar, Resend) sohbete yazdırma ve loglama; kullanıcı kendisi girer veya yerel `.env` üzerinden gider.
- **DNS:** Değişiklikten önce mevcut kayıtların anlık görüntüsünü (snapshot) al. Resend (SPF/DKIM/DMARC) ve posta kayıtlarını bozma.
- **Her işlemden önce** ne yapacağını bir cümleyle yaz, sonra yap.
- Dağıtım GitHub'dan `main` dalı birleşince çalışır. Elle arşiv yükleme yalnızca acil durumda.

## Supabase aracı kullanım kuralları
Supabase bağlantısı proje, migration, SQL, edge function ve tür üretimi yapabilir. Kurallar:
- Şema değişikliği önce `supabase/migrations/` altında dosya olarak yazılır, deponun parçası olur. Araçla uygulama yalnızca bu dosyalardan yapılır. Silme, sıfırlama ve tablo/şema silme onay ister.
- **Migration canlı veritabanına yalnızca kendi PR'ı `main`'e birleştikten sonra, `main`'deki dosyadan uygulanır.** Birleşmemiş veya başka dala birleşmiş PR'daki dosya uygulanmaz. Uygulamadan önce test, işlem içinde rollback ile denenebilir. Uygulama sonrası `list_migrations` sürümü dosya adındaki sürümle aynı olmalı; değilse dosya adı ayrı bir PR'la eşitlenir.
- `execute_sql` ile üretimde veri silme/güncelleme, tablo/şema silme, proje duraklatma/silme ve dal (branch) silme **onaysız yapılmaz**. Proje oluşturma ücretli olabilir, önce maliyeti ve bölgeyi söyle, onay al (bölge önerisi: Frankfurt, bkz. doküman açık karar).
- Her migration sonrası `get_advisors` (güvenlik/performans) çalıştır ve RLS uyarılarını düzelt. Tablo RLS'siz bırakılmaz.
- Anahtarlar: `service_role` yalnızca sunucuda. Sohbete yazdırma. Web uygulamalarına yalnızca yayınlanabilir (publishable/anon) anahtar girer.

## Komutlar
Node 22 (`.nvmrc`), pnpm 12 (`packageManager`). Yerel Supabase/Docker yok: tek ortam canlı projedir.
- Kurulum: `pnpm install`
- Geliştirme: `pnpm dev --filter @motivera/<site|hq|panel|bff>` (site :3000, hq :5174, panel :5175)
- Kontrol: `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm format:check`
- Uçtan uca (panel; sahte Supabase ve BFF, kurulu Chrome): `pnpm test:e2e`
- Derleme: `pnpm build` (tek uygulama: `pnpm turbo run build --filter=@motivera/<app>`)
- Yeni migration: `pnpm db:new <ad>` → `supabase/migrations/`
- RLS testleri (canlı DB, her test `begin … rollback`): `SUPABASE_DB_URL=… pnpm db:test`
- Manuel yedek (ücretsiz plan, otomatik yedek yok): `SUPABASE_DB_URL=… pnpm db:backup` → `~/motivera-backups` (pg_dump 17+ gerekir: `brew install libpq`)
- Migration uygulama: yalnızca onaylı PR birleştikten sonra, `pnpm db:push` veya Supabase aracıyla aynı dosyadan; ardından `get_advisors`.
- Dağıtım: `main`'e birleşince `.github/workflows/deploy.yml` değişen uygulamayı derleyip `deploy/<app>` dalına iter; Hostinger bu dalı dağıtır. Elle: `scripts/deploy.sh <app>` (derlemeden sonra).
