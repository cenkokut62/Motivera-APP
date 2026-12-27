export interface Advance {
  id: string;
  employee_id: string;
  employee_no: string;
  name: string;
  departed: boolean;
  amount: number;
  installments: number;
  status: "approved" | "paid" | "closed" | "cancelled";
  payable_from: string;
  paid_on: string | null;
  note: string | null;
  run_id: string | null;
  created_at: string;
  remaining: number;
  can_manage: boolean;
  kind: "salary" | "travel" | "emergency";
  return_on: string | null;
  due_on: string | null;
  converts_on: string | null;
  converted_on: string | null;
  flag: "over_limit" | "no_salary" | null;
  doc_due_on: string | null;
  doc_status: "waiting" | "uploaded" | "seen" | null;
  doc_count: number;
  doc_can_open: boolean;
  doc_can_mark: boolean;
}
/** Kept beside advance_list: the last payment day and why one was closed by hand. */
export interface AdvanceExtra {
  id: string;
  pay_by: string | null;
  closed_reason: string | null;
}
export interface Settlement {
  id: string;
  advance_id: string;
  amount: number;
  claimed: number;
  run_id: string | null;
  note: string | null;
  created_at: string;
}
export interface Installment {
  id: string;
  advance_id: string;
  seq: number;
  month: string;
  amount: number;
  deducted_on: string | null;
  original_month: string | null;
  moved_reason: string | null;
  deducted_source: "manual" | "payroll" | null;
}

/** "2026-12" of a date, in local time. */
export const monthOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** The month after the given "yyyy-mm-dd", as the first day of it: where deductions start by default. */
export function nextMonth(date: string): string {
  const [y = 0, m = 0] = date.split("-").map(Number);
  return `${monthOf(new Date(y, m, 1))}-01`;
}

/** Deductions waiting for confirmation up to and including this month, late ones too. */
export const dueBy = (rows: Installment[], month: string) =>
  rows.filter((r) => !r.deducted_on && r.month.slice(0, 7) <= month);

/** "2026-12" moved forward by whole months. */
export function addMonths(month: string, count: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return monthOf(new Date(y, m - 1 + count, 1));
}

/** As private.advance_plan splits it: equal parts cut to the kurus, the last takes the rest. */
export function splitPlan(amount: number, n: number, first: string) {
  const cents = Math.round(amount * 100);
  const part = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => ({
    seq: i + 1,
    month: addMonths(first, i),
    amount: (i < n - 1 ? part : cents - part * (n - 1)) / 100,
  }));
}
