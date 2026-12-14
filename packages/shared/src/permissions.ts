// Permission keys: <module>.<action> (English, decision doc §5). Labels are what the UI shows.
// The DB catalog (public.permissions) is seeded from this list; sync.test.ts keeps both equal.
export const PERMISSIONS = {
  "panel.access": { module: "panel", label: "Firma paneline giriş" },
  "roles.view": { module: "roles", label: "Rolleri görüntüle" },
  "roles.create": { module: "roles", label: "Rol oluştur" },
  "roles.edit": { module: "roles", label: "Rol düzenle" },
  "roles.delete": { module: "roles", label: "Rol sil" },
  "members.view": { module: "members", label: "Yetkilileri görüntüle" },
  "members.invite": { module: "members", label: "Yetkili davet et" },
  "members.edit": { module: "members", label: "Yetkiliye rol ata veya rolünü kaldır" },
  "members.remove": { module: "members", label: "Yetkiliyi firmadan çıkar" },
  "settings.edit": { module: "settings", label: "Firma ayarlarını düzenle" },
  "audit.view": { module: "audit", label: "Denetim kaydını görüntüle" },
} as const satisfies Record<string, { module: string; label: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;

export const MODULE_LABELS: Record<string, string> = {
  panel: "Panel",
  roles: "Roller",
  members: "Yetkililer",
  settings: "Firma ayarları",
  audit: "Denetim kaydı",
};
