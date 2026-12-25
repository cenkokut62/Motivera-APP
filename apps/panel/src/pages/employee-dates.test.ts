import { expect, it } from "vitest";
import { cardDates, seniority, age, upcoming } from "./employee-dates";
import type { Form } from "./employee-form";

const today = "2026-12-25";
const form = (f: Partial<Form>) =>
  ({
    probation_end_date: "",
    contract_end_date: "",
    licence_expiry_date: "",
    birth_date: "",
    hire_date: "",
    ...f,
  }) as Form;

it("tells how long somebody has worked", () => {
  expect(seniority("2023-09-04", today)).toBe("3 yıl 3 ay");
  expect(seniority("2024-12-25", today)).toBe("2 yıl");
  expect(seniority("2026-11-26", today)).toBe("29 gün");
  expect(seniority("2026-10-25", today)).toBe("2 ay");
  expect(seniority("2027-01-04", today)).toBe("");
  expect(seniority("", today)).toBe("");
});

it("lists the next 90 days, and past dates only when they must be renewed", () => {
  const list = upcoming(
    [
      ...cardDates(
        form({
          probation_end_date: "2026-12-01",
          contract_type: "fixed_term",
          contract_end_date: "2026-12-20",
          licence_expiry_date: "2031-05-17",
          birth_date: "1996-02-29",
          hire_date: "2024-01-08",
        }),
        today,
      ),
      { label: "İlk yardım", on: "2026-12-25", tab: "egitim", renews: true },
    ],
    today,
  );
  expect(list.map((x) => [x.label, x.on, x.days])).toEqual([
    ["Sözleşme bitişi", "2026-12-20", -5],
    ["İlk yardım", "2026-12-25", 0],
    ["İşe girişinin 3. yılı", "2027-01-08", 14],
    ["Doğum günü", "2027-02-28", 65],
  ]);
});

it("ignores the end date of a contract that is no longer fixed-term", () => {
  expect(
    cardDates(form({ contract_type: "indefinite", contract_end_date: "2026-01-31" }), today),
  ).toEqual([]);
});

it("has no anniversary on the first day", () => {
  expect(cardDates(form({ hire_date: today }), today)).toEqual([]);
});

it("counts age in full years", () => {
  expect(age("1990-12-25", "2026-12-24")).toBe(35);
  expect(age("1990-12-25", "2026-12-25")).toBe(36);
});
