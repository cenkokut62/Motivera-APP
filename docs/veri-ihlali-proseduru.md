# Veri ihlali prosedürü

Durum: 2026-12-25'te hazırlandı, avukat onayı bekliyor. Yılda bir ve her ihlalden sonra gözden geçirilir.

## Kanuna göre kim sorumlu?

Kanun bir kişi adı ya da unvanı belirlemez; yükümlülük veri sorumlusunundur. Şirketlerde veri sorumlusu bir çalışan ya da yönetici değil, tüzel kişiliğin kendisidir. Kanundaki yükümlülükleri şirketi temsile yetkili organ yerine getirir; bir ya da birden çok kişi görevlendirebilir, ama görevlendirme şirketin sorumluluğunu kaldırmaz. VERBİS irtibat kişisi yalnızca iletişimi sağlar, şirketi temsil etmez.

| Veri | Veri sorumlusu | Kurula ve kişilere kim bildirir |
|---|---|---|
| Firmaların personel verisi | Firma | Firma. Motivera veri işleyendir, firmaya gecikmeden haber verir |
| Motivera'nın kendi verisi (site ziyaretçileri, kayıt formu, panel yetkilileri, HQ ekibi) | Cera Bilgi ve İletişim Hizmetleri Limited Şirketi | Motivera |

## Motivera'da görevler

| Görev | Kim | Ne yapar |
|---|---|---|
| İhlal sorumlusu | Şirket müdürü (şirketi temsile yetkili kişi) | Olayı ihlal olarak değerlendirir, bildirimlere karar verir ve imzalar |
| Yedek | Müdürün yazılı olarak görevlendirdiği kişi | Müdüre ulaşılamadığında aynı işleri yapar |
| Teknik sorumlu | Müdürün yazılı olarak görevlendirdiği geliştirici | İhlali durdurur, kapsamını çıkarır, kanıtı saklar |
| İletişim | kvkk@motivera.app | Firmaların ve kişilerin sorularını yanıtlar |

Atamalar imzalı bir yazıyla yapılır ve şirket dosyasında tutulur. Kişi adları bu depoya yazılmaz.

## Süreler

- **Kurula bildirim:** ihlal öğrenildiği andan itibaren gecikmeden, en geç 72 saat içinde. Süre hafta sonu ve tatilde de işler. Aşılırsa gecikmenin nedeni bildirimde açıklanır.
- **Bilgi eksikse beklenmez:** bilinenle bildirilir, kalanı aşama aşama eklenir.
- **Veri işleyenin veri sorumlusuna bildirimi:** gecikmeden. İncelemenin bitmesi beklenmez.
- **Etkilenen kişilere bildirim:** kimler oldukları belirlendikten sonra makul olan en kısa sürede; adresi biliniyorsa doğrudan, bilinmiyorsa web sitesi gibi uygun yollarla.

## Adımlar

1. **Haber ver.** Şüpheyi gören herkes hemen ihlal sorumlusuna ve teknik sorumluya yazar. Öğrenme tarihi ve saati not edilir: 72 saat buradan sayılır.
2. **Durdur.** Teknik sorumlu açığı kapatır, gereken anahtarları yeniler ve oturumları sonlandırır. Kayıtlar silinmez.
3. **Kapsamı çıkar.** Hangi firmalar, hangi veriler (özel nitelikli olanlar ayrı), yaklaşık kaç kişi, ne zaman. Kaynak: denetim kaydı, destek girişleri, Supabase ve Hostinger kayıtları.
4. **Karar ver.** İhlal sorumlusu bunun ihlal olup olmadığını, verinin firmalara mı Motivera'ya mı ait olduğunu yazar.
5. **Bildir.**
   - Firma verisiyse: HQ'da Firmalar sayfasından etkilenen firmalar seçilir, "Veri ihlali bildirimi" şablonu doldurulup gönderilir. Alıcı firma sahibidir. `[DOLDURUN]` yazan yer kalmaz. Hesap ele geçirilmiş olabilirse firma telefonla da aranır.
   - Motivera'nın verisiyse: Kurula "Kişisel Veri İhlal Bildirim Formu" ile bildirilir, kişilere ayrıca yazılır.
6. **Destekle.** Firmaların Kurula ve kişilere yapacağı bildirim için gereken bilgi verilir, yeni bilgi geldikçe yeniden yazılır.
7. **Kaydet.** Aşağıdaki kayıt tutulur ve Kurul isterse sunulur.
8. **Ders çıkar.** Neden, kalıcı önlem ve sorumlusu yazılır; `docs/yapilacaklar.md` dosyasına iş açılır.

## Kişilere bildirimde bulunması gerekenler (Kurul kararı 2019/271)

Açık ve sade bir dille: ihlalin ne zaman gerçekleştiği, etkilenen veri kategorileri (kişisel ve özel nitelikli ayrı ayrı), olası sonuçlar, alınan ve kişiye önerilen önlemler, bilgi alınabilecek kişi ya da iletişim yolu.

## İhlal kaydı

Depoya konmaz, şirket dosyasında tutulur: öğrenme tarihi ve saati, ihlalin zamanı, nedeni, etkilenen firmalar, veri kategorileri ve tahmini kişi sayısı, sonuçları, alınan önlemler, yapılan bildirimler ve saatleri, bildirim yapılmadıysa gerekçesi.

## Dayanak

- 6698 sayılı Kanun m.12/5
- [Kurul kararı 24.01.2019, 2019/10](https://www.kvkk.gov.tr/Icerik/5362/Veri-Ihlali-Bildirimi): bildirim usul ve esasları, müdahale planı
- [Kurul kararı 18.09.2019, 2019/271](https://www.kvkk.gov.tr/Icerik/5547/2019-271): kişilere bildirimin asgari içeriği
- [Veri Sorumluları Sicili Hakkında Yönetmelik](https://www.kvkk.gov.tr/Icerik/5442/VERI-SORUMLULARI-SICILI-HAKKINDA-YONETMELIK): tüzel kişide sorumluluk ve irtibat kişisi
- Veri İşleme Sözleşmesi m.6 (`apps/site/content/legal/veri-isleme-sozlesmesi.md`)
