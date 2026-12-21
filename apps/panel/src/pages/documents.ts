export const DOC_MIME = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
export const DOC_KINDS = [
  "Kimlik",
  "Diploma",
  "İş sözleşmesi",
  "Sağlık raporu",
  "Adli sicil",
  "Ehliyet",
];

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Why a file cannot be uploaded, in Turkish; null when it can. */
export function fileProblem(f: { type: string; size: number }): string | null {
  if (!(DOC_MIME as readonly string[]).includes(f.type))
    return "Yalnızca PDF, JPEG, PNG veya WebP yüklenebilir";
  if (f.size === 0) return "Dosya boş";
  if (f.size > DOC_MAX_BYTES) return "Dosya en fazla 10 MB olabilir";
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
