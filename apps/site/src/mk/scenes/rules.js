// Mirrors the salary_advance and annual_leave flow templates (supabase/migrations) with their default values.
export const ADVANCE = { days: 90, ratio: 50, perYear: 3, auto: 25, manager: 10000, deduction: 25 };

/** `path`: who approves, [] when it approves itself, null when it is refused. */
export function decideAdvance({
  amount,
  installments,
  net,
  days,
  open,
  count = 0,
  exception = false,
}) {
  const ratio = (amount * 100) / net;
  // Each check: [id, holds, an exception may be asked for].
  const checks = [
    ["P-02", days >= ADVANCE.days, true],
    ["P-04", !open, false],
    ["P-06", ratio <= ADVANCE.ratio, true],
    ["P-18", installments <= 1 || ratio <= ADVANCE.deduction * installments, true],
    ["P-07", count < ADVANCE.perYear, true],
  ];
  const failed = checks.filter((c) => !c[1]);
  const canAsk = failed.length > 0 && failed.every((c) => c[2]);
  const chain = ["manager", "head"];
  let path;
  if (failed.length) path = canAsk && exception ? chain : null;
  else if (amount > ADVANCE.manager) path = chain;
  else if (ratio <= ADVANCE.auto) path = [];
  else path = ["manager"];
  return { ratio, checks, canAsk, path };
}

export const HOLIDAYS = [23]; // April 2027: the 23rd is a public holiday on a Friday.
export const weekend = (day) => day === 24 || day === 25;

/** Working days of an April 2027 range and the four checks of the leave template. */
export function decideLeave({ from, to, half, balance }) {
  let days = 0;
  for (let d = from; d <= to; d += 1) if (!weekend(d) && !HOLIDAYS.includes(d)) days += 1;
  const single = from === to;
  if (half && single && days) days = 0.5;
  const checks = [
    ["L-05", true],
    ["YG", !half || single],
    ["IG", days > 0],
    ["BK", balance >= days],
  ];
  return { days, checks, ok: checks.every((c) => c[1]) };
}
