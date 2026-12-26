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

/** A form value as plain words, for lists and printed files. */
export function textOf(v: unknown): string {
  if (v === true) return t("Onaylandı");
  if (v === null || v === undefined || v === "") return "—";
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

/** The approval path: who sent it, who decided or is deciding, and the steps still ahead. */
export function pathSteps(events: TimelineEvent[], upcoming: { kind: string }[][] = []): Step[] {
  const over = events.some((e) => e.kind === "finished");
  const used = new Set<TimelineEvent>();
  const steps: Step[] = [];
  for (const e of events) {
    if (e.kind === "started")
      steps.push({
        title: e.actor_name ?? t("Akış kendiliğinden başladı"),
        detail: t("Talep gönderildi"),
        state: "done",
      });
    if (e.kind !== "approval_requested") continue;
    const answer = events.find(
      (x) =>
        !used.has(x) &&
        x.actor_name === e.actor_name &&
        x.at >= e.at &&
        ["approval_approved", "approval_rejected", "approval_escalated"].includes(x.kind),
    );
    // A request that ended no longer waits for anyone who did not answer.
    if (!answer && over) continue;
    if (answer) used.add(answer);
    steps.push({
      title: e.actor_name ?? "",
      detail: !answer
        ? t("Karar bekliyor")
        : answer.kind === "approval_approved"
          ? t("Onayladı")
          : answer.kind === "approval_rejected"
            ? t("Reddetti")
            : t("Süresi doldu, üste geçti"),
      state: answer ? "done" : "now",
    });
  }
  if (!over)
    for (const selectors of upcoming)
      steps.push({
        title: selectors.map((s) => KIND_LABELS[s.kind] ?? s.kind).join(", "),
        detail: t("Sırada"),
        state: "next",
      });
  return steps;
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
