# Yapılacaklar defteri

Bu dosya geliştirme sırasında bilerek ertelenen, denenmeden bırakılan ve karar bekleyen işlerin tek listesidir. Karar dokümanı (`karar-dokumani.md`) geçerli kaynaktır; burada karar yoktur, yalnızca iş listesi vardır. "Açık Kararlar" bölümüne dokunulmaz. Bir iş yapılınca satır silinir ya da "Yapıldı" bölümüne taşınır. Son güncelleme: 2026-12-22.

## Karar veya dış cevap bekleyenler
- **Yasal metinlerin avukat onayı (2026-12-22):** Site metinleri (sürüm 1.1), veri işleme sözleşmesi ve firma şablonları hazırlandı; hukuk danışmanı gözden geçirmeden nihai değildir. Özellikle: (1) yurt dışı aktarım mekanizması ve standart sözleşme bildiriminin kimde olduğu (veri işleme sözleşmesi 7.3), (2) kullanım koşulları 12. maddede "Aydın Mahkemeleri" yazıyor, şirket Fethiye/Muğla'da; yetki yeri teyit edilmeli, (3) çalışanın mobilde aydınlatma metnini "kabul etmesi" Tebliğ'e göre aydınlatmanın onaya bağlanmaması ilkesiyle uyumlu mu (okundu kaydı mı tutulmalı), (4) özel nitelikli veride açık rıza yerine m.6/3 istihdam bendi, (5) VERBİS kayıt yükümlülüğü Motivera için güncel eşiklerle (arama kaynakları 100 milyon TL ve 50 çalışan eşiğini 2024'e kadar gösteriyor; Aralık 2026 durumu doğrulanmadı), (6) saklama süreleri (5510, 4857, 6331, vergi mevzuatı) doğrulanmadığı için metinlerde sayı yok, "ilgili mevzuattaki süre" deniyor.
- **SLA:** Erişilebilirlik oranı, destek saatleri ve tazminat ticari karardır; verilmeden SLA metni yazılmayacak.
- **Özel nitelikli veri rızası:** Yeni bir rıza metninin yeniden rıza gerektirip gerektirmediği KVKK avukatına sorulacak. Cevap gelene kadar arka uçta rıza davranışı değişmez.
- **Duyuru okundu kayıtlarının saklama süresi:** Kimin ne zaman okuduğu kişisel veridir; süre hukuki karardır. Karar dokümanı §20 saklama listesine girecek.
- **Kutlama bildirimlerinin saklaması:** Şimdilik diğer bildirimlerle aynı (90 gün); KVKK değerlendirmesine girdi olarak verilecek. Doğum tarihi yalnızca gün ve ay olarak kullanılıyor.
- **Aydınlatma metni:** Duyuru okundu kayıtları ve otomatik kutlamalar metne eklenmeli (içerik avukat onayıyla).
- **Push'ta isim:** Kutlama push metni isim içermiyor (kişisel veri kuralı). İsim istenirse ayrı karar gerekir.
- **Raporlu izin:** Sağlık verisi olduğu için rapor belgesi şifreli ve alan yetkisine bağlı olmalı; açık rıza ve KVKK kararı bekliyor.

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
