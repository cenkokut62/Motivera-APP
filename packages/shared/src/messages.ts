// Messages on a screen: team chat (panel) and support tickets (panel, hq).
import { phrase, sayLocale } from "./say";

export interface MessageFile {
  path: string;
  name: string;
  mime: string;
  size: number;
}
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Allowed types by extension (browsers leave file.type empty for some). Mirrors the chat-files and support-files buckets. */
export const FILE_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const extension = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

export function fileProblem(file: Pick<File, "name" | "size">): string | null {
  const name = file.name;
  if (!(extension(name) in FILE_TYPES))
    return phrase(
      "{name}: bu dosya türü gönderilemez. PDF, görsel, Office, TXT ve CSV gönderebilirsiniz.",
      { name },
    );
  if (file.size === 0) return phrase("{name}: dosya boş.", { name });
  if (file.size > MAX_FILE_BYTES) return phrase("{name}: dosya 20 MB'tan büyük.", { name });
  return null;
}

export function fileSize(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  if (mb < 1) return `${Math.ceil(bytes / 1024)} KB`;
  return mb < 1024
    ? `${mb.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`
    : `${(mb / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} GB`;
}

/** Microseconds of a server timestamp: two messages can share a millisecond. */
export function micros(iso: string): number {
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? "";
  return Math.floor(Date.parse(iso) / 1000) * 1e6 + Number(fraction.padEnd(6, "0").slice(0, 6));
}

/** Loaded messages (oldest first) with a fresh newest-first page merged in. */
export function mergeLatest<T extends { id: string; created_at: string }>(
  old: T[],
  page: T[],
  limit: number,
): T[] {
  const fresh = [...page].reverse();
  const first = fresh[0];
  if (!first) return [];
  const newest = old.at(-1);
  // More new messages than one page: what lies between is unknown, so start again from the page.
  if (
    page.length === limit &&
    newest &&
    micros(first.created_at) > micros(newest.created_at) &&
    !old.some((m) => m.id === first.id)
  )
    return fresh;
  return [...old.filter((m) => micros(m.created_at) < micros(first.created_at)), ...fresh];
}

/** Text split into plain parts and web links. */
export function linkParts(text: string): { text: string; href?: string }[] {
  return text
    .split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]}'])/g)
    .filter(Boolean)
    .map((t) => (/^https?:\/\//.test(t) ? { text: t, href: t } : { text: t }));
}

// In the screen's language, which is known only once the app has started.
const date = (value: string | Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(sayLocale(), options).format(new Date(value));
export const clock = (iso: string) => date(iso, { hour: "2-digit", minute: "2-digit" });

function daysAgo(iso: string, now: Date) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(now) - day(new Date(iso))) / 86_400_000);
}
export function dayLabel(iso: string, now = new Date()): string {
  const ago = daysAgo(iso, now);
  if (ago === 0) return phrase("Bugün");
  if (ago === 1) return phrase("Dün");
  return new Date(iso).getFullYear() === now.getFullYear()
    ? date(iso, { day: "numeric", month: "long", weekday: "long" })
    : date(iso, { dateStyle: "long" });
}
export function listTime(iso: string, now = new Date()): string {
  const ago = daysAgo(iso, now);
  if (ago === 0) return clock(iso);
  return ago === 1 ? phrase("Dün") : date(iso, { day: "numeric", month: "short" });
}
