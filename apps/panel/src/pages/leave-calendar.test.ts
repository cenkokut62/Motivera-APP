import { describe, expect, it } from "vitest";
import { buildRows, monthRange } from "./leave-calendar";

describe("leave calendar", () => {
  it("gives the month's first and last day", () => {
    expect(monthRange(2027, 1)).toEqual({ from: "2027-02-01", to: "2027-02-28", last: 28 });
  });
  it("marks each day of a leave inside the month, one row per person", () => {
    const rows = buildRows(
      [
        {
          employee_id: "a",
          full_name: "Ayşe Kaya",
          from_date: "2027-02-26",
          to_date: "2027-03-02",
          half: false,
          pending: false,
        },
        {
          employee_id: "a",
          full_name: "Ayşe Kaya",
          from_date: "2027-02-27",
          to_date: "2027-02-27",
          half: false,
          pending: true,
        },
        {
          employee_id: "b",
          full_name: "Burak Yıldız",
          from_date: "2027-02-10",
          to_date: "2027-02-10",
          half: true,
          pending: false,
        },
        ...["09:00", "16:00"].map((start_time) => ({
          employee_id: "b",
          full_name: "Burak Yıldız",
          from_date: "2027-02-11",
          to_date: "2027-02-11",
          half: false,
          pending: start_time === "16:00",
          start_time,
          end_time: "17:00",
        })),
      ],
      2027,
      1,
    );
    expect(rows.map((r) => r.name)).toEqual(["Ayşe Kaya", "Burak Yıldız"]);
    expect(rows[0]!.days[25]?.kind).toBe("approved");
    expect(rows[0]!.days[26]?.kind).toBe("approved"); // approved wins over a waiting one
    expect(rows[0]!.days[24]).toBeNull();
    expect(rows[1]!.days[9]).toEqual({ kind: "part", title: "Yarım gün" });
    expect(rows[1]!.days[10]).toEqual({
      kind: "part",
      title: "09:00–17:00, Onay bekliyor · 16:00–17:00",
    });
  });
});
