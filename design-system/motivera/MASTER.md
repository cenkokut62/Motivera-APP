# Motivera Tasarım Sistemi — MASTER

Tek gerçek kaynak. Sayfaya özel kural gerekirse `pages/<sayfa>.md` açılır ve yalnızca farkı yazar. Token'ların kodu: `packages/ui/src/tokens.css`. Bu dosyadaki değer ile kod çelişirse kod düzeltilir.

## 1. Yön

Motivera bir iş aracıdır: İK uzmanı günde saatlerce talep, onay ve personel kartı arasında gezinir. Arayüz **sakin, yoğun ve net** olur. Zemin nötr gri ve beyazdır, firma işareti siyahtır (`--ink`). Mor; birincil düğme, menüde seçili sayfa, seçili ya da tamamlanmış adım, ilerleme, bağlantı ve odakta görünür (karar 2026-12-25); pembe ve leylak kullanılmaz (karar 2026-12-23). Gradyan yalnızca logoda ve tanıtım sitesindeki tek bir marka anında kullanılır, panellerde kullanılmaz.

- Paneller (`hq`, `panel`): kenar menü + içerik, yoğunluk orta-yüksek, tablo ve form ağırlıklı.
- Tanıtım sitesi (`site`): daha geniş boşluk, büyük tipografi, gerçek ürün ekran görüntüleri. Mega Menu uygun.
- Mobil (ayrı depo): aynı token'lar.

**ui-ux-pro-max notu:** `--design-system` çıktısı (mavi/turuncu palet, glassmorphism, tek yazı tipi Plus Jakarta Sans) markayla ve CLAUDE.md yasaklarıyla çeliştiği için kalıcı kaydedilmedi. Stil olarak veritabanındaki **Data-Dense Dashboard** (panel) esas alındı; renkler `brand/` logolarından, yazı tipi çifti aşağıdaki gerekçeyle seçildi.

## 2. Renk

### 2.1 Temel (primitive) — logo SVG değerleri esastır

| Token | Değer | Kaynak |
| --- | --- | --- |
| `--mv-navy-950` | `#06123C` | Logo yazısı, marka laciverti |
| `--mv-violet-500` | `#6956E5` | Ana mor |
| `--mv-violet-600` | `#5846C0` | Gradyan başı |
| `--mv-violet-400` | `#8A68E8` | Gradyan |
| `--mv-violet-300` | `#A474E8` | Gradyan |
| `--mv-orchid-300` | `#CA85EA` | Gradyan |
| `--mv-orchid-200` | `#DFB0F2` | Gradyan sonu |
| `--mv-violet-800` | `#3C2B87` | Koyu mor |
| `--mv-lavender-100` | `#E6C5F6` | Açık lavanta |

Nötrler saf gridir (karar 2026-12-23, örnek pano görüntüsünden ölçüldü). Pembe gradyan tonları yalnızca logoda kalır.

### 2.2 Anlamsal (semantic) — bileşenler yalnızca bunları kullanır

| Rol | Açık | Koyu | Kontrast (ölçüldü) |
| --- | --- | --- | --- |
| `--canvas` (menünün zemini) | `#F4F4F4` | `#0B0B0C` | — |
| `--surface` (sayfa çerçevesi) | `#FAFAFA` | `#131314` | — |
| `--card` (kart ve tablo çerçevesi) | `#F5F5F5` | `#18181A` | — |
| `--background` (kart içindeki liste, girdi, diyalog) | `#FFFFFF` | `#1D1D1F` | — |
| `--surface-muted` | `#F0F0F0` | `#262629` | — |
| `--foreground` | `#121212` | `#F2F2F2` | 18.7:1 · 15.0:1 |
| `--foreground-muted` | `#636363` | `#A3A3A8` | 4.9:1+ · 6.0:1+ |
| `--border` | `#E8E8E8` | `#2A2A2D` | dekoratif |
| `--border-strong` | `#858585` | `#7D7D84` | 3.4:1+ · 4.1:1 (UI bileşeni ≥3:1) |
| `--border-input` | `#DFDFDF` | `#37373B` | dekoratif |
| `--ink` (firma işareti) | `#121212` | `#F2F2F2` | 18.7:1 · 16.7:1 |
| `--primary` (birincil düğme, seçili menü satırı, adım ve ilerleme) | `#6956E5` | `#9D90F7` | beyaz metin 5.2:1 · siyah metin 6.9:1 |
| `--primary-hover` | `#5846C0` | `#B3A9F9` | 6.9:1+ |
| `--on-primary` | `#FFFFFF` | `#121212` | |
| `--accent-soft` (seçili satır, rozet) | `#ECEEFF` | `#282B45` | |
| `--on-accent-soft` | `#3C3F9E` | `#CDD3FF` | 7.6:1 · 9.4:1 |
| `--tint` (illüstrasyon, kart üzerine gelme) | `#BFC6FE` | `#4C5596` | dekoratif |
| `--ring` | `#6956E5` | `#9D90F7` | |
| `--danger` | `#B42318` | `#F97066` | 6.0:1+ · 6.0:1 |
| `--success` | `#067647` | `#47CD89` | 5.2:1+ |
| `--warning` | `#B54708` | `#FDB022` | 5.0:1+ |

