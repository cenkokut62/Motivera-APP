# Motivera Tasarım Sistemi — MASTER

Tek gerçek kaynak. Sayfaya özel kural gerekirse `pages/<sayfa>.md` açılır ve yalnızca farkı yazar. Token'ların kodu: `packages/ui/src/tokens.css`. Bu dosyadaki değer ile kod çelişirse kod düzeltilir.

## 1. Yön

Motivera bir iş aracıdır: İK uzmanı günde saatlerce talep, onay ve personel kartı arasında gezinir. Arayüz **sakin, yoğun ve net** olur. Mor yalnızca vurgudur (birincil eylem, seçili durum, odak); zemin lacivert-nötr ve beyazdır. Gradyan yalnızca logoda ve tanıtım sitesindeki tek bir marka anında kullanılır, panellerde kullanılmaz.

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

Nötrler lacivert tonlu gridir (saf gri değil): `#FAF9FD`, `#F4F3F9`, `#E7E6F0`, `#D9D8E6`, `#8D90A6`, `#5B6178`, `#2A3150`, `#0A1433`, `#060B24`.

### 2.2 Anlamsal (semantic) — bileşenler yalnızca bunları kullanır

| Rol | Açık | Koyu | Kontrast (ölçüldü) |
| --- | --- | --- | --- |
| `--background` | `#FFFFFF` | `#060B24` | — |
| `--surface` (kart, menü) | `#FAF9FD` | `#0A1433` | — |
| `--surface-muted` | `#F4F3F9` | `#111B3E` | — |
| `--foreground` | `#06123C` | `#E8E9F2` | 18.1:1 · 15.0:1 |
| `--foreground-muted` | `#5B6178` | `#9BA1BA` | 6.1:1 · 7.1:1 |
| `--border` | `#E7E6F0` | `#1F2A4D` | dekoratif |
| `--border-strong` (girdi kenarı) | `#8D90A6` | `#727A99` | 3.2:1 · 4.0:1+ (UI bileşeni ≥3:1) |
| `--primary` | `#6956E5` | `#A474E8` | beyaz metin 5.2:1 · lacivert metin 5.4:1 |
| `--primary-hover` | `#5846C0` | `#CA85EA` | 6.9:1 |
| `--on-primary` | `#FFFFFF` | `#06123C` | |
| `--accent-soft` (seçili satır, rozet) | `#F1E6FB` | `#2A1F5C` | |
| `--on-accent-soft` | `#3C2B87` | `#E6C5F6` | 7.3:1+ |
| `--ring` | `#6956E5` | `#CA85EA` | |
| `--danger` | `#B42318` | `#F97066` | 6.6:1 · 6.5:1 |
| `--success` | `#067647` | `#47CD89` | 5.7:1 · 8.9:1 |
| `--warning` | `#B54708` | `#FDB022` | 5.4:1 · 9.8:1 |

Kurallar:
- Koda hex yazılmaz; yalnızca anlamsal token. Yeni renk gerekiyorsa önce bu tabloya eklenir.
- Durum renkleri (onaylandı/reddedildi/bekliyor) asla tek başına anlam taşımaz: metin etiketi veya ikonla birlikte.
- Koyu temada mor açılır (`#A474E8`) çünkü `#6956E5` lacivert zeminde 4.5:1'i geçmez.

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
- Panel kabuğu (`AppShell`, karar 2026-12-23): menü doğrudan `--canvas` zeminin üzerindedir. Sayfa, yanında tek bir yuvarlak çerçevede (`--surface`, `22px`) durur ve o çerçevenin içinde kayar; üst çubuk sabit kalır. 1024px altında çerçeve yoktur, sayfa ekranı doldurur ve menü yandan açılır.
- Kenar menü: sayfalar akordiyon gruplardadır, aynı anda tek grup açılır ve açılan sayfanın grubu kendiliğinden açık gelir. Görünür tek sayfası kalan grup, grup olarak değil sayfanın kendisi olarak görünür. Etkin sayfa `--primary` zeminlidir. Üstte firma, altta hesap menüsü bulunur; sohbet ve bildirim üst çubuktadır.
- Tam boy sayfalar (sohbet, destek) büyük ekranda `lg:flex-1` ile çerçeveyi doldurur; yapışkan yan sütun `lg:top-6` kullanır.
- Girdi ve butonlar 40px, açık çizgi (`--border-input`) ve yumuşak gölgeyle.
- Panel yoğunluğu: tablo satırı 40px (kompakt 32px), kart iç boşluğu 16px, sayfa kenarı 24px (mobil 16px).
- Köşe her yerde aynı değil — bilinçli kademe: girdi ve buton `10px`, kart ve menü `14px`, menü satırı `11px`, diyalog ve içerik kartı `18px`, sayfa çerçevesi `22px`, avatar ve rozet tam yuvarlak. Tablo hücreleri köşesiz.
- Gölgeler marka morunun tonuyla yumuşatılmıştır (gri değil): `--shadow-control` girdi ve buton, `--shadow-shell` içerik kartları, `--shadow-pop` açılır katmanlar, `--shadow-dialog` diyalog. Yeni gölge değeri yazma, bu token'ları kullan.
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

