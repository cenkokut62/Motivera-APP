export interface ChatFile {
  path: string;
  name: string;
  mime: string;
  size: number;
}
export interface ChatMessage {
  id: string;
  author_id: string | null;
  author_name: string | null;
  body: string | null;
  event: "created" | "renamed" | "added" | "removed" | "left" | null;
  event_name: string | null;
  /** Server text with microseconds; send it back unchanged, a JS date would round it down. */
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  reply: { id: string; author: string | null; body: string | null; deleted: boolean } | null;
  files: ChatFile[] | null;
}

export const UNKNOWN_PERSON = "Eski kullanıcı";
export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** Allowed types by extension (browsers leave file.type empty for some). Mirrors the chat-files bucket. */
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
  if (!(extension(file.name) in FILE_TYPES))
    return `${file.name}: bu dosya türü gönderilemez. PDF, görsel, Office, TXT ve CSV gönderebilirsiniz.`;
  if (file.size === 0) return `${file.name}: dosya boş.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name}: dosya 20 MB'tan büyük.`;
  return null;
}

export function fileSize(bytes: number): string {
  const mb = bytes / 1024 / 1024;
  return mb >= 1
    ? `${mb.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Microseconds of a server timestamp: two messages can share a millisecond. */
export function micros(iso: string): number {
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? "";
  return Math.floor(Date.parse(iso) / 1000) * 1e6 + Number(fraction.padEnd(6, "0").slice(0, 6));
}

/** Loaded messages (oldest first) with a fresh newest-first page merged in. */
export function mergeLatest(old: ChatMessage[], page: ChatMessage[], limit: number): ChatMessage[] {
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

export function eventText(m: ChatMessage, mine: boolean): string {
  const who = mine ? "Siz" : (m.author_name ?? UNKNOWN_PERSON);
  const other = m.event_name ?? UNKNOWN_PERSON;
  // "Siz" takes the second person plural ending.
  const end = mine ? "nız" : "";
  switch (m.event) {
    case "created":
      return mine ? "Grubu kurdunuz" : `${who} grubu kurdu`;
    case "renamed":
      return mine ? `Grubun adını "${m.body}" yaptınız` : `${who} grubun adını "${m.body}" yaptı`;
    case "added":
      return `${who} gruba ekledi${end && "niz"}: ${other}`;
    case "removed":
      return `${who} gruptan çıkardı${end}: ${other}`;
    default:
      return `${who} gruptan ayrıldı${end}`;
  }
}

export function previewText(
  last: {
    mine: boolean;
    author: string | null;
    body: string | null;
    deleted: boolean;
    files: number;
  },
  direct: boolean,
): string {
  const text = last.deleted
    ? "Mesaj silindi"
    : (last.body ?? (last.files > 1 ? `${last.files} dosya` : "Dosya"));
  if (last.mine) return `Siz: ${text}`;
  return direct ? text : `${(last.author ?? UNKNOWN_PERSON).split(" ")[0]}: ${text}`;
}

const time = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });
const shortDay = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
const longDay = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  weekday: "long",
});
const longDayYear = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
export const clock = (iso: string) => time.format(new Date(iso));

function daysAgo(iso: string, now: Date) {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(now) - day(new Date(iso))) / 86_400_000);
}
export function dayLabel(iso: string, now = new Date()): string {
  const ago = daysAgo(iso, now);
  if (ago === 0) return "Bugün";
  if (ago === 1) return "Dün";
  const d = new Date(iso);
  return (d.getFullYear() === now.getFullYear() ? longDay : longDayYear).format(d);
}
export function listTime(iso: string, now = new Date()): string {
  const ago = daysAgo(iso, now);
  return ago === 0 ? clock(iso) : ago === 1 ? "Dün" : shortDay.format(new Date(iso));
}
