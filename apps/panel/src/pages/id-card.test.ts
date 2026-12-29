import { expect, it } from "vitest";
import { vcard } from "./id-vcard";

it("builds a contact with work details only, escaping separators", () => {
  const card = vcard(
    {
      firstName: "Ayşe",
      lastName: "Demir",
      employeeNo: "7",
      title: "Satış; Pazarlama, Uzmanı",
      department: "Satış",
      email: "",
      extension: "12",
    },
    { name: "Örnek Tekstil A.Ş.", phone: "+902520000000", accent: "#06123C" },
  );
  expect(card).toContain("N:Demir;Ayşe;;;");
  expect(card).toContain("TITLE:Satış\\; Pazarlama\\, Uzmanı");
  expect(card).toContain("NOTE:Dahili 12");
  expect(card).not.toContain("EMAIL");
  expect(card.startsWith("BEGIN:VCARD\r\n")).toBe(true);
});
