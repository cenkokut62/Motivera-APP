import { t } from "@motivera/ui/i18n";
import { PERMISSIONS, type PermissionKey } from "@motivera/shared";

/** Modules under the headings a firm thinks in; a test keeps every module listed here. */
export const AREAS: [string, string[]][] = [
  [
    t("İnsan kaynakları"),
    ["employees", "org", "checklists", "calendars", "assets", "advances", "performance"],
  ],
  [t("İletişim"), ["announcements", "documents", "surveys", "chat"]],
  [t("Onay kuralları"), ["flows", "policies"]],
  [t("Yönetim"), ["panel", "roles", "members", "settings", "audit", "api"]],
];

/** Opening these shows or changes pay, health or discipline data. */
export const SENSITIVE = /^employees\.(payroll|special|discipline)\./;

/**
 * What a module switch changes: only what the viewer holds, and never switching a
 * sensitive permission on. Switching off takes the sensitive ones too.
 */
export const bulkKeys = (
  keys: PermissionKey[],
  held: ReadonlySet<PermissionKey>,
  may: (key: PermissionKey) => boolean,
  on: boolean,
) => keys.filter((k) => may(k) && held.has(k) !== on && !(on && SENSITIVE.test(k)));

export const ALL_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];
