import { msg, t } from "@motivera/ui/i18n";
export const DOC_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
export const DOC_KINDS = [
  msg("Kimlik"),
  msg("Diploma"),
  msg("İş sözleşmesi"),
  msg("Sağlık raporu"),
  msg("Adli sicil"),
  msg("Ehliyet"),
];

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** What the screen calls a stored document type. */
export const kindLabel = (kind: string) =>
  kind === "Kimlik" ? t("Kimlik", undefined, "document") : t(kind);

/** A typed type in the screen's language goes back to the stored Turkish one. */
export const storedKind = (typed: string) =>
  DOC_KINDS.find((k) => kindLabel(k) === typed.trim()) ?? typed.trim();

/** Why a file cannot be uploaded, in Turkish; null when it can. */
export function fileProblem(f: { type: string; size: number }): string | null {
  if (!(DOC_MIME as readonly string[]).includes(f.type))
    return t("Yalnızca PDF, JPEG, PNG veya WebP yüklenebilir");
  if (f.size === 0) return t("Dosya boş");
  if (f.size > DOC_MAX_BYTES) return t("Dosya en fazla 10 MB olabilir");
  return null;
}

/** Storage path `{tenant}/{employee}/{uuid}.{ext}`, the shape the database policies read. */
export function docPath(tenantId: string, employeeId: string, mime: string): string {
  return `${tenantId}/${employeeId}/${crypto.randomUUID()}.${EXT[mime] ?? "pdf"}`;
}

/** Days until a date (negative when past); null without a date. */
export function daysLeft(validUntil: string | null, today = new Date()): number | null {
  if (!validUntil) return null;
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const [y, m, d] = validUntil.split("-").map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - a) / 86_400_000);
}
