# Örnek Avans Yönetmeliği — X Holding / A Organizasyonu

> **Not:** Bu metin Motivera flow motorunu tasarlamak için hazırlanmış örnek bir yönetmeliktir. `[P-xx]` ile işaretli her değer, sistemde kiracının panelden değiştirebileceği bir **parametredir**. Akış bu değerlere başvurur, metnin içine gömülmez.

---

## 1. Amaç
Bu yönetmelik, çalışanların maaş avansı, iş/seyahat avansı ve acil durum avansı taleplerinin hangi şartlarla, hangi limitlerle ve hangi onay süreciyle karşılanacağını belirler.

## 2. Kapsam
A Organizasyonu'na bağlı tüm departmanlarda **belirsiz ve belirli süreli** iş sözleşmesiyle çalışan personeli kapsar. Stajyerler ve danışmanlar kapsam dışıdır. `[P-01] Kapsamdaki sözleşme tipleri = Belirsiz Süreli, Belirli Süreli`

## 3. Avans Türleri
| Tür | Açıklama |
| --- | --- |
| **Maaş Avansı** | Hak edilmiş/edilecek net ücretten peşin ödeme |
| **İş / Seyahat Avansı** | Görev kapsamındaki masraflar için verilen, sonradan belgeyle kapatılan avans |
| **Acil Durum Avansı** | Sağlık, vefat, doğal afet gibi olağanüstü durumlarda verilen avans |

## 4. Başvuru Şartları (Maaş Avansı)
Çalışanın avans talep edebilmesi için aşağıdaki şartların **tamamını** sağlaması gerekir:

1. İşe girişinden itibaren en az **90 gün** çalışmış olması `[P-02] Asgari çalışma süresi = 90 gün`
2. Deneme süresini tamamlamış olması `[P-03] Deneme süresi kontrolü = Evet`
3. Kapatılmamış (geri ödemesi süren) başka bir maaş avansının bulunmaması `[P-04] Açık avans varken yeni avans = Hayır`
4. Son 12 ay içinde aktif bir disiplin cezası almamış olması `[P-05] Disiplin kontrolü süresi = 12 ay`
5. İşten ayrılış sürecinde (istifa/fesih bildirimi verilmiş) olmaması

## 5. Limitler
| Kural | Değer | Parametre |
| --- | --- | --- |
| Tek seferde azami tutar | Net maaşın **%50'si** | `[P-06] = %50` |
| Yıllık azami talep sayısı | **3** | `[P-07] = 3` |
| İki avans arasındaki asgari süre | **60 gün** | `[P-08] = 60 gün` |
| Asgari talep tutarı | **1.000 TL** | `[P-09] = 1.000 TL` |
| Talep penceresi | Ayın **1–20'si** arası | `[P-10] = 1–20` |

Ayın 20'sinden sonra gelen talepler bir sonraki ayın ödeme takvimine aktarılır.

## 6. Onay Matrisi
| Durum | Onay Süreci | Parametre |
| --- | --- | --- |
| Tutar ≤ net maaşın **%25'i** ve tüm şartlar sağlanıyor | **Otomatik onay**, sonra Finans'a bilgi | `[P-11] Otomatik onay eşiği = %25` |
| Tutar %25 – %50 arası | **Bağlı yönetici** onayı | — |
| Tutar > 10.000 TL | Yönetici + **Departman müdürü** onayı | `[P-12] Müdür onay eşiği = 10.000 TL` |
| Şartlardan biri sağlanmıyor ama çalışan **istisna talep etti** | Yönetici + **İK** + **Finans** onayı (sıralı) | — |
| Acil durum avansı | **Genel müdür** veya vekili (tek onay yeterli) | — |

**Öncelik:** Tutar `[P-12]` eşiğini aşıyorsa, net maaşa oranı `[P-11]` altında olsa bile otomatik onay uygulanmaz; yönetici ve departman müdürü onayı alınır.

