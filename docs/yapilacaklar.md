# Yapılacaklar defteri

Bu dosya geliştirme sırasında bilerek ertelenen, denenmeden bırakılan ve karar bekleyen işlerin tek listesidir. Karar dokümanı (`karar-dokumani.md`) geçerli kaynaktır; burada karar yoktur, yalnızca iş listesi vardır. "Açık Kararlar" bölümüne dokunulmaz. Bir iş yapılınca satır silinir ya da "Yapıldı" bölümüne taşınır. Son güncelleme: 2026-12-25 (karar dokümanının tamamı kodla karşılaştırıldı).

## Yol haritası (2026-12-25)
Karar dokümanı §20 fazlarına göre durum. "Yapıldı" kodda ve canlıda olandır; tarayıcı ve cihaz doğrulaması aşağıdaki "Doğrulanmamış" bölümünde ayrı izlenir. Bordro 2026-12-27 kararıyla tam kapsamlı modül olarak sıraya alındı: `docs/bordro-yol-haritasi.md` (saklama süresi çelişkisi karar bekliyor; 2027 gelir vergisi dilimi ve istisnaları ile kıdem tavanı henüz yayımlanmadı; 2027 SGK taban/tavanı hesaplandı, genelgesi görülmedi; eksik gün/teşvik kodlarının tam listesi, MUHSGK API başvuru şartları ve çırak Devlet katkısı uzatma kararı okunmadı; bunlar kapanmadan bordro kodu yazılmaz).

