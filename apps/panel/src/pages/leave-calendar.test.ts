import { describe, expect, it } from "vitest";
import {
  type CalendarRow,
  type Hours,
  bars,
  crowded,
  lostMinutes,
  monthRange,
  monthWeeks,
  timeFor,
} from "./leave-calendar";

const row = (who: string, from: string, to: string, unit = "u"): CalendarRow => ({
  employee_id: who,
  full_name: who,
  from_date: from,
  to_date: to,
  half: false,
  pending: false,
  run_id: `${who}-${from}`,
  department_id: unit,
  department: "Üretim",
});

describe("leave calendar", () => {
  it("gives the month's first and last day and Monday-first weeks", () => {
    expect(monthRange(2027, 1)).toEqual({ from: "2027-02-01", to: "2027-02-28", last: 28 });
    const january = monthWeeks(2027, 0); // starts on a Friday
    expect(january).toHaveLength(5);
    expect(january[0]!.slice(0, 5)).toEqual(["", "", "", "", "2027-01-01"]);
    expect(monthWeeks(2027, 1)).toHaveLength(4);
  });

  it("joins days only while the same leaves are on them", () => {
    const week = monthWeeks(2027, 0)[1]!; // 4–10 January
    const rows = [row("a", "2027-01-04", "2027-01-06"), row("b", "2027-01-05", "2027-01-06")];
    expect(bars(week, rows).map((b) => [b.col, b.size, b.rows.length])).toEqual([
      [1, 1, 1],
      [2, 2, 2],
    ]);
    // The same person, a different request the next day: two bars, two records.
    const two = [row("a", "2027-01-04", "2027-01-04"), row("a", "2027-01-05", "2027-01-05")];
    expect(bars(week, two)).toHaveLength(2);
  });

  it("warns per unit from the limit up, counting a person once", () => {
    const rows = [
      row("a", "2027-01-04", "2027-01-05"),
      row("a", "2027-01-04", "2027-01-04"),
      row("b", "2027-01-05", "2027-01-05"),
      row("c", "2027-01-05", "2027-01-05", "other"),
    ];
    expect(crowded(rows, ["2027-01-04", "2027-01-05"], 2)).toEqual([
      { name: "Üretim", days: ["2027-01-05"] },
    ]);
  });

  it("turns a clock time into missed shift minutes and back, without the lunch break", () => {
    const shift: Hours = [
      ["09:00", "12:30"],
      ["13:30", "18:00"],
    ];
    expect(lostMinutes(shift, true, 14 * 60)).toBe(240);
    expect(lostMinutes(shift, false, 16 * 60)).toBe(120);
    expect(timeFor(shift, true, 240)).toBe(14 * 60);
    expect(timeFor(shift, false, 120)).toBe(16 * 60);
    expect(timeFor(shift, true, 9999)).toBe(18 * 60);
  });
});
