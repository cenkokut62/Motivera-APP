/** Discipline records (decision 2026-12-15): pure parts, shared by the card and tests. */
export const DISCIPLINE_KINDS: Record<string, string> = {
  verbal_warning: "Sözlü uyarı",
  written_warning: "Yazılı uyarı (ihtar)",
  reprimand: "Kınama",
  pay_cut: "Ücret kesme",
  other: "Diğer",
};

export interface DisciplineRecord {
  id: string;
  kind: string;
  issued_on: string;
  ends_on: string | null;
  has_note: boolean;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
export const fmt = (d: string) => dateFmt.format(new Date(`${d}T00:00:00`));
export const todayIso = () => new Date().toLocaleDateString("sv-SE");

/** In force: no end date, or the end is today or later. */
export const inForce = (r: Pick<DisciplineRecord, "ends_on">, today = todayIso()) =>
  !r.ends_on || r.ends_on >= today;

export interface DisciplineCase {
  id: string;
  employee_id: string;
  name: string;
  status: "open" | "defence_requested" | "defence_done" | "decided" | "served" | "cancelled";
  incident_on: string;
  defence_due: string | null;
  defence_given: boolean | null;
  kind: string | null;
  decided_on: string | null;
  served_on: string | null;
}

export type Step = "request" | "defence" | "no_defence" | "decide" | "serve" | "cancel";

/** The next steps a case offers; the database enforces the same order. */
export function nextSteps(status: DisciplineCase["status"]): { step: Step; label: string }[] {
  if (status === "open") return [{ step: "request", label: "Savunma iste" }];
  if (status === "defence_requested")
    return [
      { step: "defence", label: "Savunmayı kaydet" },
      { step: "no_defence", label: "Savunma verilmedi" },
    ];
  if (status === "defence_done") return [{ step: "decide", label: "Karar ver" }];
  if (status === "decided") return [{ step: "serve", label: "Tebliğ et" }];
  return [];
}
