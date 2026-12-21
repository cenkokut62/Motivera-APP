import { describe, expect, it } from "vitest";
import { formToWeek, summarize, weekError, weekToForm, type Week } from "./calendar-week";

const MON_FRI: Week = Object.fromEntries(
  ["1", "2", "3", "4", "5"].map((d) => [d, [["09:00", "18:00"]]]),
) as Week;

describe("calendar week form", () => {
  it("round-trips a week with a lunch break and a short Saturday", () => {
    const week: Week = {
      ...Object.fromEntries(
        ["1", "2", "3", "4", "5"].map((d) => [
          d,
          [
            ["09:00", "12:30"],
            ["13:30", "18:00"],
          ],
        ]),
      ),
      "6": [["09:00", "12:00"]],
    } as Week;
    expect(formToWeek(weekToForm(week))).toEqual(week);
  });

  it("skips the break on a day that ends before it", () => {
    const f = weekToForm(MON_FRI);
    f.breakFrom = "12:00";
    f.breakTo = "13:00";
    f.days[4]!.to = "13:00";
    expect(formToWeek(f)["5"]).toEqual([["09:00", "13:00"]]);
    expect(formToWeek(f)["1"]).toHaveLength(2);
  });

  it("validates hours, break and empty weeks", () => {
    const f = weekToForm(MON_FRI);
    expect(weekError(f)).toBeNull();
    f.days[1]!.to = "08:00";
    expect(weekError(f)).toContain("Salı");
    f.days[1]!.to = "18:00";
    f.breakFrom = "12:00";
    expect(weekError(f)).toContain("birlikte");
    expect(weekError(weekToForm({}))).toContain("En az bir");
  });

  it("summarises consecutive days", () => {
    expect(summarize({ ...MON_FRI, "6": [["09:00", "13:00"]] })).toBe(
      "Pzt–Cum 09:00–18:00 · Cmt 09:00–13:00",
    );
  });
});
