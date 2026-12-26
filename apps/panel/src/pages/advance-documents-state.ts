import { t } from "@motivera/ui/i18n";
/** public.advance_document_state */
export interface DocumentState {
  run_id: string;
  tenant_id: string;
  status: "waiting" | "uploaded" | "seen";
  due_on: string;
  own: boolean;
  can_upload: boolean;
  can_delete: boolean;
  consent: { version: number; body: string; given: boolean } | null;
  documents: { id: string; mime: string; size: number; created_at: string }[];
}

export const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const ACCEPTED = Object.keys(EXTENSIONS).join(",");

/** Why this file cannot be sent, in words for the person; null when it can. The database checks again. */
export function fileProblem(file: { type: string; size: number }): string | null {
  if (!EXTENSIONS[file.type]) return t("PDF ya da fotoğraf (JPG, PNG, WEBP) yükleyin.");
  if (file.size === 0) return t("Dosya boş.");
  if (file.size > 5 * 1024 * 1024) return t("Dosya 5 MB'den büyük.");
  return null;
}

/** The one sentence shown to everyone; it never says why nothing was uploaded. */
export function documentLine(
  state: Pick<DocumentState, "status" | "own" | "can_upload">,
  due: string,
): string {
  if (state.status === "seen") return t("Belge yetkili tarafından görüldü.");
  if (state.status === "uploaded") return t("Belge yüklendi.");
  if (!state.own) return t("Belge bekleniyor. Son gün {due}.", { due });
  return state.can_upload
    ? t("Belgeyi {due} gününe kadar yükleyin ya da yetkiliye gösterin.", { due })
    : t("Belgeyi {due} gününe kadar yetkiliye gösterin.", { due });
}

export async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

export const toBlob = (base64: string, type: string): Blob =>
  new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type });
