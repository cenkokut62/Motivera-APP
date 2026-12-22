# Yapılacaklar defteri

Bu dosya geliştirme sırasında bilerek ertelenen, denenmeden bırakılan ve karar bekleyen işlerin tek listesidir. Karar dokümanı (`karar-dokumani.md`) geçerli kaynaktır; burada karar yoktur, yalnızca iş listesi vardır. "Açık Kararlar" bölümüne dokunulmaz. Bir iş yapılınca satır silinir ya da "Yapıldı" bölümüne taşınır. Son güncelleme: 2026-12-22 (yol haritası eklendi).

## Yol haritası (2026-12-22)
Karar dokümanı §20 fazlarına göre durum. "Yapıldı" kodda ve canlıda olandır; tarayıcı ve cihaz doğrulaması aşağıdaki "Doğrulanmamış" bölümünde ayrı izlenir. Bordro (dışa aktarma, ücret kesintisi, bordro bildirimi) uzun vadeli beklemeye alındı; hiçbir sıraya girmez.

**Yapıldı**
- Faz 0 ve 1: monorepo, CI/CD, çok kiracılı yapı, HQ paneli, kayıt ve bot koruması, organizasyon, dinamik RBAC, personel kartı (özel alanlar, maaş geçmişi, özel nitelikli veri), Excel aktarımı, org şeması.
- Faz 2 ve 3: akış motoru, akış editörü, form oluşturucu, yönetmelik ve parametreler, istisna, test modu, talep deneyimi, onay kutusu, bildirimler, push, e-postadan onay.
- Faz 4: yıllık, mazeret ve ücretsiz izin, izin takvimi, şablon kütüphanesi, duyuru (tür, kapak, zamanlama, hatırlatma, otomatik kutlama).
- Faz 5 (kısmen): paketler ve Polar aboneliği, koltuk senkronu, SMS sağlayıcısı (İleti Merkezi), kurulum sihirbazı, yasal metinlerin tam seti (1.2), faturanın Polar üzerinden kesilmesi (muhasebeci teyitli).
- Faz 6 (kısmen): disiplin, zimmet, evrak kütüphanesi, masraf, işe giriş/çıkış listeleri (Süreçler), Özet ekranı, Raporlar (CSV). Bordro hariç.

