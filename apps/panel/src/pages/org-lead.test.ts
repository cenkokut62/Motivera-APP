import { expect, it } from "vitest";
import { leadPosition } from "./org-health";
import type { OrgData } from "./organization";

const dep = (id: string, parent: string | null, head: string | null) => ({
  id,
  name: id,
  organization_id: "o",
  parent_department_id: parent,
  manager_employee_id: head,
});
const data = {
  departments: [
    dep("top", null, "boss"),
    dep("sales", "top", null),
    dep("field", "sales", "ali"),
    dep("alone", null, null),
  ],
  positions: [
    { id: "gm", department_id: "top" },
    { id: "rep", department_id: "field" },
  ],
  people: [
    { id: "boss", name: "A", position_id: "gm" },
    { id: "ali", name: "B", position_id: "rep" },
  ],
} as unknown as OrgData;

it("takes the department's own manager, else the nearest one above", () => {
  expect(leadPosition(data, "field")?.id).toBe("rep");
  expect(leadPosition(data, "sales")?.id).toBe("gm");
  expect(leadPosition(data, "alone")).toBeUndefined();
});
