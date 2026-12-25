import { describe, expect, it } from "vitest";
import { clientIp } from "./client-ip";

const ip = (headers: Record<string, string>) => clientIp((name) => headers[name]);

describe("clientIp", () => {
  it("never believes a hop the caller wrote", () => {
    const real = "198.51.100.4";
    expect(ip({ "x-forwarded-for": `203.0.113.7, ${real}`, "x-real-ip": real })).toBe(real);
    expect(ip({ "x-forwarded-for": `203.0.113.7, ${real}` })).toBe(real);
    expect(ip({})).toBe("unknown");
  });
});
