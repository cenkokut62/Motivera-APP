import { msg } from "@motivera/ui/i18n";
import { type Audience, AUDIENCES } from "./audience";

export const KINDS = [
  "general",
  "hr",
  "operations",
  "policy",
  "urgent",
  "training",
  "event",
  "birthday",
  "hire",
  "anniversary",
] as const;
export type Kind = (typeof KINDS)[number];
/** Birthday, new hire and anniversary come from the staff cards (celebrations); nobody writes them by hand. */
export const MANUAL_KINDS = KINDS.slice(0, 7);
export const KIND_LABEL: Record<Kind, string> = {
  general: "Genel / Şirket İçi",
  hr: "İnsan Kaynakları",
  operations: "Operasyon",
  policy: "Politika ve Prosedür",
  urgent: "Acil / Önemli",
  training: "Eğitim",
  event: "Etkinlik",
  birthday: "Doğum Günü",
  hire: "Aramıza Yeni Katılan",
  anniversary: "Çalışma Yıl Dönümü",
};
/** An unknown or missing type shows the general cover. */
export const asKind = (k: unknown): Kind =>
  (KINDS as readonly unknown[]).includes(k) ? (k as Kind) : "general";
/** Policies and urgent notices usually need a confirmation; the form starts with it on (the person can change it). */
export const defaultAck = (k: Kind) => k === "policy" || k === "urgent";

export const STATUS_LABEL: Record<string, string> = {
  draft: msg("Taslak"),
  scheduled: msg("Zamanlandı"),
  published: msg("Yayında"),
  archived: msg("Arşivde"),
};

/** "12 / 40 okudu" style summary for the manager's list. */
export function readSummary(a: {
  recipients: number;
  read: number;
  acked: number;
  require_ack: boolean;
}) {
  if (a.recipients === 0) return "";
  const base = `${a.read} / ${a.recipients} okudu`;
  return a.require_ack ? `${base} · ${a.acked} onayladı` : base;
}

export const BODY_MAX = 5000;

/** Links in announcements: web pages and mail only (never javascript: or data:). Null when not allowed. */
export function safeUrl(url: string): string | null {
  const u = url.trim();
  if (!u || /\s/.test(u)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
  try {
    const parsed = new URL(withScheme);
    return ["http:", "https:", "mailto:"].includes(parsed.protocol) ? withScheme : null;
  } catch {
    return null;
  }
}

export interface PollDraft {
  question: string;
  options: string[];
  multiple: boolean;
  anonymous: boolean;
}
export const percent = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
export function pollProblem(p: PollDraft): string | null {
  const options = p.options.map((o) => o.trim());
  if (!p.question.trim()) return "Anket sorusunu yazın";
  if (options.some((o) => !o)) return "Boş anket seçeneğini doldurun ya da silin";
  if (new Set(options).size < options.length) return "Anket seçenekleri birbirinden farklı olmalı";
  return null;
}

/** Why the draft cannot be saved yet, or null. */
export function draftProblem(d: {
  title: string;
  body: string;
  audience: Audience;
  targets: string[];
  poll?: PollDraft | null;
}): string | null {
  if (!d.title.trim()) return "Başlık yazın";
  if (!d.body.trim()) return "Duyuru metnini yazın";
  if (d.body.length > BODY_MAX) return `Metin en çok ${BODY_MAX} karakter olabilir`;
  if (d.audience !== "all" && d.targets.length === 0)
    return `En az bir ${AUDIENCES[d.audience].unit} seçin`;
  return d.poll ? pollProblem(d.poll) : null;
}
