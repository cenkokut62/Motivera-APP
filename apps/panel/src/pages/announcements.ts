import { msg, t } from "@motivera/ui/i18n";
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
  general: t("Genel / Şirket İçi"),
  hr: t("İnsan Kaynakları"),
  operations: t("Operasyon"),
  policy: t("Politika ve Prosedür"),
  urgent: t("Acil / Önemli"),
  training: t("Eğitim", undefined, "training"),
  event: t("Etkinlik"),
  birthday: t("Doğum Günü"),
  hire: t("Aramıza Yeni Katılan"),
  anniversary: t("Çalışma Yıl Dönümü"),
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
  const base = t("{read} / {recipients} okudu", { read: a.read, recipients: a.recipients });
  return a.require_ack ? t("{base} · {acked} onayladı", { base, acked: a.acked }) : base;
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
  if (!p.question.trim()) return t("Anket sorusunu yazın");
  if (options.some((o) => !o)) return t("Boş anket seçeneğini doldurun ya da silin");
  if (new Set(options).size < options.length)
    return t("Anket seçenekleri birbirinden farklı olmalı");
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
  if (!d.title.trim()) return t("Başlık yazın");
  if (!d.body.trim()) return t("Duyuru metnini yazın");
  if (d.body.length > BODY_MAX) return t("Metin en çok {BODY_MAX} karakter olabilir", { BODY_MAX });
  if (d.audience !== "all" && d.targets.length === 0) return AUDIENCES[d.audience].missing;
  return d.poll ? pollProblem(d.poll) : null;
}

/** Minutes to read a text, at about 180 words a minute. */
export const readingMinutes = (body: string) =>
  Math.max(1, Math.ceil(body.split(/\s+/).filter(Boolean).length / 180));

export interface ReportRow {
  employee_id: string;
  full_name: string;
  read_at: string | null;
  acked_at: string | null;
  /** Was not in the audience when it was published. */
  late: boolean;
  department: string | null;
}

/** Read share per department, best first; late joiners do not count. */
export function departmentStats(rows: ReportRow[]) {
  const by = new Map<string | null, { read: number; total: number }>();
  for (const r of rows) {
    if (r.late) continue;
    const d = by.get(r.department) ?? { read: 0, total: 0 };
    d.total += 1;
    if (r.read_at) d.read += 1;
    by.set(r.department, d);
  }
  return [...by]
    .map(([name, d]) => ({ name, ...d, share: percent(d.read, d.total) }))
    .sort((a, b) => b.share - a.share || b.total - a.total);
}

const HOUR = 3_600_000;
const STEPS = [0.25, 1, 2, 4, 8, 24, 72, 168, 720].map((h) => h * HOUR);

/** How many had read it by each step after publishing; the last point is `now`. */
export function readTimeline(rows: ReportRow[], publishedAt: string, now = Date.now()) {
  const from = new Date(publishedAt).getTime();
  const reads = rows
    .filter((r) => !r.late && r.read_at)
    .map((r) => new Date(r.read_at!).getTime() - from);
  const age = Math.max(0, now - from);
  return [...STEPS.filter((s) => s < age), age].map((after) => ({
    after,
    read: reads.filter((r) => r <= after).length,
  }));
}

/** "15 dk", "2 sa", "3 gün" */
export function durationLabel(ms: number) {
  if (ms < HOUR) return t("{count} dk", { count: Math.max(1, Math.round(ms / 60_000)) });
  if (ms < 48 * HOUR) return t("{count} sa", { count: Math.round(ms / HOUR) });
  return t("{count} gün", { count: Math.round(ms / (24 * HOUR)) });
}
