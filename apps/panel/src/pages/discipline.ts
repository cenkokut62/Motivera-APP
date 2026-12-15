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
