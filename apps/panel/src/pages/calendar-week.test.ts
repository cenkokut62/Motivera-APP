import { describe, expect, it } from "vitest";
import {
  dayHours,
  exceptionFor,
  formToWeek,
  summarize,
  weekError,
  weekToForm,
  workHours,
  type Week,
} from "./calendar-week";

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

describe("day hours", () => {
  const rules = [
    { calendar_id: null, day: "2027-05-14", hours: null },
    { calendar_id: "a", day: "2027-05-14", hours: [["09:00", "13:00"]] as [string, string][] },
  ];

  it("prefers the calendar's own exception over the firm-wide one", () => {
    expect(exceptionFor(rules, "a", "2027-05-14")?.hours).toEqual([["09:00", "13:00"]]);
    expect(exceptionFor(rules, "b", "2027-05-14")?.hours).toBeNull();
    expect(
      dayHours(MON_FRI, exceptionFor(rules, "b", "2027-05-14"), undefined, "2027-05-14"),
    ).toEqual([]);
  });

  it("closes holidays, stops at 13:00 on half days and follows the week otherwise", () => {
    const day = "2027-03-08"; // Monday
    expect(workHours(dayHours(MON_FRI, undefined, undefined, day))).toBe(9);
    expect(dayHours(MON_FRI, undefined, { day, half_day: false }, day)).toEqual([]);
    expect(dayHours(MON_FRI, undefined, { day, half_day: true }, day)).toEqual([
      ["09:00", "13:00"],
    ]);
    expect(dayHours(MON_FRI, undefined, undefined, "2027-03-07")).toEqual([]); // Sunday
  });
});