Koyu temada seçili menü satırı dolu mor değildir: %15 mor zemin, solda 3 px mor çizgi, normal metin rengi (karar 2026-12-26). Hesap bloğu yalnızca üst çubuktadır, kenar menüde tekrar etmez.

Kurallar:
- Koda hex yazılmaz; yalnızca anlamsal token. Yeni renk gerekiyorsa önce bu tabloya eklenir.
- Durum renkleri (onaylandı/reddedildi/bekliyor) asla tek başına anlam taşımaz: metin etiketi veya ikonla birlikte.
- Koyu temada mor açılır (`#9D90F7`) çünkü `#6956E5` siyah zeminde 4.5:1'i geçmez.
- Katman sırası (yalnızca henüz yenilenmemiş `Block` ekranlarında): gri kart (`--card`), içinde beyaz liste veya tablo (`--background`). Beyaz kartın içine gri kart konmaz. Yeni ve yeniden tasarlanan ekranlar §8 "Açık bölüm" düzenini kullanır.

## 3. Tipografi

| Rol | Yazı tipi | Neden |
| --- | --- | --- |
| Başlık / görüntü | **Bricolage Grotesque** (variable) | Karakterli grotesk; şablon görünümünden uzak, logonun yuvarlak formlarıyla uyumlu |
| Metin / arayüz | **IBM Plex Sans** | Yoğun ekranlarda okunur, tablo rakamları (`tabular-nums`), net İ/ı ayrımı |
| Sayısal / kod | **IBM Plex Mono** | Sicil no, tutar hizalama, parametre kodu (`P-12`) |