**Süre ve eskalasyon:**
- Her onaylayıcının yanıt süresi **48 saattir** (bu akışta takvim saati). `[P-13] Onay SLA = 48 saat`
- Süre dolarsa talep **bir üst yöneticiye** aktarılır. `[P-14] Eskalasyon hedefi = Üst yönetici`
- İkinci kez süre dolarsa İK'ya bildirim gider ve talep **bekletilir** (otomatik ret yapılmaz). `[P-15] İkinci SLA aşımı = İK'ya bildir, beklet`
- Onaylayıcı izindeyse, sistemde tanımlı **vekili** onaylar.

## 7. Ödeme
- Onaylanan avans **5 iş günü** içinde çalışanın maaş hesabına ödenir. `[P-16] Ödeme süresi = 5 iş günü`
- Finans birimi ödemeyi yaptığında sistemde "Ödendi" olarak işaretler ve çalışana bildirim gider.

## 8. Geri Ödeme
- Maaş avansı, takip eden ayın bordrosundan **tek seferde** veya talep edilirse en fazla **3 eşit taksitle** kesilir. `[P-17] Azami taksit = 3`
- Taksitli geri ödemede aylık kesinti, net maaşın **%25'ini** geçemez. `[P-18] Aylık azami kesinti = %25`
- İş akdi sona eren çalışanın kalan avans borcu, çıkış ödemelerinden mahsup edilir.

## 9. İş / Seyahat Avansı
- Görev onayı (seyahat talebi) alınmış olması şarttır.
- Tutar, tahmini masraf tablosuna göre belirlenir. Azami tutar **25.000 TL**'dir. `[P-19] = 25.000 TL`
- Görev dönüşünden itibaren **15 gün** içinde masraf belgeleriyle kapatılmalıdır. `[P-20] Kapatma süresi = 15 gün`
- Süresinde kapatılmayan avans için çalışana ve yöneticisine **3 gün arayla** hatırlatma gider. 30. günde bakiye maaş avansına dönüştürülür. `[P-21] Hatırlatma aralığı = 3 gün` `[P-22] Dönüşüm günü = 30`
- **Dönüşümün kuralları:** Dönüşüm çalışanın talebi değil sistemin işlemidir. Bu nedenle maaş avansı başvuru şartları (madde 4) ve limitleri (madde 5, `[P-06]`–`[P-10]`) **aranmaz**. Dönüşen bakiye "Maaş Avansı" olarak kaydedilir ve geri ödemesi madde 8'e göre yapılır (aylık kesinti `[P-18]` sınırı geçerlidir, kalan tutar sonraki aylara yayılır). Dönüşüm sonrası çalışanın açık avansı olduğundan yeni avans talebi `[P-04]` gereği engellenir. `[P-26] Dönüşümde başvuru şartları/limit kontrolü = Hayır` *(karar 2026-12-15: dönüşüm engellenmez; limit aşılıyorsa kayıt "limit aşımlı dönüşüm" olarak işaretlenir, çalışanın yöneticisine, İK ve Finans'a bildirim gider)*

## 10. Acil Durum Avansı
- Kıdem şartı aranmaz.
- Azami tutar net maaşın **1 katı**dır. `[P-23] = 1 × net maaş`
- Talep ile birlikte belge (rapor, tutanak vb.) yüklenmesi zorunludur. Belge sonradan da yüklenebilir. Sonradan yüklenecekse süre **7 gündür.** `[P-24] = 7 gün`
- Geri ödeme en fazla **6 taksittir.** `[P-25] = 6`

## 11. Yürürlük
Bu yönetmelik 01.01.2027 tarihinde yürürlüğe girer. Değişiklikler İK Müdürlüğü onayıyla yapılır ve tüm çalışanlara duyuru ile bildirilir (okundu onayı zorunlu).

---

# EK-1: Parametre Tablosu (Sistemde nasıl tutulacak)

| Kod | Parametre | Değer | Tip | Kullanıldığı yer |
| --- | --- | --- | --- | --- |
| P-01 | Kapsamdaki sözleşme tipleri | Belirsiz, Belirli | Çoklu seçim | Başvuru koşulu |
| P-02 | Asgari çalışma süresi | 90 | Gün | Başvuru koşulu |
| P-03 | Deneme süresi kontrolü | Evet | Evet/Hayır | Başvuru koşulu |
| P-04 | Açık avans varken yeni avans | Hayır | Evet/Hayır | Başvuru koşulu |
| P-05 | Disiplin kontrolü süresi | 12 | Ay | Başvuru koşulu |
| P-06 | Azami tutar oranı | 50 | % (net maaş) | Limit |
| P-07 | Yıllık azami talep | 3 | Adet | Limit |
| P-08 | Talepler arası süre | 60 | Gün | Limit |
| P-09 | Asgari tutar | 1.000 | TL | Form doğrulama |
| P-10 | Talep penceresi | 1–20 | Gün aralığı | Tetikleyici / zamanlama |
| P-11 | Otomatik onay eşiği | 25 | % (net maaş) | Dallanma |
| P-12 | Müdür onay eşiği | 10.000 | TL | Dallanma |
| P-13 | Onay SLA | 48 | Saat | İnsan adımı |
| P-14 | Eskalasyon hedefi | Üst yönetici | Rol | İnsan adımı |
| P-15 | İkinci SLA aşımı davranışı | Bildir + beklet | Seçim | İnsan adımı |
| P-16 | Ödeme süresi | 5 | İş günü | Finans görevi SLA |
| P-17 | Azami taksit | 3 | Adet | Form + geri ödeme planı |
| P-18 | Aylık azami kesinti | 25 | % (net maaş) | Geri ödeme planı |
| P-19 | Seyahat avansı azami | 25.000 | TL | Limit |
| P-20 | Seyahat kapatma süresi | 15 | Gün | Bekle + hatırlatma |
| P-21 | Hatırlatma aralığı | 3 | Gün | Döngü |
| P-22 | Maaş avansına dönüşüm günü | 30 | Gün | Zamanlanmış aksiyon |
| P-23 | Acil avans azami | 1 | × net maaş | Limit |
| P-24 | Sonradan belge süresi | 7 | Gün | Bekle + hatırlatma |
| P-25 | Acil avans azami taksit | 6 | Adet | Geri ödeme planı |
| P-26 | Seyahat avansı dönüşümünde şart/limit kontrolü | Hayır | Evet/Hayır | Zamanlanmış aksiyon; limit aşımı işaret + bildirim (karar 2026-12-15) |

# EK-2: Maaş Avansı Akışının Flow Karşılığı

1. **Tetikleyici:** "Avans Talebi" formu gönderildi (tür = Maaş Avansı)
2. **Veri oku:** Personel kartı → işe giriş tarihi, sözleşme tipi, deneme süresi bitişi, net maaş, yönetici, disiplin kayıtları, işten ayrılış durumu
3. **Veri oku:** Avans geçmişi → açık avans var mı, bu yılki talep sayısı, son talep tarihi
4. **Hesapla:** çalışılan gün, talep oranı (tutar ÷ net maaş), son talepten bu yana geçen gün
5. **Koşul grubu (P-01…P-08):** Herhangi biri sağlanmıyorsa → **İstisna talebi var mı?**
   - Hayır → **Otomatik ret** + gerekçeli bildirim (hangi kural, hangi değer)
   - Evet → Yönetici → İK → Finans (sıralı onay)
6. **Dallanma:**
   - Tutar > P-12 → **Yönetici** + **Departman müdürü onayı** (oran ne olursa olsun)
   - Değilse ve oran ≤ P-11 → **Otomatik onay**
   - Değilse → **Yönetici onayı** (SLA P-13, eskalasyon P-14)
7. **Aksiyon:** Avans kaydı oluştur (durum: Onaylandı), geri ödeme planı üret (P-17, P-18)
8. **Görev:** Finans'a "Ödeme yap" görevi (SLA P-16)
9. **Aksiyon:** Ödendi → çalışana push + e-posta, bordro kesinti listesine ekle

---

# Netleşen kararlar

1. **Net maaş** sistemde şifreli olarak tutulur.
2. **Disiplin** ayrı bir modüldür; personel kartında yetkisi olana özet görünür.
3. **Bordro:** Kesintiler Excel veya Logo/Mikro içe aktarma formatında dışa aktarılır; API aktarımı ileride.
4. **İstisna talebi** akış bazında açılıp kapatılabilen genel bir özelliktir.
5. **Parametreler** firma varsayılanı ve organizasyon bazında tutulur; departman seviyesi ileride eklenebilir.
