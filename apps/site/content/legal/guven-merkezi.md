---
title: Güven Merkezi
version: 2.3
updated: 28 Aralık 2026
---

Bu sayfa, Motivera'nın verileri nasıl koruduğunu ve henüz tamamlamadığı işleri açıkça gösterir. Buradaki bilgiler 22 Aralık 2026 itibarıyla ürünün gerçek durumudur; planlanan işler ayrıca işaretlenir.

## 1. Hizmeti kim işletiyor?

Motivera'yı Cera Bilgi ve İletişim Hizmetleri Limited Şirketi işletir. Şirket bilgileri [İletişim](/iletisim) sayfasındadır. Firmaların personel verilerinde veri sorumlusu firmadır, Motivera veri işleyendir.

## 2. Bugün uygulanan önlemler

| Konu | Uygulama |
|---|---|
| Firmaların ayrılması | Her kayıt bir firmaya bağlıdır ve veritabanında satır düzeyi güvenlik kuralları uygulanır. Bir firmanın başka firmanın verisini okuyamadığı otomatik testlerle denetlenir. |
| Yetkilendirme | Yetkiler rol, işlem ve alan düzeyinde verilir. Kişi yalnızca rolünün izin verdiği veriyi görür. |
| Hassas alanlar | TCKN, IBAN, maaş, özel nitelikli veriler ve disiplin açıklamaları firma başına ayrı anahtarla şifreli (AES-256) saklanır. |
| Görüntüleme kaydı | Şifreli bir ücret veya banka alanının açılması, değeri yazılmadan denetim kaydına geçer. |
| Veri kopyası | Firma verisinin kopyasını yalnızca Firma Sahibi, şifresini yeniden yazarak indirebilir. Hassas alanlar ayrıca seçilmedikçe eklenmez; her indirme denetim kaydına geçer. |
| Destek erişimi | Destek ekibi firmanın paneline yalnızca firma süreli izin verirse girer. Her giriş gerekçe ister ve en çok 1 saat sürer; kimlik, ücret, sağlık ve disiplin bilgileri kapalıdır. Firma kimin girdiğini ve ne yaptığını panelinde görür. |
| İletim | Web sitesi, paneller ve API şifreli bağlantı (TLS) üzerinden çalışır. |
| Giriş güvenliği | Tekrarlanan hatalı girişte hesap geçici olarak kilitlenir. Giriş ve kayıt formlarında bot koruması vardır. |
| Geçici kodlar | İlk giriş ve şifre yenileme kodlarının kendisi değil, anahtarlı özeti saklanır; kodların süresi sınırlıdır. |
| Motivera ekibi | Motivera'nın yönetim paneline iki adımlı doğrulama olmadan erişilemez. |
| Bildirimler | Motivera, telefon bildirimlerine kişi adı veya form değeri eklemez. Firmanın yazdığı duyuru, evrak ve görev başlıkları olduğu gibi görünür. |
| Kayıtlar | Uygulama kayıtlarına kişisel veri yazılmaması kuraldır. Yazılım hataları Sentry ile izlenir; giden alanlar izin listesiyle sınırlıdır, ekran kaydı alınmaz. |
| Silme | Kilitli dönem bitince firma verisinin silinmesini Motivera ekibi onaylar. Kayıtlar, şifreleme anahtarı ve yalnızca o firmaya ait giriş hesapları tek işlemde silinir, yüklenen dosyalar ardından saatlik çalışan görevle temizlenir. Eski veritabanı yedekleri kendi saklama süreleri dolunca silinir. |

## 3. Veriler nerede?

Veritabanı ve dosyalar Almanya'da (Frankfurt) tutulur. Kullanılan tüm sağlayıcılar, amaçları ve konumları [Kullanım Koşulları](/kullanim-kosullari) 5.4'teki tek ve güncel listededir. Sağlayıcıların kendi güvenlik ve gizlilik sayfaları:

- [Supabase](https://supabase.com/security)
- [Hostinger](https://www.hostinger.com/legal/privacy-policy)
- [Resend](https://resend.com/security)
- [Cloudflare](https://www.cloudflare.com/trust-hub/)
- [Polar](https://polar.sh/legal/privacy)
- [Expo](https://expo.dev/privacy)
- [Spechy](https://spechy.com/tr/legal/kvkk)
- [Sentry](https://sentry.io/trust/)

## 4. Henüz olmayanlar

Karar verirken bilmeniz gerektiğini düşündüğümüz konular:

- Motivera'nın kendisine ait ISO 27001, SOC 2 veya benzeri bağımsız bir belgesi yoktur. Sağlayıcıların belgeleri Motivera'yı kapsamaz.
- Bağımsız bir sızma testi henüz yaptırılmadı.
- Veritabanı yedekleri şu an elle alınır; otomatik ve sürekli yedekleme planlanıyor.
- Yurt dışındaki sağlayıcılar için aktarım dayanağının (standart sözleşme gibi) belgelenmesi sağlayıcı bazında değerlendiriliyor.
- Yüklenen dosyalarda zararlı yazılım taraması yoktur.
- Belirli bir erişilebilirlik oranı (SLA) taahhüt edilmez.

Bu listedeki bir iş tamamlandığında sayfa güncellenir.

## 5. Veri ihlali olursa

Firma verisini etkileyen bir ihlali öğrendiğimizde Firma Sahibi'ni gecikmeden bilgilendiririz ve Kurul'a ve ilgili kişilere yapılacak bildirimler için gereken bilgiyi veririz. Ayrıntı: [Veri İşleme Sözleşmesi](/veri-isleme-sozlesmesi) 6. madde.

## 6. Belgeler

- [KVKK Aydınlatma Metni](/kvkk-aydinlatma)
- [Gizlilik Politikası](/gizlilik-politikasi)
- [Çerez Politikası](/cerez-politikasi)
- [Veri İşleme Sözleşmesi](/veri-isleme-sozlesmesi)
- [Güvenlik Açığı Bildirimi](/guvenlik)

## 7. Sorularınız

Satın alma öncesi güvenlik formu veya ek bilgi için hello@motivera.app, kişisel veriler için kvkk@motivera.app adresine yazabilirsiniz.
