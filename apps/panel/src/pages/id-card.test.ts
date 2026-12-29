import { expect, it } from "vitest";
import { vcard } from "./id-vcard";

it("builds a contact with work details and the mobile number, escaping separators", () => {
  const card = vcard(
    {
      firstName: "Ayşe",
      lastName: "Demir",
      employeeNo: "7",
      hireDate: "2023-04-03",
      title: "Satış; Pazarlama, Uzmanı",
      department: "Satış",
      email: "",
      extension: "12",
      mobile: "+905320000000",
    },
    { name: "Örnek Tekstil A.Ş.", phone: "+902520000000", accent: "#06123C" },
  );
  expect(card).toContain("N:Demir;Ayşe;;;");
  expect(card).toContain("TITLE:Satış\\; Pazarlama\\, Uzmanı");
  expect(card).toContain("NOTE:Dahili 12");
  expect(card).toContain("TEL;TYPE=CELL:+905320000000");
  expect(card).not.toContain("EMAIL");
  expect(card.startsWith("BEGIN:VCARD\r\n")).toBe(true);
});
