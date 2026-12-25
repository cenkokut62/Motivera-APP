import { describe, expect, it } from "vitest";
import {
  type CardData,
  type Form,
  NEW_STEPS,
  SECTIONS,
  CUSTOM_SECTION,
  cardGroups,
  changeField,
  fieldValue,
  mergeForm,
  periodLabel,
  probationEnd,
  validate,
} from "./employee-form";

const base = {
  first_name: "Elif",
  last_name: "Demir",
  employee_no: "S-004",
  title: "",
  position_id: "p-1",
  location_id: "",
  manager_employee_id: "",
  deputy_employee_id: "",
  hire_date: "2024-03-01",
  group_seniority_date: "",
  contract_type: "indefinite",
  contract_end_date: "",
  probation_end_date: "",
  work_mode: "",
  status: "active",
  leave_date: "",
  leave_reason: "",
  work_email: "",
  extension: "",
  mobile_phone: "+905321234567",
  personal_email: "",
  birth_date: "",
  gender: "",
  nationality: "",
  marital_status: "",
  children_count: "",
  city: "",
  district: "",
  neighborhood: "",
  address: "",
  driving_licences: "",
  licence_expiry_date: "",
  osh_training_date: "",
  education_level: "",
  salary_band_id: "",
  cost_center_id: "",
  work_calendar_id: "",
  sgk_no: "",
  retired: "",
  military_status: "",
  school: "",
  school_department: "",
  emergency_name: "",
  emergency_relation: "",
  emergency_phone: "",
};
const all = () => true;

describe("validate", () => {
  it("accepts a complete card", () => {
    expect(validate(base, all)).toEqual({});
  });
  it("needs the required fields and a valid phone", () => {
    const e = validate({ ...base, first_name: " ", mobile_phone: "" }, all);
    expect(Object.keys(e).sort()).toEqual(["first_name", "mobile_phone"]);
  });
  it("skips fields the viewer cannot see", () => {
    expect(validate({ ...base, mobile_phone: "" }, (k) => k !== "mobile_phone")).toEqual({});
  });
  it("follows contract and leaving rules", () => {
    const e = validate(
      { ...base, contract_type: "fixed_term", status: "left", probation_end_date: "2024-01-01" },
      all,
    );
    expect(Object.keys(e).sort()).toEqual([
      "contract_end_date",
      "leave_date",
      "leave_reason",
      "probation_end_date",
    ]);
  });
  it("accepts only digits as SGK no", () => {
    expect(validate({ ...base, sgk_no: "12-34" }, all)).toEqual({ sgk_no: "Yalnızca rakam" });
  });
});

describe("fieldValue", () => {
  it("types each field for the database", () => {
    expect(fieldValue("first_name", "  ")).toBeNull();
    expect(fieldValue("children_count", "2")).toBe(2);
    expect(fieldValue("driving_licences", "B,C")).toEqual(["B", "C"]);
    expect(fieldValue("retired", "false")).toBe(false);
    expect(fieldValue("title", " Uzman ")).toBe("Uzman");
  });
});

describe("probation end", () => {
  it("adds the firm's months or days", () => {
    expect(probationEnd("2026-01-05", "P2M")).toBe("2026-03-05");
    expect(probationEnd("2026-12-31", "P2M")).toBe("2027-02-28");
    expect(probationEnd("2026-11-30", "P4M")).toBe("2027-03-30");
    expect(probationEnd("2026-01-05", "P45D")).toBe("2026-02-19");
    expect(probationEnd("2026-01-05", null)).toBe("");
    expect(probationEnd("0002-01-05", "P2M")).toBe("");
    expect(probationEnd("", "P2M")).toBe("");
    expect(periodLabel("P45D")).toBe("45 gün");
  });
});

describe("a changed field", () => {
  const ctx = (isNew: boolean) => ({
    isNew,
    data: { org: { probationPeriod: "P2M" } } as unknown as CardData,
  });
  const form = base as Form;

  it("fills the probation end from the hire date and follows it, but keeps a date set by hand", () => {
    const empty = { ...form, hire_date: "" };
    const filled = changeField(empty, "hire_date", "2026-01-05", ctx(true));
    expect(filled.probation_end_date).toBe("2026-03-05");
    const moved = changeField(filled, "hire_date", "2026-02-10", ctx(true));
    expect(moved.probation_end_date).toBe("2026-04-10");
    const own = changeField(filled, "probation_end_date", "2026-02-01", ctx(true));
    expect(changeField(own, "hire_date", "2026-01-12", ctx(true)).probation_end_date).toBe(
      "2026-02-01",
    );
  });

  it("follows a corrected hire date on a saved card, also while the year is typed", () => {
    const saved = (probation_end_date: string | null) => ({
      isNew: false,
      data: {
        org: { probationPeriod: "P2M" },
        employee: { hire_date: "2026-01-05", probation_end_date },
      } as unknown as CardData,
    });
    const type = (f: Form, c: ReturnType<typeof saved>) =>
      ["0002-01-05", "0020-01-05", "0202-01-05", "2027-01-05"].reduce(
        (now, v) => changeField(now, "hire_date", v, c),
        f,
      ).probation_end_date;
    const card = { ...form, hire_date: "2026-01-05" };
    expect(type({ ...card, probation_end_date: "2026-03-05" }, saved("2026-03-05"))).toBe(
      "2027-03-05",
    );
    expect(type({ ...card, probation_end_date: "2026-02-01" }, saved("2026-02-01"))).toBe(
      "2026-02-01",
    );
    expect(type({ ...card, probation_end_date: "" }, saved(null))).toBe("");
  });

  it("empties the military status of a woman and the address parts below the changed one", () => {
    const full = {
      ...form,
      military_status: "done",
      city: "İstanbul",
      district: "Kadıköy",
      neighborhood: "Caferağa",
    };
    expect(changeField(full, "gender", "female", ctx(true)).military_status).toBe("");
    expect(changeField(full, "gender", "male", ctx(true)).military_status).toBe("done");
    expect(changeField(full, "district", "Üsküdar", ctx(true))).toMatchObject({
      city: "İstanbul",
      neighborhood: "",
    });
    expect(changeField(full, "city", "İzmir", ctx(true))).toMatchObject({
      district: "",
      neighborhood: "",
    });
    expect(changeField(full, "city", "İstanbul", ctx(true)).district).toBe("Kadıköy");
  });

  it("asks a woman no military status", () => {
    const spec = SECTIONS.flatMap((s) => s.fields).find((x) => x.key === "military_status")!;
    const shown = (gender: string) => spec.show!({ ...ctx(true), form: { ...form, gender } });
    expect(shown("female")).toBe(false);
    expect(shown("male")).toBe(true);
    expect(shown("")).toBe(true);
  });
});

it("keeps what is being typed when the card is read again", () => {
  const before = base as Form;
  const now = { ...before, title: "Uzman" };
  const fresh = { ...before, first_name: "Elifnur", title: "Müdür" };
  expect(mergeForm(now, before, fresh)).toMatchObject({ first_name: "Elifnur", title: "Uzman" });
});

it("asks every section of the card in exactly one step of the new form", () => {
  const titles = NEW_STEPS.flatMap((s) => s.sections);
  expect([...titles].sort()).toEqual([...SECTIONS.map((s) => s.title), CUSTOM_SECTION].sort());
  // Whatever is required comes before the optional steps.
  const steps = cardGroups(() => true, SECTIONS, NEW_STEPS);
  for (const step of steps.slice(2))
    expect(step.fields.filter((x) => x.required === true)).toEqual([]);
});
