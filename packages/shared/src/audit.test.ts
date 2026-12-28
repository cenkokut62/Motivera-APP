import { describe, expect, it } from "vitest";
import { type AuditRow, auditDetail, foldAudit } from "./audit";

const row = (over: Partial<AuditRow>): AuditRow => ({
  id: 1,
  created_at: "2026-12-22T10:00:00+00:00",
  actor_user_id: "u1",
  action: "insert",
  table_name: "policy_parameters",
  ...over,
});

describe("auditDetail", () => {
  it("names the page a support session opened", () => {
    const [e] = foldAudit([row({ action: "view", table_name: "panel_page", field: "roller" })]);
    expect(auditDetail(e!)).toBe("Roller ve yetkiler");
  });
});

describe("foldAudit", () => {
  it("joins the rows of one transaction only", () => {
    const out = foldAudit([
      row({ id: 5 }),
      row({ id: 4 }),
      row({ id: 3, actor_user_id: "u2" }),
      row({ id: 2, actor_user_id: "u2", created_at: "2026-12-22T09:00:00+00:00" }),
    ]);
    expect(out.map((e) => [e.id, e.count])).toEqual([
      [5, 2],
      [3, 1],
      [2, 1],
    ]);
  });
  it("never joins views of sensitive data", () => {
    expect(foldAudit([row({ action: "reveal" }), row({ action: "reveal" })])).toHaveLength(2);
  });
});

describe("auditDetail", () => {
  it("describes exports, views and changes", () => {
    const d = (over: Partial<AuditRow>, count = 1) => auditDetail({ ...row(over), count });
    expect(d({ action: "export", sensitive: true, files: 3 })).toBe(
      "Hassas bilgiler dahil, 3 dosya",
    );
    expect(d({ action: "reveal", field: "national_id" })).toBe("TCKN");
    expect(d({ action: "update", changed: ["title", "city"] })).toBe("2 alan");
    expect(d({}, 52)).toBe("52 kayıt");
    expect(d({})).toBe("");
  });

  it("names what changed on a performance row, with the reason", () => {
    const [e] = foldAudit([
      row({
        action: "update",
        table_name: "perf_periods",
        changed: ["stage"],
        field: "Hedef eksik girilmiş",
      }),
    ]);
    expect(auditDetail(e!)).toBe("Aşama · Hedef eksik girilmiş");
  });
});
