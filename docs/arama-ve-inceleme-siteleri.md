# Arama motoru ve inceleme siteleri (2026-12-25)

Karar değil, iş notu. Platform koşulları üçüncü taraf kaynaklardan derlendi; başvurudan önce platformun kendi sayfasından doğrulanır.

## Sitede hazır olan
`https://motivera.app/robots.txt`, `/sitemap.xml`, her sayfada canonical adres, Open Graph alanları, ana sayfada Organization yapısal verisi. Puan, yorum ve fiyat verisi yok: gerçek veri olmadan eklenmez.

## Google Search Console
1. Mülkün bağlanacağı Google hesabı seçilir (şirket hesabı önerilir; kişisel hesapta erişim o kişiye bağlı kalır).
2. "Web sitesi ekle" → URL ön eki → `https://motivera.app/`. Doğrulama: HTML etiketi. Etiketin değeri `apps/site/src/app/layout.tsx` içine `verification.google` olarak eklenir ve yayınlanır. (Alan adı mülkü DNS kaydı ister; ayrıca onay gerekir.)
3. Doğrulandıktan sonra "Site haritaları" → `sitemap.xml`.

## G2, Capterra, GetApp, Software Advice
- Capterra, GetApp ve Software Advice 2026'da G2'ye geçti; başvuru G2 üzerinden yapılıyor. Kategori sayfalarında ayrı talep gerekebilir.
- Temel listeleme ücretsiz. Alfa/beta ve yalnızca bekleme listesi olan ürünler kabul edilmiyor. **Bu yüzden başvuru, satış açılıp tanıtım sitesi yayınlandıktan sonra yapılır.**
- Gerekenler: logo, kısa slogan, açıklama, 2–4 güncel ekran görüntüsü, fiyat bilgisi, iş e-postasıyla hesap.

## Trustpilot
- Ücretsiz profil açılıp sahiplenilebilir; şirketin alan adındaki e-posta (`hello@motivera.app`) ve çalışan bir web sitesi ister.
- Müşteri olmadan yorum daveti gönderilmez. Yorum satın alınmaz, teşvik edilmez, ekipten yorum yazılmaz.
- Sitede Trustpilot bileşeni ve otomatik davet eklenmedi (yeni veri işleme ve alt işleyen demektir).

## Hazır metinler
- **Ad:** Motivera
- **Kategori:** İK yazılımı; izin yönetimi; onay ve iş akışı
- **Slogan:** İzin, avans ve onaylar kâğıt beklemeden.
- **Kısa açıklama:** Motivera, firmaların izin, avans, talep ve onay süreçlerini kendi kurallarıyla yürüttüğü İK platformudur.
- **Uzun açıklama:** Personel kartı, organizasyon şeması, izin ve avans talepleri, onay akışları, duyuru, belge ve zimmet tek yerde. Onay kuralları firmaya göre yapılandırılır; çalışan telefonundan talep açar, yönetici aynı yerden onaylar. Verinin sorumlusu firmadır, Motivera KVKK kapsamında veri işleyendir.
- **Logo:** `brand/motivera-logo-on-light.svg`, amblem `brand/motivera-emblem.svg`

## Hesap açma
Hesap açma, şifre belirleme, koşulları kabul etme ve yayınlama adımları şirket yetkilisindedir.
