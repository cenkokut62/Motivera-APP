import { describe, expect, it } from "vitest";
import type { OrgData } from "../organization";
import { diff, toState } from "./data";
import { addUnit, appoint, managerOf, removeUnit } from "./model";

const data = {
  organizations: [{ id: "o", name: "Nova", head_approval: true }],
  locations: [],
  departments: [
    {
      id: "d",
      organization_id: "o",
      name: "Satış",
      parent_department_id: null,
      manager_employee_id: "a",
    },
  ],
  positions: [
    {
      id: "p",
      department_id: "d",
      name: "Uzman",
      headcount: 2,
      location_id: null,
      parent_position_id: null,
      seat: null,
    },
    {
      id: "h",
      department_id: "d",
      name: "Satış Müdürü",
      headcount: null,
      location_id: null,
      parent_position_id: null,
      seat: "head",
    },
  ],
  people: [
    { id: "a", name: "Enes Yıldız", position_id: "h" },
    { id: "b", name: "Kaan Öz", position_id: "p" },
  ],
} as unknown as OrgData;

describe("organization changes", () => {
  const base = toState(data, "o");

  it("writes nothing when nothing changed", () => {
    expect(diff(base, base).changes).toEqual({});
  });

  it("makes a head seat only when somebody is appointed, and undo puts them back", () => {
    const [withTeam, team] = addUnit(base, "o", "team", "Ankara", "d");
    const { changes, state } = diff(base, appoint(withTeam, team, "b"));
    expect(changes.add_units).toHaveLength(1);
    expect(changes.add_roles).toEqual([expect.objectContaining({ unit: team, seat: "head" })]);
    expect(changes.people).toEqual([expect.objectContaining({ id: "b", old_position_id: "p" })]);
    expect(changes.heads).toEqual([{ id: team, head: "b", old_head: null }]);
    const back = diff(state, base).changes;
    expect(back.people).toEqual([expect.objectContaining({ id: "b", position_id: "p" })]);
    expect(back.del_units).toEqual([team]);
  });

  it("saves ladder titles without units, and ignores their order", () => {
    const empty = { ...base, units: [], roles: [], seats: [], people: [] };
    expect(diff(empty, { ...empty, ladder: { team: "Lider" } }).changes.orgs).toEqual([
      { id: "o", ladder: { team: "Lider" } },
    ]);
    const a = { ...base, ladder: { team: "A", region: "B" } };
    expect(diff(a, { ...base, ladder: { region: "B", team: "A" } }).changes).toEqual({});
  });

  it("writes reporting lines back when a deletion is undone", () => {
    const linked = {
      ...base,
      roles: [
        ...base.roles,
        { id: "boss", unit: "d", name: "Müdür", headcount: null, location: null, parent: null },
        { id: "clerk", unit: "d", name: "Memur", headcount: null, location: null, parent: "boss" },
      ],
    };
    const { state } = diff(linked, {
      ...linked,
      roles: linked.roles.filter((r) => r.id !== "boss"),
    });
    expect(state.roles.find((r) => r.id === "clerk")!.parent).toBeNull();
    const back = diff(state, linked).changes;
    expect(back.add_roles).toEqual([expect.objectContaining({ id: "boss" })]);
    expect(back.set_roles).toEqual([{ id: "clerk", parent: "boss" }]);
  });

  it("follows the chart for the manager", () => {
    expect(managerOf(base, base.people[1]!)?.id).toBe("a");
  });

  it("refuses to leave somebody without a unit", () => {
    expect(() => diff(base, removeUnit(base, "d"))).toThrow(/bir birimde kalmalı/);
  });
});
