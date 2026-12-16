# Firma paneli kullanılabilirlik denetimi (2026-12-17)

Panelin önizlemesi (`/_onizleme`) 1440 genişlikte, bir İK çalışanı gözüyle gezildi. Ölçüt: teknik bilgisi olmayan bir firma yetkilisi ekranı yardım almadan kullanabiliyor mu?

Bu turda **incelenmeyenler**: giriş ve kayıt sayfaları, Abonelik, Profil, HQ paneli, mobil görünüm.

## Kararlar (2026-12-17)

- **Yönetmelikler:**
  - Motivera hazır şablonlar sunar; firma değerleri cümle içinde doldurur.
  - Firma kendi kuralını da ekleyebilir. Ekleme adım adım ilerler ve her adımda ne yaptığını anlatır.
- **Onay diyalogları:**
  - Başlık bir sorudur ("… açılsın mı?").
  - Altında "Ne olacak" maddeleri yer alır.
  - Hassas işlemlerde "Okudum, anladım" kutusu işaretlenmeden düğme çalışmaz.
  - Düğme fiil söyler ("Bilgileri aç").
- **Çalışma sırası:** önce bu rapor, onaydan sonra küçük PR'lar. Flow işleri (F2.3b ve sonrası) bu sırada bekler.

## Bulgular

Öncelik: **P0** yeni bir firmanın ilerlemesini durdurur, **P1** sık kullanılan ekranı zorlaştırır, **P2** iyileştirmedir.

### P0-1 · Yönetmelik: parametre ekleme
- **Sorun:**
  - Pencere geliştirici kavramlarıyla açılıyor: "Kod", "Tip", "Birim", "Seçenekler", "Firma değeri".
  - Kullanıcı boş bir yönetmelikle başlıyor ve ne ekleyeceğini bilmiyor.
  - Parametrelerin bir akışı nasıl etkilediği hiçbir yerde anlatılmıyor.
- **Öneri:**
  - **Hazır şablonlar.** Yönetmelik oluştururken "Avans Yönetmeliği (önerilen, 26 kural)" ya da "Boş yönetmelik" seçilir. Şablondaki kurallar konu başlıklarıyla gelir (Kimler isteyebilir, Tutar, Onay, Ödeme).
  - **Cümle içinde değer.** Her kural bir cümledir ve değer cümlenin içindeki kutuya yazılır. Örnek: "Bir avans en çok maaşın [%50]'si olabilir". Organizasyona özel değer, kuralın altındaki "Bu organizasyonda farklı" bağlantısıyla açılır.
  - **Kendi kuralını ekle, üç adımda:**
    1. Kuralı bir cümleyle yazın. Örnek gösterilir.
    2. Cevap türünü seçin: sayı veya tutar, evet/hayır, listeden seçim, aralık, rol. Her seçenek bir örnek cümleyle anlatılır.
    3. Değeri girin.
  - Kod kendiliğinden verilir ve "Gelişmiş" altında görünür.
  - Ekranın üstünde kısa bir açıklama olur: "Bu değerler onay akışlarında kullanılır; yayınladığınız anda yeni talepler bu değerlerle işler."
- **Gereken veri değişikliği:** Her kurala bir cümle şablonu ve bir konu başlığı eklenir. Motivera'nın yönettiği bir şablon tablosu gelir. Avans şablonu `docs/referans/avans-yonetmeligi-ornek.md` dosyasından alınır.

### P0-2 · Genel bakış boş, kurulum yönlendirmesi yok
- **Sorun:**
  - Yeni firma "Merhaba Elif" yazan boş bir sayfaya iniyor; ilk adımın ne olduğu yazmıyor.
  - Dokümandaki kurulum sihirbazı (§14.2) henüz yapılmadı.
- **Öneri:**
  - Genel bakışa bir "Kurulum" kontrol listesi eklenir. Adımlar:
    1. Organizasyon
    2. Roller
    3. Çalışma takvimi
    4. Personel
    5. Yasal metinler
    6. Yönetmelikler
  - Her adımda bir cümle açıklama, bir "Başla" düğmesi ve tamamlanma işareti olur.
  - Liste atlanabilir; ilerleme HQ'da görünür.

### P0-3 · Onay diyalogları
- **Sorun:**
  - Başlıklar "Ücret ve banka bilgileri: aç / kapat" biçiminde.
  - Sonuçlar tek ve yoğun bir paragrafta.
  - Düğmede yalnızca "Aç" veya "Kapat" yazıyor.
  - Ne değişeceği taranarak okunamıyor.
- **Öneri:**
  - `packages/ui` içine ortak bir `DecisionDialog` bileşeni eklenir. Bileşenin parçaları:
    - ikon;
    - soru başlığı;
    - "Ne olacak" maddeleri;
    - isteğe bağlı not (ör. "Çalışandan ayrıca rıza gerekmez");
    - isteğe bağlı "Okudum, anladım" kutusu;
    - fiil söyleyen düğme.
  - Kapsam:
    - Ücret ve banka bilgileri ile Özel nitelikli veriler anahtarları;
    - yönetmelik yayınlama;
    - rol, disiplin kaydı, kart alanı ve taslak silme;
    - yasal metin yayınlama;
    - bundan sonraki bütün onaylar.

