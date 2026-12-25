import type { Form } from "./employee-form";

export interface CardDate {
  label: string;
  /** YYYY-MM-DD */
  on: string;
  /** Tab that holds the date. */
  tab: string;
  /** Lapses and must be renewed: also listed after its day has passed. */
  renews?: boolean;
}
export interface UpcomingDate extends CardDate {
  /** Days from today; negative when it has passed. */
  days: number;
}

const DAY = 86_400_000;
const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

/** The next anniversary of a date, today included; 29 February falls on 28 February in other years. */
function nextYearly(iso: string, today: string): string {
  const [, m, d] = iso.split("-").map(Number);
  const at = (y: number) => {
    const last = new Date(Date.UTC(y, m!, 0)).getUTCDate();
    return new Date(Date.UTC(y, m! - 1, Math.min(d!, last))).toISOString().slice(0, 10);
  };
  const year = Number(today.slice(0, 4));
  return at(year) >= today ? at(year) : at(year + 1);
}

/** "3 yıl 2 ay"; under a month in days, "" before the first day. */
export function seniority(hireDate: string, today: string): string {
  if (!hireDate || hireDate > today) return "";
  const [y, m, d] = hireDate.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  const months = (ty! - y!) * 12 + (tm! - m!) - (td! < d! ? 1 : 0);
  if (months < 1) return `${(day(today) - day(hireDate)) / DAY} gün`;
  return [months >= 12 && `${Math.floor(months / 12)} yıl`, months % 12 > 0 && `${months % 12} ay`]
    .filter(Boolean)
    .join(" ");
}

export function age(birthDate: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** Dates of the card itself; the viewer's hidden fields are empty in `form`. */
export function cardDates(form: Form, today: string): CardDate[] {
  const dates: CardDate[] = [];
  const add = (label: string, on: string, tab: string, renews?: boolean) =>
    on && dates.push({ label, on, tab, renews });
  add("Deneme süresi bitiyor", form.probation_end_date, "istihdam");
  // The old end date stays on the card when the contract becomes an open-ended one.
  if (form.contract_type === "fixed_term")
    add("Sözleşme bitişi", form.contract_end_date, "istihdam", true);
  add("Ehliyet geçerliliği", form.licence_expiry_date, "yasal", true);
  if (form.birth_date) add("Doğum günü", nextYearly(form.birth_date, today), "kisisel");
  if (form.hire_date && form.hire_date < today) {
    const next = nextYearly(form.hire_date, today);
    const years = Number(next.slice(0, 4)) - Number(form.hire_date.slice(0, 4));
    if (years > 0) add(`İşe girişinin ${years}. yılı`, next, "istihdam");
  }
  return dates;
}

/** What needs attention in the next 90 days, and what has lapsed; nearest (or longest lapsed) first. */
export function upcoming(dates: CardDate[], today: string): UpcomingDate[] {
  return dates
    .map((x) => ({ ...x, days: Math.round((day(x.on) - day(today)) / DAY) }))
    .filter((x) => x.days <= 90 && (x.days >= 0 || x.renews))
    .sort((a, b) => a.days - b.days);
}
