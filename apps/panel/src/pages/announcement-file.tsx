import { contentProblem } from "@motivera/shared";
import { type DropFile, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { supabase } from "../lib/supabase";

export const ANNOUNCEMENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export const MAX_FILES = 5;
const MAX_BYTES = 10 * 1024 * 1024;

/** A file of the announcement being written: chosen now (`file`) or already stored (`path`). */
export interface Attachment extends DropFile {
  file?: File;
  path?: string;
}

const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

export function chosenFile(file: File): Attachment {
  return {
    key: crypto.randomUUID(),
    name: file.name,
    size: file.size,
    state: "ready",
    file,
    error:
      file.size > MAX_BYTES
        ? t("Yüklenemedi: 10 MB sınırını aşıyor")
        : !ANNOUNCEMENT_TYPES[extOf(file.name)]
          ? t("Yüklenemedi: bu dosya türü eklenemiyor")
          : undefined,
  };
}

/** Uploads one chosen file under the announcement; its stored path, or why it could not be sent. */
export async function uploadAttachment(
  tenantId: string,
  id: string,
  file: File,
): Promise<{ path: string } | { problem: string; retry?: boolean }> {
  const ext = extOf(file.name);
  const problem = await contentProblem(file, file.name);
  if (problem) return { problem };
  const path = `${tenantId}/${id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage
    .from("announcement-files")
    .upload(path, file, { contentType: ANNOUNCEMENT_TYPES[ext] });
  return up.error ? { problem: t("Yüklenemedi. Yeniden deneyin."), retry: true } : { path };
}

export async function downloadAttachment(file: { path: string; name: string }) {
  const { data, error } = await supabase.storage
    .from("announcement-files")
    .createSignedUrl(file.path, 60, { download: file.name });
  if (error) return toast.error(t("Dosya açılamadı"));
  const a = document.createElement("a");
  a.href = data.signedUrl;
  a.click();
}
