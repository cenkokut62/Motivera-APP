import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { type FirmApiBackend, firmApiRoutes } from "./firm-api";

const key = `mk_${"a".repeat(64)}`;
const auth = { headers: { authorization: `Bearer ${key}` } };

describe("firm API", () => {
  it("passes the key's hash, never the key or a tenant", async () => {
    const read = vi.fn(async () => ({ data: [{ id: "1" }], next: null }));
    const res = await firmApiRoutes({ read }).request("/employees?limit=2&tenant=x", auth);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: [{ id: "1" }], next: null });
    expect(read).toHaveBeenCalledWith(
      createHash("sha256").update(key).digest("hex"),
      "employees",
      null,
      2,
    );
  });

  it("refuses a missing, unknown or narrow key", async () => {
    const backend: FirmApiBackend = {
      read: async (_h, resource) => (resource === "leave" ? "scope" : "key"),
    };
    const app = firmApiRoutes(backend);
    expect((await app.request("/employees")).status).toBe(401);
    expect((await app.request("/employees", auth)).status).toBe(401);
    expect((await app.request("/leave", auth)).status).toBe(403);
    expect((await app.request("/salaries", auth)).status).toBe(404);
    expect((await app.request("/leave?after=1", auth)).status).toBe(400);
  });

  it("slows down guessing", async () => {
    const app = firmApiRoutes({ read: async () => "key" });
    let status = 0;
    for (let i = 0; i < 25; i++) status = (await app.request("/employees")).status;
    expect(status).toBe(429);
  });
});