- Tek ikon seti (lucide), çizgi stili, 1.5px kalınlık, 16/20px. Emoji ikon, "Sparkles" ve anlam taşımayan süs ikonu yasak.
- **İkon kullanımı (karar 2026-12-23):** Panellerde her modülün, göstergenin ve durumun ikonu vardır; blok başlığı, gösterge ve liste satırı ikonuyla gösterilir. Bir modülün ikonu tektir: menüde neyse her sayfada odur (panel: `apps/panel/src/lib/module-icons.ts`). İkon metnin yanında durur, onun yerine geçmez ve `aria-hidden` olur.
- İkon zemini `IconTile` ile çizilir. Ton anlam taşır: `accent` blok başlığı ve gösterge, `neutral` sıradan satır, `success` / `warning` / `danger` yalnızca durum.
- **İllüstrasyon (karar 2026-12-23):** Karşılama alanında (`Page` bileşeninin `illustration` özelliği, yalnızca başlangıç sayfaları) ve boş ya da "her şey yolunda" durumlarında kullanılır. Bir blokta en fazla bir tane; dolu listenin yanına konmaz. Karşılama kartı sıradan karttır: mor zemin ve gradyan yok, telefonda çizim gizlenir.
- Başlangıç sayfaları açık kaldıkça dakikada bir yenilenir (`usePolled`); değişen sayı bir kez kısa girişle belirir.
- Logo ve amblem `brand/` içinden olduğu gibi kullanılır, yeniden çizilmez. Açık zeminde `motivera-logo-on-light.svg`, koyu zeminde `motivera-logo-on-dark.svg`.
- Avatar yoksa baş harf + lacivert-mor aralığında deterministik zemin (kişi kimliğinden türetilir).

## 8. Bileşen kuralları (shadcn/ui özelleştirme)

- shadcn bileşenleri varsayılan haliyle bırakılmaz: renk, köşe, yoğunluk bu dosyadaki token'lara bağlanır.
- Birincil buton sayfada en fazla bir tane. İkincil: kenarlıklı nötr. Tehlikeli eylem: `--danger` + onay diyaloğu.
- **Onay diyaloğu (`ConfirmDialog`, karar 2026-12-17):** Başlık bir sorudur ("… silinsin mi?", "… açılsın mı?"). Sonuçlar "Ne olacak" altında kısa maddelerle yazılır, paragraf yazılmaz. Gerekçe veya hukuki dayanak ayrı bir not satırıdır. Kişisel veriyi açan, veri silen veya personele gösterilecek metni yayınlayan işlemlerde "Okudum, anladım" kutusu işaretlenmeden düğme çalışmaz. Düğme fiil söyler ("Alanı sil", "Firmada aç"); "Tamam", "Evet" kullanılmaz.
- Tablo: yapışkan başlık, satır üzerine gelince `--surface-muted`, seçili satır `--accent-soft`, sayılar sağa hizalı.
- Boş durum: `EmptyState` bileşeni. Token renkli marka SVG illüstrasyonu (people, search, roles, inbox, clear, firms, day; yenisi aynı dille çizilir), kısa başlık, bir açıklama cümlesi, en fazla bir eylem (sayfada zaten ana düğme varsa ikincil). İllüstrasyonun bir katmanı yavaşça süzülür; `prefers-reduced-motion` açıkken durur.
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