**Yapıldı**
- Faz 0 ve 1: monorepo, CI/CD, çok kiracılı yapı, HQ paneli, kayıt ve bot koruması, organizasyon, dinamik RBAC, personel kartı (özel alanlar, maaş geçmişi, özel nitelikli veri), Excel aktarımı, org şeması.
- Faz 2 ve 3 (kısmen; eksik adım türleri ve başlatma yolları aşağıda 5. Sıra'da): akış motoru, akış editörü, form oluşturucu, yönetmelik ve parametreler, istisna, test modu, talep deneyimi, onay kutusu, bildirimler, push, e-postadan onay.
- Faz 4: yıllık, mazeret ve ücretsiz izin, izin takvimi, şablon kütüphanesi, duyuru (tür, kapak, zamanlama, hatırlatma, otomatik kutlama).
- Faz 5 (kısmen): paketler ve Polar aboneliği, kişi sayısı kuralı, havale, kupon, SMS sağlayıcısı (İleti Merkezi), kurulum listesi, yasal metinlerin tam seti (1.7), faturanın Polar üzerinden kesilmesi (muhasebeci teyitli).
- Faz 6 (kısmen): disiplin kayıtları (süreç yok, bkz. 5. Sıra), zimmet, evrak kütüphanesi, masraf, işe giriş/çıkış listeleri (Süreçler), Özet ekranı, Raporlar (CSV). Bordro hariç.

- Faz 6'ya eklenenler: Süreçler'de tarihe göre kayan görevler, izin kullanımı ve para talebi raporları (tarih aralıklı), firma ve HQ denetim ekranları, firma verisinin kopyası, anonimleştirme.
- Ortak giriş ve kayıt (`panel.motivera.app`, `/kayit`): firma adresi bilmeden giriş.

**1. Sıra: firma modüllerinin eksik adımları** (kullanıcı kararı 2026-12-22; dış cevap beklemez, her satır ayrı PR)
1. Raporlar: bölüm ve kişi filtresi (yapıldı).
2. Evrak: bölüm, lokasyon ve kişi hedefleme (yapıldı).
3. Duyuru: lokasyon hedefleme, otomatik hatırlatma ve anket (yapıldı).
4. İzin: saatlik ve yarım gün mazeret, analık izni (yapıldı).
5. Masraf: tür başına limit, çoklu fiş, döviz, bölüm başına aylık bütçe (yapıldı).
6. Zimmet: etiket boyutu, tutanağı Belgeler'e kaydetme (yapıldı).
7. Süreçler: görev yorumu (yapıldı).
8. Raporlar: kayıtlı ve zamanlanmış rapor (yapıldı).
9. Firma profili: şirket bilgileri, logo, panel adresini değiştirme ve eski adresten yönlendirme, HQ görünümü (yapıldı).

**2. Sıra: ekip içi sohbet** (yapıldı 2026-12-22)
- Aynı firmanın panel kullanıcıları arasında (`panel.access`), gerçek zamanlı: birebir ve grup konuşması, okundu bilgisi, dosya ekleme, arama, bildirim. Mobil kapsam dışı.
- Kararlar: saklama süresini firma seçer (seçmedikçe silinmez); Firma Sahibi içinde olmadığı konuşmayı okuyamaz.
- Kalanlar: paneli kapalı olan kişiye bildirim gitmez (tarayıcı bildirimi iptal, 2026-12-27), mobil sohbet (yalnızca yetkililer). Arama dizinsizdir; çok mesajı olan firmada yavaşlarsa dizin eklenir.
- Yapıldı 2026-12-27: grup yönetimi, "@" listesi, bildirim sesi.
- Onaylanan önizlemeden kalanlar, sırayla (2026-12-27): (2) yapıldı 2026-12-27: izin ve çevrimiçi durumu, liste süzgeci; (3) yapıldı 2026-12-27: sabitleme, kaydetme, iletme, önemli mesaj onayı; (3b) yanıt dizisi yapıldı 2026-12-27 (canlıda iki hesapla denenecek; 200'den uzun dizide eski yanıtlar gösterilmiyor; sohbeti açıkken gelen dizi yanıtı, dizi kapalıysa ses çalmıyor); hatırlatma ve mesajdan görev de yapıldı 2026-12-27 (hatırlatma işi canlıda bir kez gözlenecek; kapanan görevler yalnızca mesajın altında görünür, görev için süre uyarısı yok); (4) yapıldı 2026-12-27: anket, "/" komutları, talep, evrak ve duyuru kartları, hazır yanıt (canlıda denenecek: kartta "Onayla/Reddet" gerçek bir onayla; iki hesapla çevrimiçi yeşil nokta ve "Son görülme"); (5) yapıldı 2026-12-27: zamanlanmış gönderim, "döndüğünde gönder", kısayol süzgeci "Zamanlanmış", arama süzgeçleri, taslak etiketi, sabitlenen sohbet, okunmadı işaretleme, evrak ve duyuruyu sohbette okuma; liste sekmeleri yerine açılır süzgeç kullanılıyor (canlıda denenecek: zamanlanmış mesajın işle gönderilmesi; sohbette gerçek PDF açma ve onay). Birim sohbeti yapılmayacak (karar 2026-12-27). Zamanlanmış mesajı düzenleme, dosyalı ve yanıtlı zamanlama yapıldı 2026-12-27 (canlıda işle gönderim denenecek; dizi içi yanıt zamanlanmaz). Arama süzgecindeki kişi listesinde gruptan ayrılmış eski üyeler yok. Tarayıcı bildirimi (push) iptal (karar 2026-12-27). Kişi kartı, sohbet bilgisi paneli ve dosya görüntüleyici yapıldı 2026-12-27 (canlıda denenecek: gerçek görsel ve PDF açma, indirme). Dosya ve bağlantı listeleri son 100 kayıtla sınırlı.
- Sohbet süzgecine sonraki özelliklerle "Birimler" ve "Zamanlanmış" aynı seçim kutusuna eklenir, alt alta liste olarak değil.
- Dosyalı mesaj iletme gerçek depolamada denenmedi, yayından sonra denenecek. 20 kişiden büyük grupta gönderen yeni onayları sayfa yenilenince görür.
- Sohbette izin durumunu göstermenin hukuki dayanağı danışmana sorulacak; firma anahtarı varsayılan kapalı.
- Onaylı izin sistemde iptal edilemiyor ya da kısaltılamıyor; bu geldiğinde sohbetteki "İzinde" bilgisi de izlemeli. Çevrimiçi durumu yayından sonra iki hesapla denenecek.
- İki adımlı doğrulama isteyen firmada mobil sohbetin nasıl açılacağı mobil ekranlardan önce karara bağlanacak.
- Bildirim sesi gerçek tarayıcıda, sekme 5 dakikadan uzun arkadayken denenmedi; yayından sonra denenecek.

**3. Sıra: destek sistemi** (kullanıcı isteği 2026-12-22)
1. Destek kaydı, otomatik atama, anlık yazışma, HQ'dan yönetilen otomatik mesajlar ve "/" ile seçilen şablon yanıtlar (yapıldı). Otomatik mesajlar konuya ya da mesai saatine göre ayrılmaz. Çözülen kaydın kendiliğinden kapanması ve HQ destek raporu da yapıldı (2026-12-24, rapor örnek veriyle gezildi; canlı oturumda denenmedi). Yardım yazıları HQ'dan yazılıyor (2026-12-25). Kalanlar: mobil. Liste en çok 500 kayıt getirir (önce devam edenler, sonra en yeniler); buna yaklaşınca sayfalanır.
2. HQ'nun firma paneline girip müdahale etmesi (yapıldı; kurallar karar dokümanı §18). Destek kaydından "Erişim iste" ve "Panele gir", bütün firmaların girişlerinin tek listesi de yapıldı (2026-12-24, örnek veriyle gezildi; canlı oturumda denenmedi).

**HQ Firmalar yol haritası** (2026-12-24; "karar" yazanlar başlamadan sorulur)
1. Firma listesi: hazır görünümler, sütunlar, süzgeçler, CSV (yapıldı 2026-12-24, örnek veriyle gezildi). Kalan: canlı oturumda denenmedi.
2. Kullanım ve sağlık: kullanım bölümü, 30 günlük grafik, modüller, paket sınırları, sağlık durumu, takılan işler (yapıldı 2026-12-24, örnek veriyle gezildi). Kalan: canlı oturumda denenmedi; giriş panel ve mobil diye ayrılmaz (oturum kaydı ayırmıyor); paket sınırları yalnızca gösterilir, sistem uygulamaz; sağlık listede her firma için istek anında hesaplanır, firma sayısı yüzleri geçince süresi ölçülür.
3. Müşteri takibi: HQ sorumlusu, ekip içi not, etiket, takip görevi, tek zaman çizelgesi, firmanın destek kayıtları (yapıldı 2026-12-24, örnek veriyle gezildi). Kalan: canlı oturumda denenmedi; görevin günü gelince e-posta ya da bildirim gitmez, Genel bakışta görünür. Otomatik sorumlu atama eklendi (2026-12-24): izinli kişi elle sıradan çıkarılamaz (rolü alınır), açılmadan önceki firmalar dağıtılmaz.
4. Abonelik ve ödeme: havale ödemesi, bitiş hatırlatması, 7 günlük ek süre ve kilit, ek modül (yapıldı 2026-12-24, örnek veriyle gezildi). Kart ödemeleri, ödeme sorunu ve iptal nedeni, dönem sonunda iptal ve geri alma eklendi (2026-12-24). Firmaya özel indirim kuponu eklendi (2026-12-24). Kalan: havale akışı canlı oturumda ve gerçek hatırlatma e-postasıyla denenmedi.
5. İletişim: firma sahibine şablonla e-posta ve geçmişi, otomatik ve elle kurulum hatırlatması, otomasyon kuralından firmaya e-posta (yapıldı 2026-12-25, örnek veriyle gezildi). Bütün ya da seçilen firmalara panel duyurusu, Yenilikler listesi ve önemli duyuru şeridi eklendi (2026-12-25, örnek veriyle gezildi). Kalan: duyuru canlı oturumda denenmedi; gerçek bir e-posta gelen kutusunda görülmedi. Buradaki şablonlar yalnızca firma sahibine giden metinlerdir; sistem e-postaları 5. Sıra 1. maddededir.
6. Toplu işlem ve hız: çoklu seçim (sorumlu, etiket, görev, e-posta, duyuru), ⌘K ile işlem ve anlık güncelleme (yapıldı 2026-12-25, örnek veriyle gezildi). Kalan:
   - **HQ'dan firma açma** yapıldı (2026-12-25, örnek veriyle gezildi). Kalan: gerçek davet e-postası ve kabul akışı canlıda denenmedi.
   - Toplu işlem ve anlık güncelleme canlı oturumda denenmedi. Toplu e-posta da firma sahibine giden diğer e-postalar gibi avukatın ticari ileti görüşünü bekler.
   - **Firma sahibine giden e-postalarda HTML tasarım** yapıldı (2026-12-25, örnek veriyle gezildi). Kalan: gerçek Gmail, Outlook ve Apple Mail'de görülmedi (HQ'da "Bana deneme gönder" ile bakılır); canlı oturumda denenmedi.
7. Güvenlik ve veri: panele girebilenler ve son girişleri, ikinci deneme uyarısı (aynı sahip, vergi numarası, web sitesi ya da ad), veri kopyası ve anonimleştirme takvimi (yapıldı 2026-12-25, örnek veriyle gezildi). Kalan: canlı oturumda denenmedi; uyarı yalnızca firma sayfasındadır, listede ve otomasyonda yok.
8. HQ otomasyon sistemi: kurallar, hazır kurallar, deneme sonucu ve çalışma geçmişi (yapıldı 2026-12-24, örnek veriyle gezildi). Firma sahibine e-posta adımı eklendi (2026-12-25). Kalan: canlı oturumda dene.

**4. Sıra: doğrula, koru ve satışa hazırlan**
- Yedek (sıra beklemez): 2026-12-25 denemesi 0 baytlık dosya bıraktı, yedek alınmadı. Son sağlam yedek 2026-12-14; 14 günlük sınır 2026-12-28'de dolar. `pnpm db:backup` yeniden çalıştırılıp dosya boyutu kontrol edilmeli, sonra geri yükleme denenmeli. Betik başarısız olunca boş dosyayı silmiyor.
- "Doğrulanmamış" listesini oturumlu panelde ve gerçek cihazda gez; bulunan hatalar küçük PR'larla düzelir.
- Tanıtım sitesi (2026-12-26, beş dil): fiyatlar ve paket içerikleri `apps/site/src/mk/data.js` ve `help.js` içinde sabit; HQ'da paket değişirse elle güncellenir. Telefon ekran görüntüleri yalnızca Türkçe (mobil çeviriyi bekliyor). Mobil uygulamanın mağazadan indirilebildiği doğrulanmadı.
- Hata izleme (Sentry): HQ, panel ve API'de açık; üç deneme hatası canlıda geldi, içinde IP ve kişisel veri yoktu (2026-12-23); IP'den çıkarılan şehir ve bölge de Sentry kuralıyla siliniyor, HQ'nun yeni kaydında doğrulandı; panel ve API kaydında bakılmadı. Kalan: ekran çizim hatalarının bağlantısı (`main.tsx`) tarayıcıda denenmedi; kaynak haritaları HQ ve panel için Sentry'ye yükleniyor (2026-12-25); gerçek bir hatada okunaklı yığın izi görülmedi; tanıtım sitesi izlenmiyor; hata kayıtlarının saklama süresi aydınlatma metninde yok, KVKK avukatına sorulacak.
- **"Belge üret" ve webhook adımları** yapıldı (2026-12-25). Canlıda gerçek adresle ve gerçek çalışanla denenmedi. Belgede maaş, IBAN, TCKN yazılamaz (maaş yazısı gerekirse ayrı karar). Webhook adresleri firma dışa aktarımına girmez.
- **Akışta "Bildirim gönder" adımı** yapıldı (2026-12-23). Kalan: adımda e-posta ve SMS yok; metne form değeri konamaz; canlı oturumda ve cihazda denenmedi.
- **Hesap silme** sunucuda, panelde ve sitede hazır (2026-12-23). Kalan: mobil ekran kodda var (`8fcc636`), cihazda denenmedi; Google Play "Data safety" formuna `motivera.app/hesap-silme` adresini yazmak (mağaza başvurusunda); canlıda gerçek hesapla denenmedi.
- **Firma sahipliği devri** panelde ve HQ'da hazır (2026-12-24). Kalan: canlıda gerçek iki hesapla denenmedi
- **Bildirim tercihleri** sunucuda ve panelde hazır (2026-12-24). Kalan: mobil ekran kodda var (`8fcc636`), cihazda denenmedi
- **Sade akış kurulumu ve talep formu** yapıldı (2026-12-23), örnek veriyle gezildi. Kalan: canlı oturumda görülmedi; dokunmatik telefonda akış tuvali denenmedi. Pencerelerin tamamına ikon eklendi, tek tek açılıp bakılmadı.
- HQ Genel bakış yapıldı (2026-12-23). Kalan: canlı oturumda görülmedi; gelir geçmişi ve grafik yok.
- **İkon ve illüstrasyon kuralı** (MASTER §7) HQ ve firma panelinin Genel bakış sayfaları ile Sistem izlemede uygulandı; ikon kısmı iki panelin bütün kartlarında tamamlandı (2026-12-23). Kalan: boş durumların bir kısmında illüstrasyon yok.
- Fotoğraflar (2026-12-25): canlıda denenmedi; HQ ekip fotoğrafı hesap silinirken kendiliğinden silinmiyor; HQ firma listesindeki satırlarda firma logosu yerine baş harf var.
- HQ Sistem izleme yapıldı (2026-12-23; müdahale düğmeleri 2026-12-25, canlıda denenmedi; API işi BFF adresinden doğrudan çağrılırsa denetim kaydı oluşmaz). Kalan: canlı oturumda görülmedi; sorun olunca kimseye haber gitmez (gönderim durduğunda uyarı kendi kuyruğumuzdan gidemez, dışarıdan bir servis gerekir); dışarıdan yalnızca API'nin `/health` adresi izleniyor (Sentry, 5 dk, 2026-12-25; ücretsiz hak bir izleyici), siteler izlenmiyor; başarısız e-posta ve push ekrandan yeniden gönderilir (2026-12-25, canlıda denenmedi); HQ iki adımlı doğrulama sıfırlama da eklendi, gerçek hesapla denenmedi. İzleyicinin uyarı e-postasının geldiği denenmedi.
- **Yeni panel görünümü** (nötr renkler, animate-ui kenar menüsü, üst çubukta profil ve canlı arama, büyük ekran ölçüsü) iki panelde yapıldı (2026-12-23). Menüde bekleyen iş sayıları ve firma menüsünde depolama kullanımı da eklendi. Kalan: canlı oturumda görülmedi; sayılar dakikada bir ve kişinin kendi işleminden sonra yenilenir, başkasının işlemiyle anında değişmez; yanıt bekleyen istisna soruları (Taleplerim) sayılmaz; paket adını yalnızca Firma Sahibi görür (aboneliği başkası okuyamaz).
- **Kart, tablo ve hareketli ikonlar** iki panelin tüm sayfalarında yenilendi (2026-12-23, örnek veriyle gezildi). Kalan: canlı oturumda görülmedi; sohbet, destek yazışması, organizasyon şeması ve giriş ekranları kendi düzenini korur, yalnızca ikonları değişti; animate-ui'de karşılığı olmayan 35 kadar ikon (metin düzenleyici, Ücret, Sağlık vb.) sabit kaldı.
- **Üst arama** talep, zimmet, evrak ve duyuruları da bulur (2026-12-24, örnek veriyle gezildi). Kalan: canlı oturumda görülmedi; sohbet mesajları ve başkalarının talepleri aranmaz. Personel listesi tarayıcıya yüklenip orada aranır; birkaç bin çalışanı olan firmada sunucuda aramaya geçilmeli.
- **Görev yorumu push'u** (2026-12-23): sunucu `data.taskId` gönderir. Mobil uygulama bunu okuyor. Kalan: duyuru, kutlama ve yorum push'u cihazda denenmedi.
- Çerez politikasında zimmet etiket boyutu (yerel depolama, `assets-dialogs.tsx`) yazmıyor; bir sonraki sürüme eklenmeli.
- Eğitim ve sertifika takibi yapıldı (2026-12-25): gerçek veriyle ve mobil cihazda denenmedi; eğitim adı ve süresi ekrandan değiştirilemiyor, silinemiyor; mobil "Eğitimlerim" ekranı kodda var, cihazda denenmedi.
- Çalışan anketi: çok soru, hedef kitle, zamanlama, tekrar, hatırlatma, dönem karşılaştırması ve aksiyonlar yapıldı (2026-12-27). Gerçek veriyle denenmedi; panel hakkı olmayan çalışan, mobil yeni ekranı yapana kadar yalnızca tek soruluk tavsiye anketini yanıtlayabilir. PDF ve CSV indirme tıklanmadı. Beş yanıt eşiği, gizlilik metni ve aksiyon sorumlusu alanı KVKK avukatına gösterilecek.
- Performans modülü (2026-12-25, kurallar ve ekran 2026-12-28): gerçek veriyle denenmedi; dönem silme, yetkinlik şablonu, pozisyonsuz çalışan, dönem sonradan katılanlar, kendiliğinden hatırlatma, ekip dağılımı uyarısı, PDF sonuç belgesi, webhook ve OKR/KPI hedef türü yok; mobil öz değerlendirme ekranı kodda var, cihazda denenmedi. Kimin neyi göreceği KVKK avukatına gösterilecek.
- Firma API yapıldı (2026-12-25): yalnızca okuma (personel, bölüm, kullanılan yıllık izin); canlı anahtarla denenmedi; hız sınırı tek sunucu belleğinde; geliştirici belgesi yalnızca panel kartındaki açıklama; Veri İşleme Sözleşmesi'ne etkisi KVKK avukatına sorulacak.
- Fiş okuma yapıldı (2026-12-25): yalnızca görüntü (PDF yok), gerçek fişlerle doğruluk ölçülmedi; ilk kullanımda yaklaşık 6 MB iner. e-Arşiv karekod okuma, alanları doğrulanamadığı için yapılmadı.
- Demo firma: HQ'da boş firmaya "Örnek veri yükle" düğmesi ve demo akışından hazır şablon ekleme yapıldı (2026-12-25); canlıda denenmedi. Ürün turu eklendi (hesap menüsü, "Paneli tanı"); örnek veriyle masaüstünde görüldü, dar ekranda denenmedi.
- **Polar canlıya geçiş:** `POLAR_SERVER=production` ayarlı; Başlangıç, Profesyonel ve Kurumsal canlı ürünleri açıldı (2026-12-25, karar dokümanı §15). Kalan: Polar'da "Submit for review" (tanıtım sitesi yayınlanmadan basılmaz), gerçek ödeme denemesi. Anahtar izinleri: `subscriptions:read`, `subscriptions:write`, `orders:read`, `payments:read`, `discounts:write`. Depolama kotaları (2/10/25 GB) Supabase ücretsiz planını aşar: ilk ücretli müşteriden önce plan yükseltilmeli. HQ paket listesi, modülünün yalnızca bir kısmı açık pakete de "Bütün modüller" yazıyor.

**Önerilen sıra ve büyüklük** (2026-12-25; numaralar "5. Sıra" maddeleridir)

| Sıra | İş | Madde | Büyüklük | Durum |
|---|---|---|---|---|
| 4 | Personel kartı: tarihli geçmiş, akışta özel alanlar, sertifika dosyası, onaylı IBAN değişikliği | 6 | 3 PR | Yapıldı (2026-12-25); tarihli geçmiş ve akışta özel alanlar önceden vardı |
| 5 | Anlık yenilenme, kurulum listesi ekleri, resmî tatil ekranı | 10, 11, 12 | 2 PR | Yapıldı (2026-12-25) |
| 6 | Disiplin süreci | 7 | 2 PR | Yapıldı (2026-12-25) |
| 7 | Hazır şablonlar ve HQ'dan yönetimi | 8 | 2 PR | Yapıldı (2026-12-25), kalanı madde 8'de |
| 8 | Uçtan uca testler, performans, güvenlik gözden geçirmesi | 13 | 2 PR | Kısmen (2026-12-25): yükleme küçültüldü, panel için uçtan uca testler eklendi |
| - | Çoklu dil, Spechy, yedek SMS | 15-17 | - | Ertelendi (2026-12-25), aşağıda |

**5. Sıra: kararı verilmiş, yapılmamış işler** (denetim 2026-12-25)
Karar dokümanında yazan ama kodda olmayan ya da yarım olan işler. Sıra öneridir; "karar" yazanlar başlamadan sorulur.
1. **Auth e-postalarının HQ metniyle gitmesi: Send Email Hook'u açmak** (§12; kullanıcının adımı). HQ ekranı, sürüm geçmişi ve BFF ucu yapıldı. Sıra bozulursa kayıt, davet ve şifre sıfırlama e-postaları gitmez:
   - Migration ve BFF canlıda olmalı.
   - Supabase, Authentication > Hooks > Send Email: tür HTTPS, adres `https://api.motivera.app/v1/hooks/send-email`; anahtar üretilip kopyalanır, form kaydedilmez (ya da hook kapalı bırakılır).
   - Anahtar Hostinger'da BFF'e `SEND_EMAIL_HOOK_SECRET` olarak eklenir, uygulama yeniden başlatılır (2026-12-25: canlı uç 401 dönüyor, yani anahtar tanımlı; Supabase'dekiyle aynı olduğu doğrulanmadı). HQ'daki "Bağlantı bekliyor" işareti kalkar.
   - Hook açılır; kayıt doğrulama ve şifre sıfırlama denenir. Sorun olursa hook kapatılır, e-postalar Supabase'den gitmeye devam eder; `SEND_EMAIL_HOOK_SECRET` de silinip BFF yeniden başlatılır, yoksa HQ bağlantıyı açık gösterir.
   - Anında push (2026-12-25): veritabanından uca çağrı canlıda 202 döndü. Telefona varış süresi ve 100'den fazla alıcılı duyurunun tek turda bitmesi gerçek gönderimde görülmedi.
2. **Güvenlik** (§16, §22.3):
   - Firma panelinde iki adımlı doğrulama (2026-12-25) gerçek bir hesap ve doğrulama uygulamasıyla denenmedi; örnek veriyle ve veritabanı testleriyle denendi.
   - Açık oturum listesi (2026-12-25) gerçek hesapla iki cihazdan denenmedi. Kapatılan cihazın erişim anahtarı süresi dolana kadar geçerli (Supabase ayarı okunmadı, varsayılan bir saat). Oturum süresi sınırı Supabase Pro ister.
   - HQ güvenlik ekranı (2026-12-25) canlıda gerçek engel ve uyarı e-postasıyla denenmedi. IP ve telefon engeli yalnızca BFF yollarını kapatır.
   - Bakımı yapılan geçici e-posta listesi (açık karar 11).
3. **Akış motorunun eksikleri** (§8.1, §8.2):
   - Başlatma (zamana, olaya bağlı ve elle) yapıldı 2026-12-25; canlıda gerçek akışla ve tarayıcıda görülerek denenmedi. Tarih listesinde doğum günü ve yıllık tekrar yok; elle başlatma yalnızca akış editöründen.
   - Süre dolunca role gönderme, aralıklı hatırlatma, olaya kadar bekleme (zimmet iadesi, evrak onayı), çalışmış akışı arşivleme ve çoklu seçim koşulu yapıldı (2026-12-25; canlıda denenmedi). Kalan: görev adımında aralıklı tekrar, ikinci süre aşımı davranışı, başka olaylar.
   - Onay kutusunda fotoğraf yalnızca kartı görebilen onaylayıcıda çıkar; talep geçmişinde yok. Başkası adına talep açılmayacak (karar 2026-12-25).
   - Görev ve bilgi isteme (2026-12-25): mobil görev ekranı kodda var, cihazda denenmedi; e-posta gitmez, yalnızca uygulama içi ve push; canlıda gerçek akışla denenmedi. Alt akış "Dene" içinde izlenmez.
4. **Avans modülünün kalanı** (§10): maaş avansı kaydı, ödeme ve taksit takibi yapıldı 2026-12-25. Kalanlar:
   - Acil durum avansı (2026-12-25): belge yükleme panelde Taleplerim'de ve mobil kodda var (mobil cihazda denenmedi); gerçek dosyayla tarayıcıda yükleme ve indirme denenmedi; avukat: rıza metni şablonu ve onaylanan avansın belgesi için saklama süresi (şu an kendiliğinden silinmiyor).
   - Acil avans belgeleri veritabanında durur (dosya başına en çok 5 MB). Ücretsiz planda veritabanı sınırı 500 MB, 2026-12-25'te 103 MB; büyürse dosya sınırı düşürülmeli, fotoğraf küçültülmeli ya da plan yükseltilmeli.
   - Var olan firmaların avans akışlarında onay süresi 48 saat olarak kalır; `P-13` yalnızca yeni kopyalanan şablonda okunur. "Finans" ayrı alıcı değil (`advances.manage` yetkilileri). `P-16` yalnızca talepten açılan avansta işler.
   - Var olan firmaların İK rolüne yeni avans yetkileri kendiliğinden eklenmez; eski şablondan kopyalanmış akışlar, onay adımında "Avans kaydı açılsın" açılmadan kayıt açmaz.
   - 2026-12-27: yeni Avanslar ekranı, taksit erteleme, kesinti dönemi ve kaynağı. Yalnızca sahte veriyle görüntülendi; canlıda denenmedi. Kısmi kesinti veritabanında hazır, ekranı yok (bordro kullanacak). Toplu banka ödemesi yok. Yeni taksit alanları firma veri kopyasında yok.
   - `advance_emergency.test.sql` "within the API time limit" (5 MB belge, 8 sn) `main` üzerinde de düşüyor; incelenmedi.
   - Avans ödeme belgesine mahsup/kesinti rızası cümlesi konmadı: metni avukat verecek (6098 md. 407).
   - Bordro kesintisi hesabı henüz yok. Kart sekmesi, avans raporu ve elle kapatma tarayıcıda gerçek veriyle denenmedi.
5. **Yönetmeliklerin çalışana açılması** (§7): sunucu ve panel yapıldı 2026-12-25; mobil ekran kodda var, cihazda denenmedi. Panele giren ama `policies.view` yetkisi olmayan kişi yönetmeliği panelde göremez, mobilde görür. Onaylamayana hatırlatma yok.
6. **Personel kartı** (§4, §6):
   - Görev geçmişi (2026-12-25) yapıldı; kartta tarayıcıda görülmedi. İleri tarihli transfer yok; çalışan kendi geçmişini göremez.
   - Özel alanlar akışta okunuyor (2026-12-25); kalan: akışta kullanılan listeden seçenek silinirse koşul sessizce tutmaz, tarayıcıda denenmedi. Dosya türünde özel alan ve sertifika dosyası yapıldı (2026-12-25; tarayıcıda denenmedi, firma verisi kopyasında dosyanın neye bağlı olduğu yazmıyor).
   - Çalışanın IBAN talebi yapıldı (2026-12-25; örnek veriyle gezildi, canlıda denenmedi, mobil ekran kodda var (`8fcc636`), cihazda denenmedi; yalnızca firma genelinde yetkili olanlara bildirim gider).
   - Hesaplanan alanlar (kıdem, yaş, açık avans, yıllık avans sayısı) kart özetinde (2026-12-25; tarayıcıda görülmedi).
7. **Disiplin süreci** (§10): yapıldı 2026-12-25 (örnek veriyle gezildi, canlıda denenmedi). Kalan: kanuni süreler ve tebliğin geçerliliği için avukat görüşü (süre koda yazılmadı, İK girer); çalışanın mobil savunma ekranı henüz yok; firma verisinin kopyasında dosyalar yok (yalnızca karttaki kayıtlar var). Yazılı savunma (2026-12-28): mobil ekranı `motivera-mobile` yapacak (sözleşme mobil dokümanda); gerçek telefondan yükleme denenmedi; silinen firmanın `discipline` deposundaki dosyaları diğer depolar gibi elle temizlenir; hesap silme ve veri kopyası savunma dosyalarını içermez.
8. **Hazır şablonlar** (§8.4, §18): genel talep ve zimmet iadesi akışları, HQ "Hazır şablonlar" ekranı (ad, açıklama, sıra, gizleme, sektör) ve sektöre göre departman önerisi yapıldı (2026-12-25; HQ ekranı örnek veriyle açıldı, firma tarafındaki öneri penceresi tarayıcıda denenmedi). Kalan: HQ yalnızca demo firmadaki akıştan yeni şablon ekler; var olan şablonun adımları ve yönetmelik metni düzenlenemiyor (migration ile); zimmet iadesi onayı zimmet kaydını kendiliğinden kapatmaz.
9. **HQ'dan firmalara sistem duyurusu ve değişiklik günlüğü** (§18): yapıldı 2026-12-25 (bkz. "HQ Firmalar" 5. madde).
10. **Anlık yenilenme** (§2): yapıldı 2026-12-25. Organizasyon, personel ve HQ firma listeleri zaten anlıktı; Onay kutusu ve Taleplerim yeni bildirim gelince yenilenir (canlıda denenmedi). Kalan: aynı onayı bekleyen başka bir yetkili karar verince, diğerinin listesi yenilenmeden değişmez.
11. **Kurulum listesi** (§14.2): işe giriş tarihi doğrulaması, çalışma takvimi ve ilk akış adımları eklendi (2026-12-25, canlıda görülmedi). Listeyi bitirmiş firmalarda yeni adımlar yeniden görünür; "kurulum yarım" hatırlatma otomasyonu onları da sayar. Sektöre göre departman önerisi §8.4 şablonlarıyla birlikte ele alınır.
12. **Resmi tatiller** (§2): HQ'da "Resmi tatiller" ekranı yapıldı (2026-12-25, canlıda görülmedi). Kalan (kullanıcı): 2028 ve sonrasının günleri resmî duyurudan girilecek; yalnızca 2026 ve 2027 yüklü.
13. **Kalite** (§22.4): panelin ilk yüklemesi küçültüldü (ana paket sıkıştırılmış 741 KB yerine 530 KB, 2026-12-25); bu gruptaki yeni tablo ve fonksiyonlar firma ayrımı testleriyle gözden geçirildi. Panelin giriş, kayıt formu denetimi ve onay akışı için uçtan uca testler eklendi (`pnpm test:e2e`, sahte sunucuyla). HQ girişi ve şablon ekleme de eklendi. Kalan: kaydın tamamı ve gerçek sunucuyla uçtan uca testler; RLS testlerinin yerel ortama taşınması; desteklenen tarayıcı listesi; performans hedefleri; pilot öncesi bütün sistem için bağımsız güvenlik gözden geçirmesi.
14. **Veri ihlali prosedürü** (§22.2): yazıldı 2026-12-25 (`docs/veri-ihlali-proseduru.md`, HQ şablonu "Veri ihlali bildirimi"). Kalan: avukat onayı; yedek ve teknik sorumlunun yazılı görevlendirilmesi (kullanıcı); bir kez tatbikat.
15. **Çoklu dil altyapısı** (§2): ilk yabancı müşteriye kadar ertelendi (karar 2026-12-25). Metinler doğrudan Türkçe yazılır.
16. **Spechy sesli destek hattı** (§18, §19): bekliyor, teklif gelmedi ve anlaşma yok (2026-12-25).
17. **Yedek SMS sağlayıcısı** (açık karar 9): şimdilik yapılmayacak, gerekirse açılır (2026-12-25). Bağlantı noktası hazır.
18. **Bildirim matrisi** (§12): firmanın hangi olayın hangi kanaldan gideceğini seçmesi yapılmadı (karar). Sessiz saatler yapıldı 2026-12-25; canlıda bir gece gözlenmedi.

**Paketlerde kalanlar** (modüle göre paket ve HQ düzenleyicisi yapıldı 2026-12-23)
- Kotalar (depolama, SMS, akış sayısı) fiyat kartında görünür; aşım engellenmez, sahibe ve HQ'ya uyarı gider (karar 2026-12-25).
- "Teklif alın" türünde, fiyatsız paket yok.
- HQ düzenleyicisi canlıda oturumlu denenmedi; ilk paket değişikliğinde firma menüsünün anında değiştiğine bakılacak.

**Dış cevap bekleyenler** (cevap gelince sıraya girer)
- KVKK avukatı: saklama süreleri ve süresi dolanı anonimleştiren görev, özel nitelikli veri yeniden rızası, aydınlatma metni, raporlu izin, dosya eklerinin saklanması.
- Ticari kararlar: paket isimleri ve fiyatlar (açık karar 3), Hostinger planı (açık karar 6), SLA.
- Resmî işler: ETBİS ve İYS kayıtları, yurt dışı aktarım sözleşmeleri.
- Mobil ekibe bırakılanların güncel listesi `docs/mobile/README.md` başındadır ("Mobil ekip için yapılacaklar").

**Sonra: Faz 7 (başlamadı)**
Logo/Mikro API, PDKS ve vardiya, motivasyon modülü, yapay zeka destekli akış kurma, white-label.

## Canlı test (25-26 Aralık, "Motivera Test A.Ş.")

Denenen: izin (ret, onay, bakiye), onay zinciri (ikinci hesap), duyuru, anket, zimmet, süreç başlatma, destek talebi ve HQ yanıtı, avans ve masraf talebi açma, sohbette mesaj gönderme, Excel aktarımı (kendi hazırladığımız dosyayla; "Şablonu indir" denenmedi), personel ekleme ve hesap açma, eğitim tanımı ve katılım, disiplin tutanağı, performans dönemi açma, evrak yayınlama ve okuma onayı, departman ekleme, seyahat avansı onayı, masraf reddi, maaş avansı (otomatik onay, ödeme listesine düşme); panel ve HQ sayfaları açılıyor.

- **Personel okuma ölçeği:** firma genelinde `employees.view` yetkisi olan için düzeltildi (500 kartta 522 ms → 13 ms). Kapsamlı rol (ekip, departman vb.) ve düz çalışan hâlâ satır başı kontrolden geçiyor; büyük firmadan önce ölçülmeli. Diğer tabloların politikaları ölçülmedi.
- **Maaş avansı ücret anahtarı kapalıyken:** akış uyarısız yayınlanıyor; hata ancak çalışan talebi gönderirken çıkıyor. Yayınlarken uyarılmalı.
- **Canlı veriye bağlı veritabanı testleri (2026-12-26):** `demo_firms` (4, 9), `in_app_notifications` (12), `org_structure` (20, 23) canlıdaki satırları da saydığı için kalıyor; `advance_leave_gaps` (11) ödenmemiş canlı avans varsa kalıyor. Testler yalnız kendi kiracısını sayacak şekilde düzeltilmeli.
- **Evrak ilk yayın denemesi (2026-12-26):** onaydan 10+ saniye sonra editör kaydedilmemiş olarak açık kaldı, kayıt oluşmamıştı; ikinci deneme çalıştı. Hata metni görülmedi, tekrarlanırsa incelenecek.
- **Ara sıra genel yavaşlama:** 25 Aralık 20:52–20:55 (UTC) arasında tüm API istekleri 2–15 saniye sürdü, sonra düzeldi. Nedeni bulunamadı; Pro plana geçince Supabase işlemci/bellek grafiklerinden izlenmeli.
- **26 Aralık ek denemeler:** avans ödeme ve nakitle kapatma, ikinci maaş avansının kurala takılıp reddi, disiplin (savunma, karar, tebliğ), performans (hedef, görüş veren, puan), PDF evrak, departman taşıma ve geri alma çalıştı. PDF yükleme kutusu küçük dosyada "0,0 MB" yazıyor.
- **Denenmedi:** mobil, masraf onayı (talep açık, ikinci hesap onaylayacak), maaş avansının yönetici onaylı kolu, avansın maaştan kesilmesi, performans kalibrasyonu ve sonuç paylaşımı, sohbette karşı tarafın görmesi ve dosya, ödeme.

## Karar veya dış cevap bekleyenler

- **GİB e-Beyan entegrasyon başvurusu (2026-12-28):** Cera'nın e-beyanname gönderme yetkisi, müşteri adına gönderim yetkilendirmesi, MUHSGK'nın canlıda açık olup olmadığı ve sabit IP'li sunucu netleşecek (`docs/bordro-yol-haritasi.md` §6).
- **Yasal metinlerin avukat onayı (2026-12-22):** Sürüm 2.3 (12 sayfa) ve firma şablonları hukuk danışmanı gözden geçirmeden nihai değildir. Sorulacaklar: (1) yurt dışı aktarım dayanağı ve standart sözleşme bildiriminin kimde olduğu, (2) mesafeli satışta Polar satıcı, Motivera hizmet sağlayıcı kurgusu ve tüketici istisnaları, (3) çalışanın mobilde aydınlatma metnini "kabul etmesi" yerine okundu kaydı mı tutulmalı, (4) özel nitelikli veride açık rıza yerine m.6/3 istihdam bendi, (5) VERBİS yükümlülüğü (eşikler yalnızca ikincil kaynaktan görüldü), (6) saklama süreleri, (7) `/guvenlik` 6. bölümdeki iyi niyetli araştırma beyanı, (8) 5651 sayılı Kanun bakımından Motivera'nın konumu, (9) telefon görüşmesi verisinin saklama süresi; Spechy'nin sağlayıcı olarak yazılışı (kendi metinleri verinin yurt içinde kaldığını ve yurt dışında işlenebileceğini birlikte söylüyor); çağrı kaydı alınacaksa aydınlatma ve rıza.
- **Spechy (2026-12-28):** Entegrasyon yapılacak (HQ destek hattı ve firmaları arama). Görüşmeler kaydedilecek (2026-12-28, metin 2.3'te): kayıt açılmadan önce Spechy'de arama başı anonsu kurulmalı; saklama süresi belirlenmeli. Giden satış aramaları için İYS/6563 görüşü alınacak. Spechy ile veri işleme sözleşmesi imzalanmalı.
- **Destek erişiminde açık kalanlar (2026-12-28):** Destek oturumu yalnızca ücret, sağlık, disiplin (savunma dosyaları dahil), kişisel bilgi ve personel belgelerini, yeni personel ve davet işlemlerini kapatıyor. Performans hedef, puan ve yorumları (`performance.manage`), anket sonuç ve yorumları (`surveys.manage`), isimli oylamada kimin neyi seçtiği (`announcements.manage`) açık. Sohbet üyeliğe bağlı olduğu için görünmez. Kapatılıp kapatılmayacağı karar bekliyor.
- **ETBİS kaydı ve İYS:** ETBİS kaydının gerekip gerekmediği ve yapılıp yapılmadığı bilinmiyor. Ticari ileti göndermeden önce İYS kaydı ve onayların aktarımı gerekir; şu an ticari ileti gönderimi yok. Firma sahibine HQ'dan hizmet e-postası gider (2026-12-25); "bir süredir giriş yapılmadı" gibi metinlerin hizmet iletisi sayılıp sayılmadığı avukata sorulacak. HQ'nun firma daveti de (2026-12-25) kayıtlı olmayan birine ücretsiz deneme önerir; ticari ileti sayılıp sayılmayacağı aynı görüşte sorulacak.
- **Havale: canlıya açmadan önce (2026-12-28):** HQ'da banka hesabı açılmadan önce Mesafeli Satış Sözleşmesi ve ön bilgilendirmenin havale hali (satıcı ve faturayı kesen Motivera) yayımlanmalı. Metin canlıda (sürüm 2.2, beş dil; site, panel, BFF ve HQ yayınlandı, 2026-12-28). Açmadan önce: reddedilen ödemenin iadesi onaylanacak; iki seçim hukuk danışmanına gösterilecek. Sözleşmenin para hesaba ulaşınca kurulması onaylandı (2026-12-28). Hesap açmak havaleyi açan tek anahtar.
- **Havale akışı (2026-12-29):** Canlıda test firmasıyla bildirim, onay, geri alma ve iade kaydı açıp iptal etme denendi. Fatura yükleme ve indirme, ret, iade onayı ve "gönderildi" canlıda denenmedi.
- **Havale: saklama süresi:** Dekont, gönderen adı, fatura bilgisi, TCKN ve fatura dosyasının saklama süresi muhasebeci ve hukuk danışmanına sorulacak. Firma verisinin kopyasında bu kayıtlar yok.
- **Havale iadeleri (2026-12-28):** Canlıda gerçek oturumla ve e-postayla denenmedi; yalnızca liste örnek veriyle ekranda görüldü, pencereler görülmedi. İade notu 300 karakterdir; nota IBAN ya da kişi bilgisi yazılmamalı. Liste son 200 kaydı gösterir.
- **HQ Ödemeler: Genel bakış ve Tahsilatlar (2026-12-29):** Yalnızca örnek veriyle ekranda görüldü, gerçek HQ oturumu ve gerçek Polar yanıtıyla denenmedi. Kart ödemeleri en yeni 100 siparişle sınırlı (ay içinde daha fazla olursa toplam eksik kalır). Havale toplamından gönderilen iadeler düşülmüyor. Liste son 200 havaleyi gösterir.
- **Ekstre eşleştirme (2026-12-29):** Gerçek banka dosyasıyla denenmedi (uydurma CSV ile bakıldı). Başlıklar tanınmazsa sütunlar elle seçilir. Aynı günün aynı tutarlı satırları iki ayrı dosyaya bölünmüşse tekrar sayılmaz. Liste son 200 satırı gösterir; Kaldırılan satırı kimin kaldırdığı tutulmaz. Otomatik banka bağlantısı yok (bankayla sözleşme gerekir).
- **IBAN ikinci onayı (2026-12-29):** Canlıda gerçek hesapla denenmedi. Onay e-postası gerçek gönderimle denenmedi.
- **Muhasebe dökümü (2026-12-29):** Canlıda tek havale satırıyla denendi; kart satışı, iade ve ekstreden gelen giriş satırı gerçek veriyle görülmedi. Sütunlar muhasebeciye onaylatılacak. Kart iadesi Polar'daki iade tarihine, kart satışı siparişin açıldığı tarihe yazılır (ödeme sonraki aya kalırsa o ayda görünmez). Mükerrer ve reddedilen transferin girişi yalnız banka ekstresi yüklendiyse yazılır. Bildirimsiz gelen para ve geri alınmış ödemesi olan siparişin fazlası dökümde yoktur.
- **Havale: küçük işler:** Banka kodları TCMB listesiyle doğrulanacak; 3 iş günü hesabı resmi tatil tablosuna dayanır, tablo girilmeyen yılda tatil iş günü sayılır.
- **SLA:** Erişilebilirlik oranı, destek saatleri ve tazminat ticari karardır; verilmeden SLA metni yazılmayacak.
- **Özel nitelikli veri rızası:** Yeni bir rıza metninin yeniden rıza gerektirip gerektirmediği KVKK avukatına sorulacak. Cevap gelene kadar arka uçta rıza davranışı değişmez.
- **Duyuru okundu kayıtlarının saklama süresi:** Kimin ne zaman okuduğu kişisel veridir; süre hukuki karardır. Karar dokümanı §20 saklama listesine girecek.
- **Kutlama bildirimlerinin saklaması:** Şimdilik diğer bildirimlerle aynı (90 gün); KVKK değerlendirmesine girdi olarak verilecek. Doğum tarihi yalnızca gün ve ay olarak kullanılıyor.
- **Aydınlatma metni:** Duyuru okundu kayıtları, otomatik kutlamalar ve tebrikler 2.3 ile personel aydınlatma şablonuna eklendi (2026-12-28). Kalan: avukat onayı. Metnini daha önce yayınlayan firma kendisi güncellemeli.
- **Ekip içi sohbet ve KVKK:** Sohbet 2.3 ile şablona eklendi. Kalan: firmaya önerilecek saklama süresi KVKK avukatına sorulacak.
- **Destek kayıtları ve KVKK:** Destek kayıtlarının (yazışma, dosya, değerlendirme) saklama süresi belirlenmedi; süre verilene kadar firma anonimleştirilince silinir. Aydınlatma metnine ve Veri İşleme Sözleşmesi'ne nasıl yazılacağı KVKK avukatına sorulacak.
- **Push'ta isim:** Kutlama push metni isim içermiyor (kişisel veri kuralı). İsim istenirse ayrı karar gerekir.
- **Raporlu izin:** Sağlık verisi olduğu için rapor belgesi şifreli ve alan yetkisine bağlı olmalı; açık rıza ve KVKK kararı bekliyor.

## İlk müşteri verisinden önce (metinlerin verdiği sözler)
- **Firma verisinin kopyası, denenmeyen:** Gerçek oturumla canlı indirme (Firma Sahibi, şifre ve Turnstile ile) denenmedi. ZIP tarayıcı belleğinde oluşur; bir firmanın dosyaları 1 GB'a yaklaşırsa sunucu görevine taşınmalı.
- **Denetim ekranları:** HQ (`/firmalar/{id}/denetim` ve HQ'nun kendi kayıtları `/denetim`) ve firma paneli (`/{firma}/denetim`) yapıldı; üçünde de CSV var. Firma paneli oturumlu görüldü; HQ ekranları ve CSV indirme oturumlu denenmedi. Kalan: denetim kaydının saklama süresi.
- **Anonimleştirme, eski kayıtlar:** Anonimleştirme eski veritabanı yedeklerindeki ad ve iletişim bilgisini silmez (şifreli alanlar anahtar silindiği için açılamaz); 14 günü geçen yedekler silinmeli. Durum geçmişindeki eski HQ gerekçeleri de serbest metin olarak kalır.
- **Anonimleştirme, denenmeyen:** Storage API ile gerçek dosya silme ve HQ düğmesi canlıda denenmedi (canlıda "Anonimleştirmeye hazır" firma yok).
- **Ayrılan personelin anonimleştirilmesi:** Süresi dolanlar Firma profili sayfasında listelenir, sahip onaylayınca anonimleştirilir (2026-12-25). Tarayıcıda ve canlıda denenmedi; gerçek dosya silme Storage API ile denenmedi.
- **Yedek:** Otomatik yedek yok, son sağlam elle yedek 2026-12-14 tarihli. Düzenli yedek, 14 günü geçen yedeğin silinmesi ve geri yükleme denemesi gerekli.
- **Yurt dışı aktarım:** Supabase, Hostinger, Resend, Cloudflare, Expo, Sentry ve Polar için sözleşme ve KVKK m.9 dayanağı belgelenmeli.
- **Content-Security-Policy:** (canlıda 2026-12-25: başlıklar geliyor, açık oturumda panel ve HQ açılıyor) Panel ve HQ'da betikler yalnızca kendi adresimizden ve Turnstile'dan çalışır (`apps/{hq,panel}/public/.htaccess`). Dağıtımdan sonra canlıda bakılacak: başlığın geldiği, giriş, Excel içe aktarma ve Polar ödeme penceresi. Kalan: tanıtım sitesi (Next.js satır içi betik üretir, nonce ister) ve bağlantı/çerçeve adreslerinin sınırlanması. 2026-12-26: canlıda Excel içe aktarma ve fiş yükleme çalıştı.
- **`security.txt`** 2027-12-01'de sona erer, tarih yenilenmeli; ilk dağıtımdan sonra canlı adreste açıldığı kontrol edilmeli.

## İzin

- Devamsızlık raporu ve CSV'si (`absence_report`) geliş/çıkış saatini ve süreyi henüz göstermiyor (firma verisi kopyasında var).
- İzin takvimindeki tek bir talebi açan ekran yok; yan panelde onay bekleyen izin yalnızca Onay kutusu'na, kişi karta bağlanır.
- Raporlu izin (KVKK kararı bekliyor). Koruyucu aile izni şablonu yok. Engelli çocuk izninde yıllık toplam denetlenmez, sınır tek talep içindir.
- Analık izni uzatması ayrı taleptir; onaylı talep değiştirilmez.
- Analık, evlat edinme ve engelli çocuk izni türlerinin yöneticiye ve izin yetkililerine görünmesi, aydınlatma metnine eklenmesi KVKK avukatına sorulacak.
- Saatlik mazeret ve analık izni gerçek oturumla denenmedi. Ay sonunu aşan kişisel mazeretin tamamı başladığı aya yazılır.
- Ücretsiz izinde ücret kesintisi hesaplanmıyor ve bordroya aktarılmıyor (bordro dışa aktarma fazı).
- Şablonları daha önce kopyalayan firmalar "aynı tarihlerde başka talep yok" kuralından yoksun (şablon sonradan güncellendi). Mevcut akışlara kural eklemek için bir yardımcı ya da duyuru gerekir.
- İzin yönetmeliği parametresi değişince geçmiş hakediş yeniden hesaplanır (hakediş saklanmıyor). Firmalar geçmiş görmek isterse hakediş satırları saklanmalı.
- İzin yetkisi olmayan personel için ekip/arkadaş takvimi yok.
- Mazeret izni gün sayıları örnek değerdir; firma kendi mevzuatını kontrol etmeli (şablonda not var).

## Duyuru
- Yeni duyuru ekranı (2026-12-27): canlı veriyle denenmedi (sahte veriyle okuma ekranı 390 pikselde bakıldı); anket ve eğitim bağlantısı kaydı değil liste sayfasını açar; CSV ve PDF indirme tıklanmadı. Alıcı tarafındaki yönetmelik penceresi panelde yalnızca duyurudan açılır, ayrı bir yönetmelik okuma sayfası yok.
- Diğer dosya seçme alanları hâlâ eski görünümde; `FileDrop` bileşenine geçirilecek (ayrı PR).
- Duyuru ekleri (2026-12-27, en çok 5 dosya). Yüklemede tür ve makro denetimi tarayıcıda yapılır (2026-12-25); virüs taraması yok, API ile doğrudan yükleme denetimi atlar; saklama duyuruyla aynı.
- Ekip seçimi kişi listesine kısayol olarak eklendi: kaydederken o anki üyeler yazılır, sonradan ekibe giren alıcı olmaz.
- Anket: çok soruluk mobil ekranı mobil ekipte (mobil dokümanda yazılı). Panelde gerçek oturumla denenmedi. Firma verisi kopyasında anket ve oylar yok. İsimli oylama firmanın aydınlatma metnine eklenmeli mi, KVKK avukatına sorulacak.
- Push'ta kapak görseli (herkese açık bir JPG adresi gerekir).
- Duyuru listesinde `summary` (önizleme) panelde kullanılmıyor; mobil kullanıyor.
- Lokasyon seçimi ve "Okumayana otomatik hatırlat" oturumlu panelde denenmedi.

## Doğrulanmamış (tarayıcıda ya da cihazda denenmedi)

- Para, IBAN ve telefon giriş biçimi (2026-12-28): sahte veriyle tarayıcı testinde havale tutarı ve IBAN denendi; maaş, masraf, avans, paket fiyatı, yönetmelik ve akış tutar alanları ile bayraklı telefon gösterimi gözle bakılmadı. Excel ile içe aktarımda sayı alanları `45.000` yazımını 45 okur (personel kartında para alanı yok).- Veritabanı testleri (2026-12-28): 182 dosyanın 176'sı canlıda geçiyor. `advance_emergency`, `celebrations`, `demo_firms`, `in_app_notifications`, `istanbul_timezone`, `push_preferences` yeni migration olmadan da kalıyor; canlı veriye ya da eski beklentiye bağlı görünüyor, tek tek düzeltilecek.
- HQ "Ödemeler" sayfası (2026-12-28) örnek veriyle masaüstü, telefon ve koyu temada bakıldı. Canlıda bakılacak: hesap ekleme, onay ve ret e-postaları, dekont açma, fatura yükleme ve ekli e-posta.
- Profil ekranının yeni düzeni ve panel/HQ özet grafikleri (2026-12-26): örnek veriyle bakıldı, gerçek oturumda denenmedi. İzin grafiği günleri iznin başladığı aya yazar.
- Yönetmelik anahtarları ve "Profilim" fotoğraf düğmesi (2026-12-25) örnek veriyle görüldü. Canlı oturumda bakılacak: anahtarı kaydetme, onay listesi, fotoğraf yükleme ve kaldırma, "Kim okudu" raporunda "Sonradan katıldı"; `policy_published` push'u cihazda.
- Personel ekleme adımları ve aramalı listeler (2026-12-25) örnek veriyle gezildi. Canlıda bakılacak: ilk yenilemede listelerin dolması (HQ "Sistem izleme": yaklaşık 51.000 adres, 223 üniversite), YÖK'ün sunucumuzdan gelen isteği kabul etmesi (etmezse okul adı elle yazılır, HQ uyarır), gerçek oturumla personel ekleme.
- Personel kartının yeni sayfası (2026-12-25: Özet sekmesi, önce okunan bölümler) örnek veriyle gezildi. Canlı oturumda bakılacak: Özet'teki gerçek izin, zimmet, süreç ve belge bilgisi; kısıtlı yetkili bir kullanıcıda gizli kalan parçalar; bölüm düzenleyip kaydetme.
- Destek erişimi canlıda uçtan uca denendi (2026-12-23): açma, HQ'dan yeni sekmede giriş, değişiklik ve kaydı, firmadaki bildirim, kapatınca oturumun anında bitmesi. Kalan: `support_session` push'u cihazda; kaydetme çubuğunun destek çubuğunun üstünde durması (düzeltildi, canlı oturumda görülmedi).
- Ortak giriş ve kayıt yalnızca örnek oturumla yerel önizlemede görüldü. Canlıda denenecek: gerçek hesapla giriş, şifre sıfırlama e-postasındaki bağlantının `panel.motivera.app/sifre-yenile` adresine gitmesi, kayıt ve doğrulama e-postası.
- Masraf: gerçek oturumla çok satırlı ve dövizli talep, onay ekranı, fişi açma. Departman bütçesini kaydetme ve aşan talebin onay ekranı.
- Yasal metinler sayfası canlı oturumda açıldı; yayınlama ve sürüm geçmişi denenmedi.
- Abonelik sayfası canlı oturumda açıldı; sözleşme onayı gerçek Polar ödeme oturumuyla denenmedi.
- Kişi sayısı kuralı (en az personel sayısı, kendiliğinden artış, yenilemede azalma) Abonelik sayfasında ve yeni personel formunda örnek veriyle gezildi. Excel aktarımındaki ve ayrılanı geri alma formundaki not ile HQ havale penceresindeki alt sınır ekranda görülmedi; gerçek Polar aboneliğiyle denenmedi. İlk gerçek abonelikte bakılacak: ödeme formunda alt sınır, aylıkta farkın sonraki faturaya, yıllıkta karta yansıması, azaltmanın yenilemede başlaması.
- İndirim kuponu örnek veriyle gezildi; gerçek Polar kuponu ve aboneliğiyle denenmedi. İlk gerçek kullanımda bakılacak: ödeme formundaki indirimli tutar, süren aboneliğe sonradan verilen tek ödemelik ve süreli kuponun sonraki dönem ödemesinde ve doğru sayıda ayda düşüldüğü, arada çalışan sayısı artarsa çıkan ara faturanın tek ödemelik kuponu tüketmediği.
- HQ'da kart ödemeleri ve dönem sonunda iptal örnek veriyle gezildi; gerçek bir Polar aboneliğiyle denenmedi (canlıda kart aboneliği yok).
- Oturumlu panelde: duyuru kaydetme ve yayınlama, "Zamanla" penceresi ve "Hatırlat", dolu izin takvimi, acil durum kişisini kaydetme. Duyuru penceresi, "Otomatik kutlamalar" kartı, boş izin takvimi ve akış şablonu seçicisi canlıda görüldü.
- Yenilenen zimmet ekranı (2026-12-27) yalnızca örnek veriyle ve testlerle denendi; canlı oturumda bakılacak. Toplu eklemede garanti bitişi sütunu yok.
- Zimmet sayfası canlıda yalnızca boş görüldü. Kalan: kalem ekleme, zimmetleme, tutanağı Belgeler'e kaydetme ve çalışan kartı Zimmet sekmesi oturumlu panelde; etiketler gerçek etiket yazıcısında; `asset_assigned` push'u cihazda.
- Evrak sayfası canlıda yalnızca boş görüldü. Kalan: yükleme, sürüm, rapor, onay ve PDF açma oturumlu panelde; `document_ack` push'u cihazda.
- Evrak ve yönetmelik görüntüleyici (2026-12-27): sahte verilerle denendi; canlıda gerçek PDF ile sayfa içi okuma, indirme, telefonda "Yeni sekmede aç" ve elle hatırlatma push'u denenecek. 30 günlük karşılaştırma bugünkü hedef kitleyi sayar; geçmişteki bölüm ya da hedef değişikliğini bilmez.
- Özet ekranı canlıda tek çalışanlı firmayla görüldü; dolu veriyle görülmedi. Geçmiş/trend ve bölüm kırılımı yok.
- Firma profili ve HQ firma sayfası canlı oturumda açıldı. Kaydetme destek oturumunda denendi. Kalan: adres değişikliği, açık ikinci sekmenin yeni adrese geçmesi, eski e-posta bağlantısı.
- Ekip içi sohbette canlıda mesaj gönderildi (2026-12-26). Karşı tarafta denenecek: anlık mesaj ve okundu bilgisi, dosya yükleme ve indirme, "yazıyor" göstergesi, bağlantı kopup gelince eksik mesajların tamamlanması, gece silme görevi.
- Destek kayıtları canlıda denendi (2026-12-23): kayıt açma, otomatik mesajlar, otomatik atama, "/" ile şablon yanıt, iki yönlü anlık mesaj, "yazıyor" ve okundu bilgisi, iç notun firmada görünmemesi, çözüldü işaretleme; `support_assigned` e-postası gönderildi. Kalan: HQ'da otomatik mesaj ve şablon düzenleme, dosya yükleme ve indirme, kilitli firmada kayıt açma, `support_message` ve `support_reply` e-postaları (mesaj bir süre okunmayınca gider).
- Raporlar sayfasının önizlemesi canlıda görüldü. Kalan: CSV indirme, Excel'de açılış, kayıtlı rapor; `report_ready` e-postası ve push'u gerçek gönderimde.
- Raporlar kalanları: bordro dışa aktarma (bordro programı bilgisi bekleniyor), 2000 satırı aşan firmada filtre yalnızca gelen satırlarda arar, devamsızlık yalnızca elle işlenen kayıttan raporlanır (puantaj ya da giriş-çıkış verisi yok; tarayıcıda denenmedi).
- Süreçler sayfası canlıda açıldı, görev yoktu. Kalan: listeleri düzenleme, başlatma, görev işaretleme, görev ekleme/devretme/silme, kendiliğinden başlatma anahtarı, görev yorumları ve kart sekmesi oturumlu panelde; `checklist_task`, `checklist_overdue` ve `checklist_comment` push'u cihazda.
- Gerçek cihazda: zamanlı yayın push'u, hatırlatma push'u, kutlama push'u ve avatarları, `announcementId` ile açılış.
- Talebi geri çekme ve tebrik: gerçek iki kişinin aynı anda işlem yapması (onay ile geri çekme) ve `request_withdrawn`, `congratulation` push'ları cihazda denenmedi; sıralı durumlar testlidir.
- Şifre değiştirme: kişinin kendi oturumuyla değişim canlı Auth'ta oturumu açık bırakıyor mu, projede "yakın zamanda giriş" şartı açık mı (mobil ekip doğrulayacak; yanıtta `sessionEnded` yedek yolu gösterir).
- Expo teslim makbuzları (push'un cihaza gerçekten ulaştığı) izlenmiyor.

- **Organizasyon birimleri ve yeni ekran** (2026-12-27): ekran yazıldı, gerçek oturumda ve gerçek fareyle sürükleyerek denenmedi. Eski ekrandan taşınmayanlar: eski `teams` kayıtları düzenlenemez (yerine ekip birimi), görevler arası "kime bağlı" bağlantısı düzenlenemez (birim yöneticisi onayı kapalı firmada yeni göreve üst görev verilemez). Şema PDF'i düz liste, firma belge tasarımını kullanmıyor. Kalan: raporlar ve akış düzenleyicideki seçiciler aynı adlı birimleri ayırmıyor; `import_org_structure` sunucu tarafında aynı adlı birimi reddetmiyor (yalnızca ekran reddediyor); duyuru hedefi, rol kapsamı ve bütçe alt birimleri kapsamıyor (kullanıcı kararı bekliyor); `department_services` veri dışa aktarmada yok; silinen birime yapılmış duyuru ve evrak hedefleri geri alınca dönmez; birim yöneticisi zinciri büyük firmada ölçülmedi.
- **HQ Mobil uygulama sayfası** (2026-12-25) örnek veriyle gezildi. Anahtarlar girildi ve gerçek uzaktan güncelleme bildirimi canlıda kaydedildi (2026-12-25). Kalan: gerçek EAS BUILD ve SUBMIT olayı henüz gelmedi; "Mağazada yayında" düğmesi canlıda denenmedi. Günlük istek toplamları silinmez (kişisel veri yok, satır sayısı küçük).

## Raporlar sayfası (2026-12-27)

- Kapsamlı (bölüm, lokasyon) yetkisi olan kişinin zamanlanmış rapor e-postası gönderilmez: zamanlayıcı firma genelinde yetki arar.
- Canlıda denenecek: Excel ve PDF dosyasının açılması, hatırlatma bağlantısından kayıtlı raporu açma, 26 raporun gerçek firmada açılması.
- Eğitim raporunda atama, devam durumu ve puan yok: bu veri tutulmuyor. İstenirse eğitim atama modülü gerekir.
- Personel listesinde Lokasyon, yıllık izin bakiyelerinde Yönetici sütunu yok.
- `report_exports` firma verisinin kopyasına girmiyor; saklama süresi KVKK kararına bağlı.

## Veritabanı ve arka uç
- `employee_personal` ilişkisini nesne yapmak için `unique (employee_id, tenant_id)` eklenebilir; mobilin `448e9a2` sürümü (dizi ve nesneyi ikisini de okur) yayınlandıktan sonra.
- Advisors: "sızan parola koruması" Supabase panelinden açılmalı (kullanıcı yapar); 25 `authenticated_security_definer_function_executable` uyarısı bilinen taban çizgisi.
- Canlı veritabanında yerel yedek ve otomatik yedek yok (ücretsiz plan); manuel `pnpm db:backup`.

## Mobil sohbete devredilenler (ayrı depo: `motivera-mobile`)
Not (2026-12-25, depo okunarak): aşağıdakilerin ve mobil ekibe bırakılan ekranların çoğu `motivera-mobile` kodunda var; cihazda denendiği doğrulanmadı. Destek kayıtları yalnızca web paneli ve HQ içindir (mobil doküman), mobilde ekranı istenmiyor.
- Duyuru metnini Markdown alt kümesi olarak çizmek; tür ikonlarını ve kapakları paketlemek; liste satırında `summary` kullanmak.
- "Bugün" kutlama bölümü (`celebrations`) ve kutlama bildirimi; `announcement_reminder` bildirimi; push `announcementId` ile doğrudan duyuruyu açmak.
- Taleplerim'de "Geri çek" (`withdraw_request`, `can_withdraw`), kutlama kartında tebrik gönderme ve gelen tebrikler ekranı (`congratulate`, `my_congratulations`).
- `employee_personal` ilişkisini dizi ve nesne olarak okumak.
- `/v1/mobile/config` isteğine `runtime` ve `update` eklemek, `note` metnini güncelleme ekranında göstermek, yayın komutundan `POST /v1/mobile/releases` çağırmak.
- Şifre değiştirmede `sessionEnded` gelirse giriş ekranına yönlendirmek.
- **Masraf satırları:** yeni form alan tipi `expense_lines` (satır ekleme, fiş yükleme, kur gösterme) ve onay ekranında gösterimi. Eklenene kadar "Masraf talebi" telefondan açılamaz.
- Yeni akış şablonları (mazeret izni, saat alanlarıyla; analık izni; ücretsiz izin) mevcut talep formuyla çalışır; ek iş yok, yalnızca denenmeli.

## Arama ve inceleme siteleri (2026-12-25)
- Search Console: mülk doğrulandı, `sitemap.xml` gönderildi (2026-12-25).
- G2/Capterra başvurusu satış açılınca; Trustpilot profili. Metinler ve adımlar `arama-ve-inceleme-siteleri.md` içinde.
- Paylaşım görseli (og:image) eklenmedi.

## Sonraki modüller (karar dokümanı §20)
- Paneldeki beyaz zeminli kart düzeni değişecek (kullanıcı isteği 2026-12-26); kurulum sihirbazından sonra ele alınır. Sihirbazda beyaz kart kullanılmaz.
- Panelde her sayfaya "Nasıl çalışır?" görselli yardım alanı (driver.js turu şu an yalnızca menü, arama ve hesap adımlarını gösterir). Acelesi yok (2026-12-26).
- Zimmet tamamlandı: kalem, zimmet, teslim onayı, iade, kart sekmesi, ayrılan uyarısı, toplu ekleme (Excel, CSV ya da yapıştırma; önizlemede hatalı satırlar ayrılır, kalanlar tek istekte hep ya da hiç), kategori önerisi, QR etiket sayfası (A4 ya da etiket yazıcısı ölçüsünde), teslim tutanağı (firma belge tasarımıyla PDF) ve onaylanan tutanağı Belgeler'e kaydetme. Kalanlar: QR yalnızca zimmet numarasını taşır (mobilde okutup kalemi açma yok), etiket basılacak kalemler seçilemiyor (hepsi basılır).
- Evrak kütüphanesi ilk parça yapıldı. Bölüm, lokasyon ve kişi hedefleme yapıldı (canlıda; oturumlu panelde denenmedi). Firma verisi kopyasında evrakın kimlere gösterildiği yok. Kalanlar: arşivdeki dosyaların silinmesi (saklama süresi KVKK kararı), virüs taraması ve kota (kişi belgeleriyle ortak), DOCX desteği, sürüm karşılaştırma. Panelde evrak yazma editörü eklendi (2026-12-24); oturumlu panelde yayınlama ve metinden yeni sürüm denenmedi, editörde taslak saklama yok.
- Evrak okundu/onay kayıtlarının saklama süresi (kişisel veri) KVKK avukatına sorulacak.
- Masraf satırları, tür limiti, döviz ve bölüm bütçesi yapıldı. Bütçe kullanım raporu, veri kopyasında bütçeler ve satırda KDV tutarı eklendi (2026-12-25, tarayıcıda denenmedi). Kalanlar: ödeme görevi (firma akışa ekler), muhasebe ya da bordro dışa aktarma, harcama kart/avans mahsubu.
- Süreçler (işe giriş/çıkış listeleri) ilk parça yapıldı. Kalanlar: firma verisi kopyasında görev yorumları, dış sistem adımları (hesap kapatma, bordro bildirimi).
- Süreç görev sahipleri organizasyondan (2026-12-27): canlı oturumda denenmedi; mobil "İK ortak görevi" etiketini `owner_name` ile değiştirmeli.
- Firma profili kalanları: marka rengi (kullanılacağı yer belli olunca), logo onay e-postalarına eklenir (2026-12-25, gerçek gelen kutusunda denenmedi); teklif, destek ve rapor e-postalarında yok, mobil ana sayfada gösterimi (uygulama `my_tenant_logos` çağırıyor, cihazda denenmedi), kaydedilmemiş değişiklik varken panel içinde sayfa değiştirme uyarısı (şu an yalnızca sekme kapatılırken uyarır). Müşteri aydınlatma metninin firma profili alanlarını (telefon, KEP, adres) kapsayıp kapsamadığı bir sonraki metin sürümünde denetlenir.
- Ürün turu: `data-tour` bağlantı noktaları (`arama`) korunmalı.

## Güvenlik (2026-12-25 incelemesinden kalanlar)
- Panel ve HQ'nun yeni tarayıcı kuralları (CSP) derlenmiş uygulamada sahte sunucuyla denendi; yayından sonra canlıda giriş, dosya yükleme, fiş okuma, Excel aktarımı ve Polar ödeme formu gözle denenecek. 2026-12-26: canlıda Excel içe aktarma ve fiş yükleme çalıştı.
- Tanıtım sitesinde betik kaynağı kısıtlanmadı (Next satır içi betik yazıyor).
- Firmalar arası saldırı denemesi (üye olmayan, rolsüz çalışan, başka firmanın sahibi) bir kez elle yapıldı; kalıcı test olarak eklenmedi.
- Ertelendi (kullanıcı kararı 2026-12-25, şimdilik yapılmayacak): hacimsel DDoS koruması (Cloudflare), otomatik yedek, panelde zorunlu iki adımlı giriş, dış sızma testi.

## Yayın öncesi küçük işler (2026-12-26)

- Dosya adresleri `supabase.co` görünüyor: özel alan adı (`dosya.motivera.app`) Pro plan alınınca; DNS'e dokunmadan önce onay alınır.
- Test firmasındaki üretilmiş yüz fotoğraflarının lisansı ticari kullanıma uygun değil; herkese açık görsellerde kullanılmadan önce değiştirilir.
- Çerez politikası "motivera.app depolama anahtarı yazmaz" diyor; yeni site tema seçimini `localStorage`'da tutuyor, politika yayından önce güncellenir.
- Yasal metinlerin İngilizce, Almanca, Fransızca ve İspanyolca çevirileri hukukçu ve ana dili kontrolünden geçmedi; bağlayıcı metin Türkçe.
- Dil seçimi canlıda açık (2026-12-26; canlıda denenmedi). Çevrilenler: kabuk, giriş, kayıt, davet, iki adımlı doğrulama, personel kartı ve günlük ekranlar (ana sayfa, arama, bildirimler, talepler, onaylar, profil, personel listesi ve Excel içe aktarma, izin takvimi) ile organizasyon, roller, firma profili ve abonelik ekranları çevrildi. 
- Dil, kalan işler: tanıtım taslağındaki telefon görüntüleri Türkçe (mobil uygulama çevrilince yenilenir); panel görüntülerinde kişi ve firma adları Türkçe. SMS, onay sayfası ve hesap silindi iletileri çevrildi (2026-12-26): gerçek SMS gönderilmedi, sayfa gerçek bir bağlantıyla açılmadı; yeni eklenen personele giden geçici kod SMS'i Türkçedir; "firmaya eklendiniz" e-postasında dil adrese göre aranır (hesap adresi farklıysa Türkçe); İleti Merkezi'nin ä, é, ñ harflerini nasıl gönderdiği doğrulanmadı; Türkçe SMS metinlerinin kendisi 7 bit alfabeye uymaz (ı, ş, ğ), değiştirilmedi.
- Sistem e-postaları kişinin dilinde (2026-12-26): HQ'nun düzenlediği metin yalnızca Türkçe gönderimde kullanılır, diğer diller yerleşik metni kullanır; yerleşik metne eklenen cümle `apps/bff/src/mail-texts.ts`'e eklenmezse test düşer. Dili kayıtlı olmayan kişiye (firma daveti, kayıt doğrulaması, ilk kez eklenen personel) Türkçe gider. Akış adı ve firmanın yazdığı metinler çevrilmez. Gerçek posta kutusunda görülmedi.
- Veritabanı hata metinleri panelde ve mobil için çevrildi (2026-12-26): liste canlı fonksiyonlardan çıkarıldı; yeni `raise exception` metni `packages/shared/src/server-errors.ts`'e eklenmezse Türkçe görünür, bunu yakalayan otomatik test yok. İngilizce iç kodlar, akış geçmişine yazılmış hata metinleri ve BFF form mesajları çevrildi (2026-12-26; canlıda gönderilerek denenmedi), HQ uçlarınınkiler Türkçe kalır. Çeviriler ana dili kontrolünden geçmedi, ekranda görülmedi.
- Push bildirimleri kişinin diline göre yazılır (2026-12-26): cihazda denenmedi, çeviriler ana dili kontrolünden geçmedi. `checklist_*` bildirimlerinde veritabanı "3 görev" ve "Yeni yorum" yazmaya devam eder; push çevirir, mobil kendisi çevirmeli.
- Excel içe aktarma penceresi ve talep formu penceresi Almanca ekranda gezilmedi (e2e sahte verisi açmıyor).
- SGK ayrılış kodları, il adları ve destek ekibinin yazdığı otomatik mesajlar her dilde Türkçe görünür. Organizasyonun departman ve görev önerileri firmaya kayıt olduğu için Türkçe kalır. Firma profili formu, etkin abonelik, kişi sayısı penceresi, sipariş ve onay bölümü ile yapı aktarma penceresi Almanca ekranda görülmedi. Duyurular, sohbet, destek ve zimmet ekranları da çevrildi. Zimmet teslim tutanağı (yazdırılan ve belgelere kaydedilen, başlığı ve türüyle) resmi kayıt olduğu için bilerek Türkçe; önerilen zimmet kategorileri kayda girdiği için Türkçe. Destek kategori ve öncelik adları paylaşılan paketten geldiği için Türkçe. Destek ziyaretindeki işlem ve tablo adları da paylaşılan paketten geliyor. Almanca gezinti boş veriyle yapıldı: dolu listeler, pencereler, sohbet akışı ve destek kaydı ayrıntısı görülmedi. Evrak, performans, disiplin, eğitim, anket, kontrol listesi ve yasal metin ekranları da çevrildi; yayınlanan PDF'in tarihi ve sayfa altbilgisi, evrak kategorileri ve varsayılan yetkinlikler kayda girdiği için Türkçe; yasal metin adları paylaşılan paketten geliyor. Bu ekranlarda dolu listeler Almanca görülmedi. Avans, takvim ve yönetmelik ekranları da çevrildi; kural değerlerinin biçimi (tarih, Evet/Hayır) Türkçe yönetmelik cümlesine girdiği için Türkçe kalır; kural birimleri (gün, iş günü) de kayda girdiği için Türkçe. Avans ve yönetmelik ekranlarında dolu listeler ile özel gün penceresi Almanca görülmedi. Raporlar ve veri dışa aktarma da çevrildi (indirilen CSV başlıkları ve değerleri panel dilinde); veri dışa aktarmadaki paylaşılan paket adları (firma profili alanları, sektör gibi) Türkçe kalıyor, indirilen dosyalar Almanca açılıp görülmedi. Akış editörü çevrildi. Kayda giren metinler her dilde Türkçe yazılır: yeni form alanının adı ve seçenekleri, hazır şartların adı, boş bırakılan şartın cümlesi. Almanca cümleler içinde yönetmelik değerleri (Evet/Hayır, birimler) ve sunucunun akış doğrulama mesajları Türkçe kalır. "Yeni akış" penceresindeki hazır akış adları ve açıklamaları veritabanından geldiği için Türkçedir. Akış listesi, deneme, tetikleyici ve webhook pencereleri Almanca ekranda görülmedi. Destek sohbeti, denetim kaydı ve paylaşılan paketteki adlar (yetkiler, profil alanları, paket özellikleri) çevrildi. Destek, denetim, roller, firma profili ve abonelik ekranları sahte veriyle Almanca gezildi; paket seçim ve yasal metin ekranları görülmedi.
- Personel kartında hâlâ Türkçe: SGK çıkış kodu adları, banka adları, sunucudan gelen kayıt hata mesajları. Çeviri testi yalnızca Türkçe harfsiz metinleri kaçırabiliyor; yeni parti çevrilince Almanca ekranda gezilir.
- Panel çevirileri (EN/DE/FR/ES) ana dili kontrolünden geçmedi.
- Yardım merkezi: yazılardaki sayfa ve düğme adları panel koduyla karşılaştırıldı, adımlar tek tek tıklanarak denenmedi; çevirilerin ana dili kontrolü yapılmadı.

## Kurulum sihirbazı (2026-12-26)
- Canlıda test firmasında altı adım yürüdü (2026-12-26). Logo yükleme ve yeni departman açma gerçek veriyle denenmedi (mevcut logo ve departmanlar değiştirilmedi).
- Sihirbazdan SMS gönderimi hiç denenmedi; gerçek gönderim onay ister.
- Excel penceresi canlıda açıldı; dosya aktarımı ve "Tek tek ekle" dönüşü sihirbaz içinden denenmedi.
- Doküman §14.2'deki rol ve firma adresi (slug) adımları sihirbazda yok; Roller ve Firma ekranlarından yapılır.
- Yıllık izin, avans, masraf gibi akışlar sihirbazdan yayınlanamaz: önce yönetmelik yayınlanmalı.
- Koyu tema, az hareket ayarı ve dokunmatik cihaz sihirbazda gözle denenmedi.

## Genel bakış yenilemesi (2026-12-26)
- Canlıda test firmasının sahibiyle gezildi (2026-12-26); boş firma, kapsamlı yönetici, kartı olmayan sahip ve çalışan hesabıyla gezilmedi. Telefon görünümü, grafik çubuğuna ve halka dilimine fareyle tıklama canlıda denenmedi.
- 12 aylık çizgiler canlıda test firmasıyla görüldü (2026-12-26). Yeni tema geçişi canlıda ve HQ'da elle bakılmadı.
- Koyu temadaki yeni seçili menü satırı, sade tema anahtarı ve alt profilin kaldırılması yalnızca panelin örnek veri önizlemesinde görüldü; HQ, daraltılmış menü ve telefon görünümüne bakılmadı.
- "Onay bekleyen talep" sayısı Raporlar'a gider: firma genelinde taleplerin listelendiği bir ekran yok, sayı ile açılan liste birebir örtüşmez.
- "Eksik evrak onayı" kişi × evrak sayısıdır; açılan liste onayı eksik evrakları gösterir, satır sayısı bu sayıyla aynı olmaz.
- "Aktif çalışan" grafiğinden açılan personel listesi "ayrıldı" dışındaki herkesi gösterir.

## Personel listesi (2026-12-26)
- Adrese yalnızca arama, durum, departman, lokasyon ve panel süzgeçleri yazılıyor; diğer sütun süzgeçleri yazılmıyor.
- `?ara=` aranan adı adres çubuğuna koyar; tam sayfa yüklemede sunucu erişim kaydına düşebilir. Sorun sayılırsa arama `#` kısmına taşınır.
- Yeni liste görünümü ve seçilenlere gönderim canlıda denenmedi.

## Akışlar listesi (2026-12-26)
- Süren ve son 30 gün sayıları tarayıcıda sayılıyor; binlerce talebi olan firmada bir sorguya (RPC) taşınmalı.
- Yeni görünüm canlı veride henüz gezilmedi.

## Akış düzenleyici (2026-12-26)
- Red çizgisi kendi kartının hemen altından sağa döner; aynı sırada daha uzun bir kart ya da elle taşınmış kart varsa üstünden geçebilir.
- Deneme yolu: aynı adıma giden birden çok çıkıştan hangisinin izlendiği bilinmiyorsa (şartlar dışında) çizgi boyanmaz.
- Yeni görünüm ve "Tuvalde göster" canlı veride henüz denenmedi.

## Yönetmelikler sayfası (2026-12-26)
- Onay raporunda departmanlar ada göre gruplanır; iki organizasyondaki aynı adlı departmanlar tek oran gösterir.
- Onay hatırlatmaları canlıda gerçek bildirim ve push ile henüz denenmedi (test firmasında denenecek). Hesabı olmayan çalışana hatırlatma gitmez; e-posta ya da SMS ile hatırlatma yok.
- Mobil uygulamada `policy_reminder` ve `policy_review` bildirim metinleri mobil ekibe iletilecek.
- İstenmedikçe yapılmayacak: ileri tarihli yayın, yönetmeliği belirli kişilere gösterme, eski sürümü taslak olarak geri getirme.
- Yazım ekranı başlık, kalın ve madde düğmesi sunar; elle yazılan alıntı ya da ayraç okuma görünümünde düz satır olur.
- Kaydedilmemiş metin, yazmayı bıraktıktan 1,2 saniye dolmadan sekme kapatılırsa kaybolur.
- Yeni görünüm canlı veride henüz gezilmedi.

## Belge tasarımı (2026-12-26)
- Akışın sunucuda ürettiği belgeler (`apps/bff/src/document.ts`, pdf-lib) henüz firma çerçevesini kullanmıyor.
- Yönetmelik onay raporu PDF'i de o aşamada gelecek.
- Firma veri kopyasına belge tasarımı ayarları eklenmedi (kişisel veri içermiyor).
- Uzun firma adı ve çok geniş logo ile canlıda deneme yapılmadı.
- Telefonda PDF sayfanın içinde gösterilmiyor, yeni sekmede açılıyor.

## Onay kutusu ve Taleplerim (2026-12-26)
- Şart kontrolü yalnızca ilk onaylayıcıyı gösterir; ortalama sonuç süresi gösterilmez (ölçülen veri yok).
- Vekile devir yalnızca panelden açılır (mobil ekran yok); süre aşımı ve yukarı devir vekile yönlenmez.
- Sıradaki adımlar yalnızca art arda gelen onay adımları için görünür; bir koşuldan sonrası bilinmez.
- Yeni ekranlar canlı veriyle henüz gezilmedi.

## Firma profili ve yasal metinler (2026-12-29)

- Vergi dairesi, NACE ve tehlike sınıfı listeleri migration ile bir kez yüklendi (GİB, 2026). Yeni liste yayınlanınca yeni migration gerekir.
- Tehlike sınıfı listesi de bir kez yüklendi (tebliğ Ek-1, son değişiklik RG 1/4/2026). 07.10.00 listede yok, elle seçilir.


## Tanıtım sitesinde HQ fiyatları (2026-12-29)

- Kart ve karşılaştırma tablosu HQ paketlerinden gelir, beş dakikada bir yenilenir. HQ'nda Türkçe yazılan paket sloganı ve öne çıkanlar diğer dillerde gösterilmez; çevirisi gerekirse HQ'ya dil alanı eklenir.
- Canlıda bakılacak: HQ'da fiyat değişince sitede 5 dakika içinde görünüyor mu.

## İşten ayırma (2026-12-29)

- Çıkış evrakları (ibraname, çalışma belgesi) firmanın belge tasarımıyla üretilecek; metinler avukat kontrolü bekliyor.
- Süreçler modül sayfasında (kart dışında) "İşten ayır" girişi yok.
- Onay penceresi bekleyen onay sayısını göstermiyor; yalnızca devredileceğini söylüyor.
- Canlıda bakılacak: test firmasında bir kişiyi ileri tarihle ayırıp gece kendiliğinden kapandığını görmek.

- Veritabanı testi (2026-12-29): `celebrations`, `demo_firms`, `in_app_notifications`, `push_preferences` canlı veritabanında işten ayırma migration’ı olmadan da düşüyor (toplam 6 kontrol); nedeni bakılacak. `advance_emergency` süre sınırı kontrolü ara sıra düşüyor.

- Personel kartı kartsız düzene geçti (2026-12-29); ücret, belge gibi alt bölümlerin içindeki kendi kutuları tek tek bakılmadı. Canlıda her sekme gezilecek.

## Personel kartında "Kayıtlar" sekmesi (2026-12-29)

- Sekme yalnız okur: talepler, onayını bekleyenler, eğitimler, performans (son 3 dönem), politika ve belge onayları. Canlıda test firmasında gezilecek.
- İK'nın başkası adına vekâlet açması yeni bir yetki olur; istenmedikçe yapılmayacak.
- Eğitim görme yetkisi birimle sınırlı bir yetkili, kapsamı dışındaki kişide boş liste görür ("Görebildiğiniz eğitim kaydı yok").

## Filigran ve önemli evrak (2026-12-30)

- Kullanıcının yüklediği PDF'e etiket ve filigran basılmaz; yalnızca panelde üretilen sayfaya basılır.
- Yayınlanmış evrakın saklanan PDF'i sonradan işaretlenince değişmez; etiket yeni sürümde basılır.
- Gerçek logo ile çıktı ve yazıcıdan basım denenmedi.

## Dijital kimlik kartı (2026-12-30)

- Karttaki "Kimlik kartı" (`employees.edit` yetkisi) önizleme ve dikey, iki yüzlü (54 × 86 mm) PDF verir; renk ve logo Belge tasarımından gelir. QR rehbere yalnız iş bilgisi ekler (ad, unvan, firma, iş e-postası, firma telefonu, dahili); ve kişinin cep telefonunu ekler (karar 2026-12-30); cep telefonu yalnızca o alanı görebilen yetkilinin bastığı karta girer. Kartı okutan herkes numarayı görür.
- QR gerçek telefonla okutulmadı; fotoğraflı ve logolu PDF canlıda denenecek.
- Toplu kart basımı ve çalışanın mobilde kendi kartını görmesi yapılmadı.

## İSG süreleri (2026-12-30)

- Sağlık sekmesinde sonraki periyodik muayene tarihi ve Eğitimler sayfasında temel İSG eğitimi için önerilen süre, firma profilindeki tehlike sınıfından hesaplanır (kaynak: `apps/panel/src/lib/isg.ts`).
- Muayene için otomatik hatırlatma yok: tarih şifreli özel nitelikli veridir; gece işinin bunu açması yeni bir veri işleme olur, KVKK görüşü olmadan yapılmadı.
- Çocuk, genç ve gebe çalışanlardaki 6 aylık sınır yalnız metinle belirtilir, kişiye göre hesaplanmaz.
- İşe başlama eğitimi ve ders saati süreleri izlenmiyor.

## Personel kartı kısayolları (2026-12-30)

- Yaklaşan tarihlerde sözleşme için "Uzat" (yeni tarih ya da süresize çevirme), sözleşme ve deneme süresinde "İşten ayır". "Eksik bilgiler"de "Kişiden mesajla iste" sohbeti hazır metinle açar; gönderen İK'dır.
- Kariyer çizelgesi "Görev geçmişi" listesidir: görev değişiklikleri ile işe giriş, deneme süresi, sözleşme ve ayrılış tarihleri. Ücret değişiklikleri listede yok.
- Mobilde çalışanın kendi bilgisini girdiği ekran yok; eksik bilgi sohbetten yalnızca panel erişimi olan kişiden istenebilir (sohbet panel kullanıcıları arasındadır); diğerlerine İK başka yoldan ulaşır ve karta kendisi yazar.