- Üçü de Latin Extended içerir: `ı İ ğ Ğ ş Ş ç ö ü` doğrulanmalıdır (her yeni yazı tipinde).
- Google Fonts CDN kullanılmaz; `@fontsource` ile kendi sunucumuzdan sunulur (KVKK: ziyaretçi IP'si üçüncü tarafa gitmez).
- Ölçek (rem, 16px taban, ~1.2 oran): `12 / 13 / 14 / 16 / 18 / 22 / 28 / 36 / 48`. Panel gövde metni 14px, form ve okuma metni 16px, 12px yalnızca yardımcı etiket.
- Satır yüksekliği: metin 1.5, başlık 1.15–1.25. Başlık harf aralığı `-0.01em` ile `-0.02em`.
- Para ve sayılar `font-variant-numeric: tabular-nums`, sağa hizalı. Biçim `tr-TR`: `12.500,00 ₺`, tarih `14.12.2026`.

## 4. Boşluk, ölçü, köşe

- Taban 4px. Ölçek: `4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96`.
- Panel kabuğu (`AppShell`, karar 2026-12-23): menü doğrudan `--canvas` zeminin üzerindedir. Sayfa, yanında tek bir yuvarlak çerçevede (`--surface`, `22px`) durur ve o çerçevenin içinde kayar; üst çubuk sabit kalır. 768px altında çerçeve yoktur, sayfa ekranı doldurur ve menü yandan açılır; 768–1023px arasında menü ikon şeridi olarak başlar.
- Kenar menü animate-ui Sidebar bileşenidir (`packages/ui/src/components/sidebar.tsx`); `data-sidebar` adları kayan vurgu ve daralma hareketi için gereklidir, değiştirilmez. ⌘B daraltır. Sayfalar akordiyon gruplardadır, aynı anda tek grup açılır ve açılan sayfanın grubu kendiliğinden açık gelir. Görünür tek sayfası kalan grup, grup olarak değil sayfanın kendisi olarak görünür. Etkin sayfa `--primary` zeminlidir (karar 2026-12-25). Üstte firma, altta hesap menüsü bulunur. Kurulum bitene kadar hesabın üstünde "Firmanızı kurun" durur: ilerleme halkası ikon şeridinde de görünür, adımlar menünün sağında açılır (`SidebarPanel`). Kişiyi bekleyen iş sayısı satırın sağında nötr bir rozettir (en çok `99+`); kapalı grup sayfalarının toplamını, ikon şeridi yalnızca nokta gösterir. Renkli rozet kullanılmaz.
- Üst çubuk: solda konum, ortada arama, sağda destek, sohbet, bildirim, tema ve profil (ad, firma, hesap menüsü).
- Arama (`GlobalSearch`, ⌘K): yazdıkça sonuç verir, Türkçe harf ayrımı yapmaz. Yalnızca kişinin açabildiği sayfa ve kayıtları gösterir; yazılan metin sunucuya gitmez. Destek oturumunda yalnızca sayfalar aranır.
- Büyük ekran: kök yazı boyutu 1680px'te 17, 1920px'te 18, 2560px'te 21px olur; ikon, metin ve boşluk birlikte büyür. Bu yüzden ölçüler `rem` yazılır, `px` yazılmaz.
- Tam boy sayfalar (sohbet, destek) büyük ekranda `md:flex-1` ile çerçeveyi doldurur; yapışkan yan sütun `lg:top-6` kullanır.
- Girdiler 40px, açık çizgi (`--border-input`) ve yumuşak gölgeyle. Butonlar 40px, hap biçiminde ve gölgesiz (karar 2026-12-26).
- Panel yoğunluğu: tablo satırı 40px (kompakt 32px), kart iç boşluğu 16px, sayfa kenarı 24px (mobil 16px).
- Köşe her yerde aynı değil — bilinçli kademe: girdi `10px`, buton tam yuvarlak, kart ve menü `14px`, menü satırı `11px`, diyalog ve içerik kartı `18px`, sayfa çerçevesi `22px`, avatar ve rozet tam yuvarlak. Tablo hücreleri köşesiz.
- Gölgeler nötrdür ve yalnızca açılır katmanlarda belirgindir: `--shadow-control` girdi ve buton, `--shadow-shell` içerik kartları, `--shadow-pop` açılır katmanlar, `--shadow-dialog` diyalog. Yeni gölge değeri yazma, bu token'ları kullan.
- Dokunma hedefi en az 44×44px (mobil), panelde en az 32px yükseklik + yeterli aralık.

## 5. Hareket

- Hareket yalnızca yön, hiyerarşi veya geri bildirim içindir. Süreler: mikro 120ms, panel/diyalog 200ms, sayfa geçişi yok.
- Easing: giriş `cubic-bezier(0.2, 0, 0, 1)`, çıkış daha hızlı (giriş süresinin ~%70'i).
- Yalnızca `transform` ve `opacity` canlandırılır. İstisna: kenar menünün genişliği, akordiyonu ve satırlar arasında kayan vurgusu.
- `prefers-reduced-motion: reduce` altında tüm süreler 0'a iner (token'larda tanımlı).
- Gerçek zamanlı güncellemede (yeni talep, onay) satır 1 kez kısa vurgulanır; sürekli yanıp sönme yok.

## 6. Erişilebilirlik

- Metin 4.5:1, büyük metin ve UI bileşeni 3:1 (tablo yukarıda ölçüldü).
- Odak halkası her etkileşimli öğede görünür: `2px solid var(--ring)` + `2px` boşluk. `outline: none` yasak.
- Klavye: tüm akışlar fare olmadan tamamlanabilir; diyalog odak tuzağı ve `Esc`.
- Etiketsiz ikon buton yok (`aria-label`). Form hatası alanın hemen altında, metinle.

## 7. İkon ve görsel

- **Tek ikon seti (karar 2026-12-23):** animate-ui'nin hareketli lucide ikonları, `@motivera/ui/icons`. Yeni ikon `https://animate-ui.com/r/icons-lucide-<ad>.json` kaynağından olduğu gibi alınır, elle çizilmez. Sette karşılığı olmayan ikon `lucide-react`'ten alınır. Çizgi stili, 1.75px kalınlık, 18/20px. İkon yalnızca üzerine gelinen düğme, satır, sekme ya da kart başlığında bir kez oynar; hareket `AnimateIcon` ile gelir ve hareketi azalt ayarında durur. Emoji ikon, "Sparkles" ve anlam taşımayan süs ikonu yasak.
- **İkon kullanımı (karar 2026-12-23):** Panellerde her modülün, göstergenin ve durumun ikonu vardır; blok başlığı, gösterge ve liste satırı ikonuyla gösterilir. Bir modülün ikonu tektir: menüde neyse her sayfada odur (panel: `apps/panel/src/lib/module-icons.ts`). İkon metnin yanında durur, onun yerine geçmez ve `aria-hidden` olur.
- İkon zemini `IconTile` ile çizilir. Yuvarlak ve beyazdır, ikon siyahtır. Ton anlam taşır: `accent` blok başlığı ve gösterge, `neutral` sıradan satır, `success` / `warning` / `danger` yalnızca durum.
- **İllüstrasyon (karar 2026-12-23):** Özet ekranlarında karşılama kartı yoktur (karar 2026-12-26). İllüstrasyon boş ya da "her şey yolunda" durumlarında kullanılır. Bir blokta en fazla bir tane; dolu listenin yanına konmaz. Karşılama kartı sıradan karttır: mor zemin ve gradyan yok, telefonda çizim gizlenir.
- **Pencereler (karar 2026-12-23):** Her `DialogContent`, `Sheet` ve `ConfirmDialog` ikon alır: modülün ya da işlemin ikonu (silmede `Trash2`). Yayınlama gibi olumlu ve önemli bir adımda `ConfirmDialog` ikon yerine çizim gösterir (`illustration`: akışta `flow`, metin ve duyuruda `publish`). Silme ve kapatma onaylarında çizim yoktur; uyarı süse boğulmaz. Yeni kayıt penceresi solda çizim ve kaydın canlı önizlemesini gösterebilir (`DialogContent` `aside`, telefonda gizlenir); dosya yükleme alanının ortasında çizim bulunur (`import`), satırlar gelince yerini listeye bırakır. Örnek: Zimmet (karar 2026-12-25).
- **Kod gösterilmez (karar 2026-12-23):** Panelde JSON, kural kodu ve değişken adı görünmez; koşul ve hesap Türkçe cümleyle yazılır.
- Başlangıç sayfaları açık kaldıkça dakikada bir yenilenir (`usePolled`); değişen sayı bir kez kısa girişle belirir.
- Logo ve amblem `brand/` içinden olduğu gibi kullanılır, yeniden çizilmez. Açık zeminde `motivera-logo-on-light.svg`, koyu zeminde `motivera-logo-on-dark.svg`.
- Avatar yoksa baş harf + siyah-indigo aralığında deterministik zemin (kişi kimliğinden türetilir).

## 8. Bileşen kuralları (shadcn/ui özelleştirme)

- shadcn bileşenleri varsayılan haliyle bırakılmaz: renk, köşe, yoğunluk bu dosyadaki token'lara bağlanır.
- Birincil buton sayfada en fazla bir tane ve düz mor. İkincil: zeminsiz, ince çizgili; üzerine gelince `--surface-muted`. Tehlikeli eylem: `--danger` + onay diyaloğu.
- **Onay diyaloğu (`ConfirmDialog`, karar 2026-12-17):** Başlık bir sorudur ("… silinsin mi?", "… açılsın mı?"). Sonuçlar "Ne olacak" altında kısa maddelerle yazılır, paragraf yazılmaz. Gerekçe veya hukuki dayanak ayrı bir not satırıdır. Kişisel veriyi açan, veri silen veya personele gösterilecek metni yayınlayan işlemlerde "Okudum, anladım" kutusu işaretlenmeden düğme çalışmaz. Düğme fiil söyler ("Alanı sil", "Firmada aç"); "Tamam", "Evet" kullanılmaz.
- **Kart (`Block`, karar 2026-12-23; eski düzen, yalnızca yenilenmemiş ekranlarda):** Gri çerçeve içinde beyaz gövde. Başlık satırında ikon, başlık, kısa açıklama ve işlem düğmeleri durur; gövdede satırlar, form ya da metin. Bölüm başlığı kartın dışına yazılmaz. Satırlar `Rows` + `Row` ile çizilir: çizgi yok, üzerine gelinen satıra zemin kayarak gelir. Başlığı olmayan tek kart `framed` sınıfını alır; kart içindeki küçük kutular düz kenarlıklıdır.
- **Açık bölüm (karar 2026-12-26, yeni ve yeniden tasarlanan ekranlarda `Block` yerine):** Kart ve çerçeve yok. Bölüm sayfanın üstünde durur: üstte ince çizgi, modül ikonlu başlık, sağda "… gör" bağlantısı. Yan yana sütunlar dikey çizgiyle ayrılır, aralar geniştir (48px). Yan yana sütunlarda etiket, sayı ve not aynı hizadadır; küçük eğilim çizgisi yalnızca anlamlı göstergede. Grafik, sayı, avatar ve satır tıklanır ve ilgili süzülmüş sayfaya götürür; kişiler avatar grubuyla gösterilir. Kabuktaki uyarılar tek satır şerittir. İlk örnek: panel Genel bakış.
- **HQ kartsızdır (karar 2026-12-29):** HQ'nun bütün ekranları açık bölüm düzenindedir. `Block`, `Figures`, `Rows framed`, `Facts`, `TableFrame` ve `DataTable` HQ'da `apps/hq/src/index.css` içindeki `data-slot` kurallarıyla kartsız çizilir; yeni HQ ekranı kendi kutusunu çizmez.
- **Sayfa düzeni (karar 2026-12-27):** İçerik bulunduğu genişliği doldurur; dar bir sütunda bırakılıp yanı boş kalmaz. Arama ile süzgeç tek satırdadır (arama + açılır seçim); süzgeçler alt alta liste olmaz. Sekme başlıkları ikonludur. Artış yeşil, azalış kırmızı okla ve sayıyla gösterilir. Kişinin geçtiği her yerde avatar vardır, tıklanınca kartı açılır. Uzayan listeler sayfalanır. Pencerenin ya da panelin altında sabit duran düğmeler kenara ve zemine yapışmaz, çevresinde boşluk vardır.
- **Önce taslak (karar 2026-12-26):** Yeni ya da yeniden tasarlanan ekran bağlanmadan önce taslak olarak gösterilir: her sekme ve durum, geniş ekranda ve telefonda, gezinerek kontrol edilmiş. Bir taslakta gösterilen özellik sonrakinde düşmez.
- **Tablo:** Liste ve süzme gereken yerde `DataTable`, düz raporda `TableFrame`. Gri çerçeve, beyaz gövde, gri ve yuvarlak köşeli başlık satırı, ince satır çizgisi; başlık yapışkan, satır üzerine gelince `--surface-muted`, seçili satır `--accent-soft`, sayılar sağa hizalı.
- Boş durum: `EmptyState` bileşeni. Token renkli marka SVG illüstrasyonu (people, search, roles, inbox, clear, firms, day, flow, form, publish; yenisi aynı dille çizilir), kısa başlık, bir açıklama cümlesi, en fazla bir eylem (sayfada zaten ana düğme varsa ikincil). İllüstrasyonun bir katmanı yavaşça süzülür; `prefers-reduced-motion` açıkken durur.
- Örnek veri gerçekçi Türkçe: "Ayşe Demir — Kurumsal Satış, İstanbul Merkez", "Maaş avansı · 7.500,00 ₺ · Yönetici onayında".

## 9. Yasaklar (CLAUDE.md ile aynı)

Ortalanmış hero + 3 eş kart + gradyan blob · emoji ikon · her yerde aynı köşe/gölge/gradyan · tek başına Inter/Roboto · lorem ipsum ve "John Doe" · anlamsız animasyon · panellerde mor zemin.

## 10. Teslim öncesi kontrol

- [ ] Yalnızca anlamsal token, sabit hex yok
- [ ] Açık ve koyu temada kontrast tablosu tutuyor
- [ ] Odak halkası görünür, klavye ile tamamlanabiliyor
- [ ] `prefers-reduced-motion` ile hareket kapanıyor
- [ ] 375 / 768 / 1024 / 1440 genişliklerde yatay kaydırma yok
- [ ] Türkçe karakterler ve `tr-TR` sayı/tarih biçimi doğru
