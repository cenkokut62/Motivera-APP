import { t } from "@motivera/ui/i18n";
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
  event:
    | "created"
    | "renamed"
    | "added"
    | "removed"
    | "left"
    | "about"
    | "photo"
    | "admin"
    | "unadmin"
    | "settings"
    | null;
  event_name: string | null;
  /** Server text with microseconds; send it back unchanged, a JS date would round it down. */
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  reply: { id: string; author: string | null; body: string | null; deleted: boolean } | null;
  files: MessageFile[] | null;
}

export const UNKNOWN_PERSON = t("Eski kullanıcı");
export function eventText(m: ChatMessage, mine: boolean): string {
  const who = m.author_name ?? UNKNOWN_PERSON;
  const other = m.event_name ?? UNKNOWN_PERSON;
  // Whole sentences: "Siz" takes its own verb ending, and other languages conjugate too.
  switch (m.event) {
    case "created":
      return mine ? t("Grubu kurdunuz") : t("{who} grubu kurdu", { who });
    case "renamed":
      return mine
        ? t('Grubun adını "{body}" yaptınız', { body: m.body ?? "" })
        : t('{who} grubun adını "{body}" yaptı', { who, body: m.body ?? "" });
    case "added":
      return mine
        ? t("Siz gruba eklediniz: {other}", { other })
        : t("{who} gruba ekledi: {other}", { who, other });
    case "removed":
      return mine
        ? t("Siz gruptan çıkardınız: {other}", { other })
        : t("{who} gruptan çıkardı: {other}", { who, other });
    case "about":
      return mine
        ? t("Grup açıklamasını değiştirdiniz")
        : t("{who} grup açıklamasını değiştirdi", { who });
    case "photo":
      return mine
        ? t("Grup fotoğrafını değiştirdiniz")
        : t("{who} grup fotoğrafını değiştirdi", { who });
    case "settings":
      return mine
        ? t("Grup izinlerini değiştirdiniz")
        : t("{who} grup izinlerini değiştirdi", { who });
    // No "who": the last admin leaving hands the group on without choosing anybody.
    case "admin":
      return t("{other} artık yönetici", { other });
    case "unadmin":
      return t("{other} artık yönetici değil", { other });
    default:
      return mine ? t("Siz gruptan ayrıldınız") : t("{who} gruptan ayrıldı", { who });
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
    ? t("Mesaj silindi")
    : (last.body ?? (last.files > 1 ? t("{count} dosya", { count: last.files }) : t("Dosya")));
  if (last.mine) return t("Siz: {text}", { text });
  return direct ? text : `${(last.author ?? UNKNOWN_PERSON).split(" ")[0]}: ${text}`;
}
