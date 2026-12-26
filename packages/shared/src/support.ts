import { phrase } from "./say";
/** One row of rpc support_list. Fields marked HQ are null in the firm panel. */
export interface SupportTicket {
  id: string;
  number: number;
  tenant_id: string;
  tenant_name: string;
  /** HQ */
  tenant_status: string | null;
  subject: string;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  /** Opened by the person who asks (firm panel). */
  mine: boolean;
  opener_name: string | null;
  /** HQ; null when nobody who may answer has the ticket. */
  assignee_id: string | null;
  /** HQ */
  assignee_name: string | null;
  /** HQ: since when the firm waits for an answer. */
  waiting_since: string | null;
  rating: number | null;
  created_at: string;
  last_message_at: string;
  last: { hq: boolean; body: string | null; files: number } | null;
  /** Messages of the other side the person has not read; stops at 100. */
  unread: number;
  /** How far the other side has read. */
  read_at: string | null;
}
export type SupportCategory = keyof typeof SUPPORT_CATEGORIES;
export type SupportPriority = keyof typeof SUPPORT_PRIORITIES;
export type SupportStatus = "open" | "waiting" | "resolved" | "closed";

/** One row of rpc support_messages_of. */
export interface SupportMessage {
  id: string;
  mine: boolean;
  /** Written by the Motivera team. */
  hq: boolean;
  /** null in the firm panel for the team. */
  author_name: string | null;
  internal: boolean;
  body: string | null;
  /** A line about the ticket; body holds the new status or priority. "auto": an automatic message, body is its text. */
  event: "status" | "priority" | "assigned" | "auto" | null;
  event_name: string | null;
  created_at: string;
  files: { path: string; name: string; mime: string; size: number }[] | null;
}

export const SUPPORT_CATEGORIES = {
  question: "Soru",
  problem: "Sorun bildirimi",
  billing: "Abonelik ve ödeme",
  request: "Öneri veya istek",
};
export const SUPPORT_PRIORITIES = {
  low: "Düşük",
  normal: "Normal",
  high: "Yüksek",
  urgent: "Acil",
};
/** The same status read from each side. */
export const SUPPORT_STATUS: Record<SupportStatus, { firm: string; hq: string }> = {
  open: { firm: "Yanıt bekleniyor", hq: "Yanıt bekliyor" },
  waiting: { firm: "Yanıtlandı", hq: "Firma bekleniyor" },
  resolved: { firm: "Çözüldü", hq: "Çözüldü" },
  closed: { firm: "Kapatıldı", hq: "Kapatıldı" },
};
export const SUPPORT_TEAM = "Motivera Destek";

/**
 * What HQ may put into an automatic message (filled in by private.support_auto_text) and into a reply template
 * (filled in here).
 */
export const SUPPORT_TEXT_FIELDS: Record<string, { label: string; sample: string }> = {
  "{{ad}}": { label: "Kişinin adı", sample: "Selin" },
  "{{numara}}": { label: "Kayıt numarası", sample: "1042" },
  "{{konu}}": { label: "Konu", sample: "İzin bakiyesi yanlış görünüyor" },
  "{{firma}}": { label: "Firma adı", sample: "Ege Gıda" },
};
/** The text with the values of a ticket, or with sample values. */
export function supportText(
  body: string,
  t?: Pick<SupportTicket, "opener_name" | "number" | "subject" | "tenant_name">,
): string {
  const values: Record<string, string> | undefined = t && {
    // Everything but the surname.
    "{{ad}}": t.opener_name?.split(" ").slice(0, -1).join(" ") || "değerli kullanıcımız",
    "{{numara}}": String(t.number),
    "{{konu}}": t.subject,
    "{{firma}}": t.tenant_name,
  };
  return body.replace(
    /\{\{.*?\}\}/g,
    (f) => (values ? values[f] : SUPPORT_TEXT_FIELDS[f]?.sample) ?? f,
  );
}

/** A length of time in the largest unit that says it: "25 dk", "3 sa 10 dk", "2 gün 4 sa". */
export function supportDuration(seconds: number | null): string {
  if (seconds === null) return "–";
  const min = Math.round(seconds / 60);
  if (min < 1) return "1 dk'dan az";
  const [big, small, unit, sub] =
    min < 60
      ? [min, 0, "dk", ""]
      : min < 1440
        ? [Math.floor(min / 60), min % 60, "sa", "dk"]
        : [Math.floor(min / 1440), Math.floor((min % 1440) / 60), "gün", "sa"];
  return small ? `${big} ${unit} ${small} ${sub}` : `${big} ${unit}`;
}

/** The answer that asks a firm to open its panel to the team; the person can change it before sending. */
export const SUPPORT_ACCESS_REQUEST = (address: string) =>
  `Merhaba, sorunu yerinde inceleyebilmemiz için panelinize girmemize izin vermeniz gerekiyor.

Şu sayfada süreyi seçip "Erişimi aç" düğmesine basmanız yeterli:
${address}

Girişlerimizi ve yaptığımız işlemleri aynı sayfada görürsünüz, erişimi istediğiniz an kapatabilirsiniz. Ücret, kimlik ve sağlık bilgileri bize kapalıdır. Bu sayfayı açma yetkiniz yoksa mesajı firmanızın yetkilisine iletebilirsiniz.`;

/** A text of the team for answers, chosen with "/". */
export interface SupportTemplate {
  id: string;
  title: string;
  body: string;
}
/** "/" at the start of a word and what is typed after it, right before the caret. */
export function slashQuery(before: string): { at: number; query: string } | null {
  const m = /(?:^|\s)\/((?! )[^\n/]{0,60})$/.exec(before);
  return m && { at: before.length - m[1]!.length - 1, query: m[1]! };
}

export function supportEventText(m: SupportMessage): string {
  const unknown = phrase("Eski kullanıcı");
  const by = m.author_name ?? (m.hq ? SUPPORT_TEAM : unknown);
  const name = m.event_name ?? unknown;
  if (m.event === "assigned")
    return m.author_name
      ? phrase("{by} kaydı atadı: {name}", { by, name })
      : phrase("Otomatik atandı: {name}", { name });
  if (m.event === "priority") {
    const priority = SUPPORT_PRIORITIES[m.body as SupportPriority];
    return phrase("{by} önceliği değiştirdi: {priority}", {
      by,
      priority: priority ? phrase(priority) : (m.body ?? ""),
    });
  }
  switch (m.body) {
    case "resolved":
      return phrase("{by} kaydı çözüldü olarak işaretledi", { by });
    case "closed":
      return phrase("{by} kaydı kapattı", { by });
    case "auto_closed":
      return phrase("Yeni mesaj yazılmadığı için kayıt kendiliğinden kapandı");
    case "waiting":
      return phrase("{by} kaydı firma yanıtı bekleniyor olarak işaretledi", { by });
    default:
      return phrase("{by} kaydı yeniden açtı", { by });
  }
}
