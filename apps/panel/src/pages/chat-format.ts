import type { MessageFile } from "@motivera/shared";

export {
  FILE_TYPES,
  MAX_FILES,
  MAX_FILE_BYTES,
  clock,
  dayLabel,
  extension,
  fileProblem,
  fileSize,
  linkParts,
  listTime,
  mergeLatest,
  micros,
} from "@motivera/shared";
export type { MessageFile as ChatFile } from "@motivera/shared";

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
  files: MessageFile[] | null;
}

export const UNKNOWN_PERSON = "Eski kullanıcı";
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