### P1-4 · Roller ve yetkiler
- **Sorun:**
  - Rol penceresinde 30 tane tek tek anahtar var ("Rol oluştur", "Rol düzenle", "Rol sil"…).
  - Üstte "Değişiklik anında kaydedilir" yazıyor, altta "Değişiklikleri kaydet" düğmesi duruyor. İkisi çelişiyor.
  - Listede "Kapsam" sütunu modül adlarını gösteriyor. Oysa "kapsam" rolün geçerli olduğu yer anlamında da kullanılıyor.
  - "2/30" gibi sayılar bir şey anlatmıyor.
- **Öneri:**
  - Her modül için tek seçim: "Yok / Görür / Yönetir". Ayrıntılı anahtarlar "Gelişmiş" altında kalır.
  - Listedeki sütun "Neler yapabilir" olur ve kısa bir cümle gösterir.
  - Kaydetme yöntemi tekleştirilir.

### P1-5 · Yeni personel ekleme
- **Sorun:**
  - Ekleme 8 adımlı bir sihirbaz.
  - Üstte "Zorunlu alanlar işaretsizdir…" yazıyor; bu cümle kafa karıştırıyor.
  - "Firmada tekil" gibi terimler var.
- **Öneri:**
  - **Hızlı ekle:** ad, soyad, cep telefonu, pozisyon, işe giriş tarihi. Ardından "Kartı sonra tamamla".
  - Tam sihirbaz isteğe bağlı kalır.
  - Üstteki cümle kaldırılır; "Firmada tekil" yerine "Başka personelde kullanılmamış olmalı" yazılır.

### P1-6 · Personel kartı
- **Sorun:**
  - 11 sekme var.
  - Başlık bandındaki ifadeler açıklamasız: "Yönetici: Belirsiz", "Hesap: Açık", "Giriş numarasını güncelle".
  - "Firmada kapat" düğmesi kartın içinde duruyor, ama firmanın tamamını etkiliyor.
- **Öneri:**
  - Sekmeler gruplanır: Temel bilgiler, İş, Kişisel, Hassas (Ücret, Sağlık), Kayıtlar (Disiplin).
  - "Belirsiz" yerine "Yönetici atanmamış · Pozisyonu bir üst pozisyona bağlayın" yazılır.
  - "Hesap: Açık" yerine "Mobil uygulamaya girebilir" yazılır.
  - "Giriş numarasını güncelle" yerine "Giriş telefonunu değiştir" yazılır.
  - Firma geneli anahtarlar karttan çıkarılır; Firma ayarlarına taşınır, kartta yalnızca bir bağlantı kalır.

### P1-7 · Personel listesi
- **Sorun:** Yönetici sütununda "Belirsiz" rozeti var; ne anlama geldiği ve nasıl düzeltileceği belli değil.
- **Öneri:** Rozette "Atanmamış" yazar. Üzerine gelince düzeltme yolu gösterilir.

### P2-8 · Kart alanları
- **Sorun:** "Veri türü: İş bilgisi / Kişisel" ve "Kimlerin kartında" alanları açıklamasız.
- **Öneri:** Her seçeneğin altında örnek ve sonucu yazar. Örnek: "Kişisel: yalnızca İK ve çalışan görür".

### P2-9 · Yasal metinler
- **Sorun:** Köşeli parantezli alanlar ([Şirket adresi] vb.) metin içinde elle değiştiriliyor.
- **Öneri:**
  - Önce kısa bir form doldurulur: unvan, adres, KVKK başvuru e-postası, MERSİS.
  - Şablon bu bilgilerle kendiliğinden doldurulur.
  - Metin ondan sonra düzenlenir.

### P2-10 · Organizasyon
- **Sorun:**
  - "Diğer" menüsünün ne içerdiği belli değil.
  - Şemada sürükleyip bağlama yalnızca yan panelde yazıyor.
- **Öneri:**
  - "Diğer" yerine işi anlatan ad konur: "Lokasyonlar ve içe aktarma".
  - İlk girişte kısa bir ipucu gösterilir. Bu, sonraki ürün turu çalışmasına (driver.js) bağlanabilir.

### Genel: dil
- Ekranlarda geliştirici terimleri dolaşıyor: parametre, tip, kod, kapsam, tekil, sürüm.
- Bir terim sözlüğü yazılır ve tüm ekranlar ona uyar. Örnekler: "parametre" yerine "kural", "tip" yerine "cevap türü". "Taslak / Yayında" kalır, ama her yerde aynı anlamla kullanılır.
- Her ekranın başlığının altında tek cümle olur: bu ekranda ne yapılır.

## Önerilen PR sırası

| PR | İçerik | Veri değişikliği |
|---|---|---|
| U1 | `DecisionDialog` ve mevcut tüm onayların ona taşınması | Yok |
| U2a | Yönetmelik şablonları ve kural cümleleri, Avans şablonu (26 kural) | Var |
| U2b | Yönetmelik ekranı: şablon seçimi, cümle formu, adım adım kendi kuralını ekleme | Yok |
| U3 | Genel bakışta kurulum listesi | Küçük (ilerleme bilgisi) |
| U4 | Roller: modül başına seviye seçimi, liste sütunları | Yok |
| U5 | Personel: hızlı ekleme, kart sekmeleri ve terimler, liste rozeti | Yok |
| U6 | Kart alanları açıklamaları, yasal metin formu, organizasyon adlandırmaları | Yok |