**1. Sıra: mevcut işi doğrula ve sağlamlaştır** (kod yazmadan risk azaltır)
- Oturumlu panelde ve gerçek cihazda "Doğrulanmamış" listesini gez; bulunan hataları küçük PR'larla düzelt. Duyuru, zimmet, evrak, Süreçler, Raporlar ve masraf seçicisi en çok bekleyenler.
- Her dağıtım sonrası açık sekmeler için sayfa yenileme düzeltmesi (PR #130) HQ ve site için de gerekip gerekmediğine bak.
- Mobil ekiple ortak: devredilenler listesi (aşağıda) ve yeni bildirim türleri (`asset_assigned`, `document_*`, `checklist_task`).

**2. Sıra: Faz 5'i kapat (satışa hazırlık; çoğu dış cevap ister)**
- Paket isimleri ve fiyatlar (açık karar 3).
- Aşağıdaki "İlk müşteri verisinden önce" listesi.
- KVKK avukatı görüşmesi (açık karar 4): saklama süreleri (duyuru okundu, evrak onayı, bildirim, kutlama), özel nitelikli veri yeniden rızası, aydınlatma metni güncellemesi, raporlu izin.
- Hostinger planı sınırları (açık karar 6), Sentry kurulumu ve izleme, demo firma, ilk müşteriden önce yedek geri yükleme denemesi, tanıtım sitesi ve Spechy sesli hat durumu (bu oturumda doğrulanmadı).

**3. Sıra: Faz 6'yı tamamla (yalnızca bordro dışı)**
- Süreçler: geciken görev hatırlatması, kişiye özel madde, ayrılırken ya da girerken kendiliğinden başlatma, yönetici görevlerinin devri.
- Evrak ve duyuru: bölüm ve kişi hedefleme, ek dosya, zararlı yazılım taraması ve kota (kişi belgeleriyle ortak, saklama süresi kararı gerekir), duyuruda anket.
- Zimmet: etiket boyutu ayarı, imzalı tutanağı Belgeler'e kaydetme.
- Masraf: tür başına limit ve bütçe, çoklu fiş, döviz. Raporlar: filtre, kayıtlı ve zamanlanmış rapor, izin kullanımı, avans ve masraf raporları.
- İzin: saatlik ve yarım gün mazeret, anne doğum izni, raporlu izin (KVKK kararından sonra).

**4. Sıra: Faz 7 (büyüme, henüz başlamadı)**
Logo/Mikro API, PDKS ve vardiya, motivasyon modülü, yapay zeka destekli akış kurma, white-label. Önce 2. sıradaki ticari engeller çözülmeli.

## Karar veya dış cevap bekleyenler
- **Yasal metinlerin avukat onayı (2026-12-22):** Sürüm 1.2 (11 sayfa) ve firma şablonları hukuk danışmanı gözden geçirmeden nihai değildir. Sorulacaklar: (1) yurt dışı aktarım dayanağı ve standart sözleşme bildiriminin kimde olduğu, (2) mesafeli satışta Polar satıcı, Motivera hizmet sağlayıcı kurgusu ve tüketici istisnaları, (3) çalışanın mobilde aydınlatma metnini "kabul etmesi" yerine okundu kaydı mı tutulmalı, (4) özel nitelikli veride açık rıza yerine m.6/3 istihdam bendi, (5) VERBİS yükümlülüğü (eşikler yalnızca ikincil kaynaktan görüldü), (6) saklama süreleri, (7) `/guvenlik` 6. bölümdeki iyi niyetli araştırma beyanı, (8) 5651 sayılı Kanun bakımından Motivera'nın konumu.
- **ETBİS kaydı ve İYS:** ETBİS kaydının gerekip gerekmediği ve yapılıp yapılmadığı bilinmiyor. Ticari ileti göndermeden önce İYS kaydı ve onayların aktarımı gerekir; şu an gönderim yok.
- **Havale ile ödeme:** HQ manuel aktifleştirmede Polar devrede değildir; bu durumda faturayı kimin keseceği muhasebeciye sorulmalı.
- **SLA:** Erişilebilirlik oranı, destek saatleri ve tazminat ticari karardır; verilmeden SLA metni yazılmayacak.
- **Özel nitelikli veri rızası:** Yeni bir rıza metninin yeniden rıza gerektirip gerektirmediği KVKK avukatına sorulacak. Cevap gelene kadar arka uçta rıza davranışı değişmez.
- **Duyuru okundu kayıtlarının saklama süresi:** Kimin ne zaman okuduğu kişisel veridir; süre hukuki karardır. Karar dokümanı §20 saklama listesine girecek.
- **Kutlama bildirimlerinin saklaması:** Şimdilik diğer bildirimlerle aynı (90 gün); KVKK değerlendirmesine girdi olarak verilecek. Doğum tarihi yalnızca gün ve ay olarak kullanılıyor.
- **Aydınlatma metni:** Duyuru okundu kayıtları ve otomatik kutlamalar metne eklenmeli (içerik avukat onayıyla).
- **Push'ta isim:** Kutlama push metni isim içermiyor (kişisel veri kuralı). İsim istenirse ayrı karar gerekir.
- **Raporlu izin:** Sağlık verisi olduğu için rapor belgesi şifreli ve alan yetkisine bağlı olmalı; açık rıza ve KVKK kararı bekliyor.

## İlk müşteri verisinden önce (metinlerin verdiği sözler)
- **Firma verisinin kopyası, denenmeyen:** Gerçek oturumla canlı indirme (Firma Sahibi, şifre ve Turnstile ile) denenmedi. ZIP tarayıcı belleğinde oluşur; bir firmanın dosyaları 1 GB'a yaklaşırsa sunucu görevine taşınmalı.
- **HQ denetim ekranı:** Yapıldı (`/firmalar/{id}/denetim`), oturumlu HQ'da görülmedi. Kalanlar: tarih ve kişi filtresi, CSV, HQ'nun kendi kayıtları (`tenant_id` boş), firma panelinde `audit.view` için aynı ekran, denetim kaydının saklama süresi.
- **`audit_log` tablo yetkileri:** `anon` ve `authenticated` rollerinde Supabase varsayılanı TRUNCATE, TRIGGER ve REFERENCES yetkileri duruyor (API üzerinden kullanılamaz); bir sonraki migration'da kaldırılmalı.
- **Anonimleştirme, eski kayıtlar:** Anonimleştirme eski veritabanı yedeklerindeki ad ve iletişim bilgisini silmez (şifreli alanlar anahtar silindiği için açılamaz); 14 günü geçen yedekler silinmeli. Durum geçmişindeki eski HQ gerekçeleri de serbest metin olarak kalır.
- **Anonimleştirme, denenmeyen:** Storage API ile gerçek dosya silme ve HQ düğmesi canlıda denenmedi (canlıda "Anonimleştirmeye hazır" firma yok).
- **Ayrılan personelin saklama süresi:** `tenants.employee_retention_years` ayarı var, süre dolunca anonimleştiren görev yok.
- **Yedek:** Otomatik yedek yok, son elle alınan yedek 2026-12-14 tarihli. Düzenli yedek, 14 günü geçen yedeğin silinmesi ve geri yükleme denemesi gerekli.
- **Yurt dışı aktarım:** Supabase, Hostinger, Resend, Cloudflare, Expo ve Polar için sözleşme ve KVKK m.9 dayanağı belgelenmeli.
- **Content-Security-Policy:** Güvenlik başlıkları dört canlı adreste ölçüldü (2026-12-22). Betik kaynaklarını sınırlayan CSP yok; Turnstile, Polar ve Supabase adresleriyle ayrı çalışma ister.
- **`security.txt`** 2027-12-01'de sona erer, tarih yenilenmeli; ilk dağıtımdan sonra canlı adreste açıldığı kontrol edilmeli.

## İzin
- Saatlik ve yarım gün mazeret izni, anne doğum izni (hafta bazlı), raporlu izin.
- Ücretsiz izinde ücret kesintisi hesaplanmıyor ve bordroya aktarılmıyor (bordro dışa aktarma fazı).
- Şablonları daha önce kopyalayan firmalar "aynı tarihlerde başka talep yok" kuralından yoksun (şablon sonradan güncellendi). Mevcut akışlara kural eklemek için bir yardımcı ya da duyuru gerekir.
- İzin yönetmeliği parametresi değişince geçmiş hakediş yeniden hesaplanır (hakediş saklanmıyor). Firmalar geçmiş görmek isterse hakediş satırları saklanmalı.
- İzin yetkisi olmayan personel için ekip/arkadaş takvimi yok.
- Mazeret izni gün sayıları örnek değerdir; firma kendi mevzuatını kontrol etmeli (şablonda not var).

## Duyuru
- Ek dosya (zararlı yazılım taraması, saklama süresi kararı gerekir).
- Ekip ve lokasyon hedefleme.
- Anket (mobilde yeni ekran gerekir).
- Push'ta kapak görseli (herkese açık bir JPG adresi gerekir).
- Duyuru listesinde `summary` (önizleme) panelde kullanılmıyor; mobil kullanıyor.
- Okunmayanlara otomatik hatırlatma (şimdi yalnızca yöneticinin elle hatırlatması var).

## Doğrulanmamış (tarayıcıda ya da cihazda denenmedi)
- Masraf şablonlarının seçicideki görünüşü ve telefondan fatura yükleyerek talep.
- Yasal metinler sayfasının yeni tasarımı yalnızca geliştirme önizlemesinde görüldü; canlıda oturumlu panelde (yayınlama, sürüm geçmişi) denenmedi.
- Abonelik sayfasındaki sözleşme onayı yalnızca örnek veriyle yerel önizlemede görüldü; canlıda gerçek Polar ödeme oturumuyla denenmedi.
- Oturumlu panelde: duyuru oluşturma penceresi ve canlı önizleme, "Otomatik kutlamalar" kartı, "Zamanla" penceresi ve "Hatırlat", izin takvimi, mazeret ve ücretsiz izin şablonlarının seçicideki görünüşü, Profilim'de acil durum kişisi.
- Zimmet sayfası ve çalışan kartı Zimmet sekmesi oturumlu panelde; `asset_assigned` push'u cihazda.
- Evrak sayfası (yükleme, sürüm, rapor, onay, PDF açma) oturumlu panelde; `document_ack` push'u cihazda.
- Özet ekranı (ana sayfa) oturumlu panelde görsel olarak doğrulanmadı; geçmiş/trend ve bölüm kırılımı yok.
- Raporlar sayfası (önizleme, CSV indirme, Excel'de açılış) oturumlu panelde görülmedi.
- Raporlar kalanları: bordro dışa aktarma (bordro programı bilgisi bekleniyor), filtre ve kayıtlı rapor, zamanlanmış e-posta, izin kullanım/devamsızlık, avans ve masraf raporları.
- Süreçler sayfası (hazır listeler, düzenleme, başlatma, görev işaretleme, kart sekmesi) oturumlu panelde; `checklist_task` push'u cihazda.
- Gerçek cihazda: zamanlı yayın push'u, hatırlatma push'u, kutlama push'u ve avatarları, `announcementId` ile açılış.
- Şifre değiştirme: kişinin kendi oturumuyla değişim canlı Auth'ta oturumu açık bırakıyor mu, projede "yakın zamanda giriş" şartı açık mı (mobil ekip doğrulayacak; yanıtta `sessionEnded` yedek yolu gösterir).
- Expo teslim makbuzları (push'un cihaza gerçekten ulaştığı) izlenmiyor.

## Veritabanı ve arka uç
- `employee_personal` ilişkisini nesne yapmak için `unique (employee_id, tenant_id)` eklenebilir; mobilin `448e9a2` sürümü (dizi ve nesneyi ikisini de okur) yayınlandıktan sonra.
- Advisors: "sızan parola koruması" Supabase panelinden açılmalı (kullanıcı yapar); 25 `authenticated_security_definer_function_executable` uyarısı bilinen taban çizgisi.
- Canlı veritabanında yerel yedek ve otomatik yedek yok (ücretsiz plan); manuel `pnpm db:backup`.

## Mobil sohbete devredilenler (ayrı depo: `motivera-mobile`)
- Duyuru metnini Markdown alt kümesi olarak çizmek; tür ikonlarını ve kapakları paketlemek; liste satırında `summary` kullanmak.
- "Bugün" kutlama bölümü (`celebrations`) ve kutlama bildirimi; `announcement_reminder` bildirimi; push `announcementId` ile doğrudan duyuruyu açmak.
- `employee_personal` ilişkisini dizi ve nesne olarak okumak.
- Şifre değiştirmede `sessionEnded` gelirse giriş ekranına yönlendirmek.
- Yeni akış şablonları (mazeret izni, ücretsiz izin) mevcut talep formuyla çalışır; ek iş yok, yalnızca denenmeli.

## Sonraki modüller (karar dokümanı §20)
- Zimmet tamamlandı: kalem, zimmet, teslim onayı, iade, kart sekmesi, ayrılan uyarısı, toplu ekleme (yapıştır ya da CSV, tek istekte hep ya da hiç), kategori önerisi, QR etiket sayfası ve teslim tutanağı (yazdırma penceresinden PDF kaydedilir). Kalanlar: etiketin boyutu firmaya göre ayarlanmıyor (2 sütun A4), QR yalnızca zimmet numarasını taşır (mobilde okutup kalemi açma yok), tutanak imzalı belge olarak Belgeler'e kaydedilmiyor.
- Evrak kütüphanesi ilk parça yapıldı. Kalanlar: bölüm/kişi hedefleme, arşivdeki dosyaların silinmesi (saklama süresi KVKK kararı), zararlı yazılım taraması ve kota (kişi belgeleriyle ortak), DOCX desteği, sürüm karşılaştırma.
- Evrak okundu/onay kayıtlarının saklama süresi (kişisel veri) KVKK avukatına sorulacak.
- Masraf ilk parça yapıldı (şablon). Kalanlar: tür başına limit ve bütçe, KDV ayrımı, çoklu fiş, döviz, ödeme görevi (firma akışa ekler), muhasebe ya da bordro dışa aktarma, harcama kart/avans mahsubu.
- Süreçler (işe giriş/çıkış listeleri) ilk parça yapıldı. Kalanlar: geciken görevlere hatırlatma, görev yorumu, kişi başına madde ekleme, dış sistem adımları (hesap kapatma, bordro bildirimi), ayrılırken ya da işe girerken kendiliğinden başlatma, mobilde Görevlerim ekranı, ayrılan kişide yönetici görevlerinin devri.
- Ürün turu (driver.js): kararlı `data-tour` bağlantı noktaları korunmalı.
