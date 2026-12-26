import { dateLocale, msg, t } from "@motivera/ui/i18n";

export type Kind = "enps" | "scale" | "choice" | "text";
export interface Question {
  id: string;
  kind: Kind;
  text: string;
  options?: string[];
}
export type Status = "draft" | "planned" | "open" | "closed";
export type Repeat = "once" | "monthly" | "quarterly" | "hire";
export type Audience = "all" | "departments" | "locations";
export interface QuestionResult {
  n?: number;
  avg?: number;
  counts?: Record<string, number>;
  comments?: string[] | null;
}
export interface Department {
  name: string;
  responses: number;
  score: number | null;
  values: Record<string, number> | null;
}
export interface Summary {
  responses?: number;
  promoters?: number;
  passives?: number;
  detractors?: number;
  departments?: Department[] | null;
  questions?: Record<string, QuestionResult>;
}
export interface Action {
  id: string;
  body: string;
  owner: string | null;
  due_on: string | null;
  done: boolean;
}
export interface Survey {
  id: string;
  title: string;
  status: Status;
  opened_on: string;
  closed_on: string | null;
  asked: number | null;
  summary: Summary;
  questions: Question[];
  audience: Audience;
  targets: string[];
  repeat: Repeat;
  days: number | null;
  closes_on: string | null;
  remind: boolean;
  reminded_at: string | null;
  actions: Action[];
}

export const KINDS: Record<Kind, string> = {
  enps: msg("0-10 tavsiye puanı"),
  scale: msg("1-5 ölçek"),
  choice: msg("Seçenekli"),
  text: msg("Açık uçlu"),
};

/** The one question old phones know; the server compares it word for word, so it is not translated. */
const ENPS_TEXT = "Bu işyerini bir tanıdığınıza ne kadar tavsiye edersiniz?"; // i18n-stored
const classic = (): Question[] => [
  { id: "q1", kind: "enps", text: ENPS_TEXT },
  { id: "q2", kind: "text", text: "Yorumunuz" /* i18n-stored */ },
];

/** Mirrors the server: only this shape is offered to phones that have not been updated. */
export const isClassic = (questions: Question[]) =>
  questions.length >= 1 &&
  questions.length <= 2 &&
  questions[0]!.kind === "enps" &&
  questions[0]!.text.trim() === ENPS_TEXT &&
  (questions.length === 1 || questions[1]!.kind === "text");

export interface Template {
  key: string;
  name: string;
  note: string;
  repeat: Repeat;
  questions: () => Question[];
}
export const TEMPLATES: Template[] = [
  {
    key: "enps",
    name: msg("Tek soruluk tavsiye"),
    note: msg("Puan ve yorum, eski telefonlarda da çalışır"),
    repeat: "once",
    questions: classic,
  },
  {
    key: "pulse",
    name: msg("Nabız anketi"),
    note: msg("4 soru, yaklaşık 1 dakika"),
    repeat: "monthly",
    questions: () => [
      classic()[0]!,
      {
        id: "q2",
        kind: "scale",
        text: t("Yöneticinizden yeterince geri bildirim alıyor musunuz?"),
      },
      {
        id: "q3",
        kind: "choice",
        text: t("Önce neyin iyileşmesini istersiniz?"),
        options: [t("Vardiya planı"), t("Servis"), t("Yemek"), t("Eğitim imkânı")],
      },
      { id: "q4", kind: "text", text: t("Eklemek istediğiniz bir şey var mı?") },
    ],
  },
  {
    key: "hire",
    name: msg("İşe alışma, 30. gün"),
    note: msg("Her yeni çalışana kendiliğinden gider"),
    repeat: "hire",
    questions: () => [
      { id: "q1", kind: "scale", text: t("İlk ayınızda ne yapacağınız size açıkça anlatıldı mı?") },
      { id: "q2", kind: "scale", text: t("Ekibiniz sizi iyi karşıladı mı?") },
      { id: "q3", kind: "text", text: t("İlk ayınızda en çok neye ihtiyaç duydunuz?") },
    ],
  },
  {
    key: "blank",
    name: msg("Boş anket"),
    note: msg("Soruları siz yazın"),
    repeat: "once",
    questions: () => [],
  },
];

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
export const day = (v: string) => dateFmt.format(new Date(`${v.slice(0, 10)}T00:00:00`));

export function enps(s: Summary): number | null {
  if (s.promoters === undefined || !s.responses) return null;
  return Math.round((100 * (s.promoters - (s.detractors ?? 0))) / s.responses);
}
export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Closed surveys with a score, asked of the same people, oldest first. */
export function history(all: Survey[], like: Survey) {
  const key = (s: Survey) => `${s.repeat === "hire"}:${s.audience}:${[...s.targets].sort().join()}`;
  return all
    .filter((s) => s.status === "closed" && enps(s.summary) !== null && key(s) === key(like))
    .sort((a, b) => (a.closed_on ?? "").localeCompare(b.closed_on ?? ""))
    .map((s) => ({ id: s.id, on: s.closed_on!, score: enps(s.summary)! }));
}

export function meta(s: Survey) {
  if (s.status === "draft") return t("Taslak");
  if (s.status === "planned") return t("{date} günü açılacak", { date: day(s.opened_on) });
  if (s.status === "closed") return t("{date} günü kapandı", { date: day(s.closed_on!) });
  return s.closes_on
    ? t("{date} günü kapanır", { date: day(s.closes_on) })
    : t("{date} gününden beri açık", { date: day(s.opened_on) });
}
