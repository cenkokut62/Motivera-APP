import { describe, expect, it } from "vitest";
import { fieldValue, validate } from "./employee-form";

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
