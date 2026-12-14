# Motivera mobil teknik dokümanı

Expo uygulaması (`motivera-mobile` deposu) için backend sözleşmesi. Backend'deki her değişiklik bu klasörü aynı PR'da günceller (CLAUDE.md kural 6).

## Bağlantı

- Supabase URL: `https://ldjvptizivbtorntlgio.supabase.co`, yalnızca yayınlanabilir (publishable) anahtar. `service_role` mobilde asla bulunmaz.
- BFF: `https://api.motivera.app/v1/...` (henüz uç yok). Sağlık kontrolü: `GET /health` → `{ "ok": true }`.

## Veri modeli

Kodda kiracı `tenant`, arayüzde "Firma".

| Tablo | Mobilden erişim | Not |
| --- | --- | --- |
| `tenants` (`id`, `name`, `slug`, `created_at`) | Okuma (yalnızca üyesi olunan firmalar) | Yazma yok |
| `tenant_members` (`tenant_id`, `user_id`, `created_at`) | Okuma (yalnızca kendi firmalarının üyelikleri) | Yazma yok |

Birden fazla `tenants` satırı dönerse firma seçim ekranı gösterilir (karar dokümanı §13).

## Değişiklik günlüğü

- **2026-12-14** — İlk sürüm: `tenants`, `tenant_members` (salt okuma, RLS). BFF `GET /health`.
