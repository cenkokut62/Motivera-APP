export type Audience = "all" | "departments" | "employees";
export const AUDIENCE_LABEL: Record<Audience, string> = {
  all: "Tüm firma",
  departments: "Seçilen bölümler",
  employees: "Seçilen kişiler",
};
export const STATUS_LABEL: Record<string, string> = {
  draft: "Taslak",
  published: "Yayında",
  archived: "Arşivde",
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

/** Why the draft cannot be saved yet, or null. */
export function draftProblem(d: {
  title: string;
  body: string;
  audience: Audience;
  departments: string[];
  employees: string[];
}): string | null {
  if (!d.title.trim()) return "Başlık yazın";
  if (!d.body.trim()) return "Duyuru metnini yazın";
  if (d.audience === "departments" && d.departments.length === 0) return "En az bir bölüm seçin";
  if (d.audience === "employees" && d.employees.length === 0) return "En az bir kişi seçin";
  return null;
}
