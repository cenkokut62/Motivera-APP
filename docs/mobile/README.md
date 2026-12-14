# Motivera mobil teknik dokümanı

Expo uygulaması (`motivera-mobile` deposu) için backend sözleşmesi. Backend'deki her değişiklik bu klasörü aynı PR'da günceller (CLAUDE.md kural 6).

## Bağlantı

- Supabase URL: `https://ldjvptizivbtorntlgio.supabase.co`, yalnızca yayınlanabilir (publishable) anahtar. `service_role` mobilde asla bulunmaz.
- BFF: `https://api.motivera.app/v1/...` (henüz uç yok). Sağlık kontrolü: `GET /health` → `{ "ok": true }`.

## Veri modeli

Kodda kiracı `tenant`, arayüzde "Firma".

| Tablo | Mobilden erişim | Not |
| --- | --- | --- |
| `tenants` (`id`, `name`, `slug`, `status`, `owner_user_id`, `trial_ends_at`, `created_at`) | Okuma (yalnızca üyesi olunan firmalar) | Yazma yok. `status`: `trial`, `active`, `locked`, `anonymization_ready`, `anonymized` |
| `tenant_members` (`tenant_id`, `user_id`, `created_at`) | Okuma (yalnızca kendi firmalarının üyelikleri) | Yazma yok |
| `permissions` (`key`, `module`) | Okuma (tüm katalog) | Anahtarlar İngilizce (`roles.view`); Türkçe etiketler `packages/shared/src/permissions.ts` içinde |
| `roles`, `role_permissions` | Okuma (kendi rolleri; `roles.view` varsa firmanın tüm rolleri) | Mobilde yazma yok |
| `role_assignments` (`tenant_id`, `user_id`, `role_id`, `scope_type`) | Okuma (kendi atamaları) | Şimdilik yalnızca `scope_type = 'tenant'` |

Yetki kontrolü sunucudadır (RLS ve `private.has_permission`); mobil yalnızca arayüzü gizlemek için yetkileri okur. Kilitli firmada (`status = 'locked'`) personelin hiçbir yetkisi yoksa ekran "Firma hesabı askıda" bilgisini gösterir.

Birden fazla `tenants` satırı dönerse firma seçim ekranı gösterilir (karar dokümanı §13).

## Değişiklik günlüğü

- **2026-12-14** — RLS okuma politikaları birleştirildi, indeks eklendi. Mobil sözleşmede değişiklik yok.
- **2026-12-14** — Yetki çekirdeği: `tenants` alanlarına `status`, `owner_user_id`, `trial_ends_at`; yeni `permissions`, `roles`, `role_permissions`, `role_assignments` (salt okuma). Kırıcı değişiklik yok.
- **2026-12-14** — İlk sürüm: `tenants`, `tenant_members` (salt okuma, RLS). BFF `GET /health`.
