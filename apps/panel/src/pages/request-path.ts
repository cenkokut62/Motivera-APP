import { t } from "@motivera/ui/i18n";
import type { ExpenseValue } from "./expense-lines";
import type { TimelineEvent } from "./request-timeline";

const FILE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;
export const isFilePath = (v: unknown): v is string => typeof v === "string" && FILE_PATH.test(v);
const isExpense = (v: unknown): v is ExpenseValue =>
  typeof v === "object" && v !== null && "items" in v && Array.isArray(v.items) && "total" in v;
const isRange = (v: unknown): v is { from: string; to: string } =>
  !!v && typeof v === "object" && "from" in v && "to" in v;
export const trDay = (iso: string) => iso.split("-").reverse().join(".");

/** What a stored value needs to be read: its field's type and the names behind person ids. */
export interface ValueContext {
  fields?: { key: string; type: string }[];
  people?: Record<string, string>;
}

const lira = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });

/** A form value as plain words, for lists and printed files. */
export function textOf(v: unknown, key?: string, context?: ValueContext): string {
  if (v === true) return t("Onaylandı");
  if (v === null || v === undefined || v === "") return "—";
  const type = context?.fields?.find((f) => f.key === key)?.type;
  if (type === "money" && typeof v === "number") return lira.format(v);
  if (type === "person" && typeof v === "string") return context?.people?.[v] ?? "—";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return trDay(v);
  if (isFilePath(v)) return t("Ekli dosya");
  if (isExpense(v))
    return v.items
      .map((l) => `${l.category} ${trDay(l.date)} ${l.amount} ${l.currency}`)
      .join("; ");
  if (isRange(v)) {
    const [from, to] = [trDay(String(v.from)), trDay(String(v.to))];
    return from === to ? from : `${from} – ${to}`;
  }
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** Names that are the same in every language. */
export const PDF = "PDF"; // i18n-stored
export const IBAN = "IBAN"; // i18n-stored

export interface Step {
  title: string;
  detail: string;
  state: "done" | "now" | "next";
}

const KIND_LABELS: Record<string, string> = {
  manager: t("Talep edenin yöneticisi"),
  top_manager: t("En üst yönetici"),
  department_head: t("Departman müdürü"),
  role: t("Bir roldeki herkes"),
  position: t("Belirli bir pozisyon"),
  person: t("Belirli bir kişi"),
};

export interface PathApproval {
  name: string;
  status: string;
  auto: boolean;
}

const decided = (a: PathApproval) => {
  if (a.status === "pending") return t("Karar bekliyor");
  if (a.status === "escalated") return t("Süresi doldu, üste geçti");
  return a.status === "approved" ? t("Onayladı") : t("Reddetti");
};

/** The approval path: who sent it, who decided or is deciding, and the steps still ahead. */
export function pathSteps(
  events: TimelineEvent[],
  approvals: PathApproval[] = [],
  upcoming: { kind: string }[][] = [],
): Step[] {
  const started = events.find((e) => e.kind === "started");
  const over = events.some((e) => e.kind === "finished");
  return [
    ...(started
      ? [
          {
            title: started.actor_name ?? t("Akış kendiliğinden başladı"),
            detail: t("Talep gönderildi"),
            state: "done" as const,
          },
        ]
      : []),
    ...approvals.map((a) => ({
      title: a.name,
      detail: decided(a),
      state: a.status === "pending" ? ("now" as const) : ("done" as const),
    })),
    ...(over ? [] : upcoming).map((selectors) => ({
      title: selectors.map((x) => KIND_LABELS[x.kind] ?? x.kind).join(", "),
      detail: t("Sırada"),
      state: "next" as const,
    })),
  ];
}

/** A calendar entry for approved days; `to` is the last day, the file wants the day after. */
export function calendarFile(id: string, title: string, from: string, to: string): string {
  const end = new Date(`${to}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const day = (iso: string) => iso.replaceAll("-", "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Motivera//TR", // i18n-stored
    "BEGIN:VEVENT",
    `UID:${id}@motivera.app`,
    `DTSTAMP:${day(from)}T000000Z`,
    `DTSTART;VALUE=DATE:${day(from)}`,
    `DTEND;VALUE=DATE:${day(end.toISOString().slice(0, 10))}`,
    `SUMMARY:${title.replace(/[\\;,]/g, (c) => `\\${c}`)}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export const rangeOf = (input: Record<string, unknown> | null | undefined) =>
  Object.values(input ?? {}).find(isRange);
