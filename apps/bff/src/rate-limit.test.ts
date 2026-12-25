import { describe, expect, it } from "vitest";
import { createRateLimiter, limitKey } from "./rate-limit";

describe("rate limit", () => {
  it("counts a whole IPv6 /64 as one caller and leaves other keys alone", () => {
    expect(limitKey("2a02:4780:0037:415e:8592::1")).toBe("2a02:4780:37:415e::/64");
    expect(limitKey("2a02:4780:37:415e:1:2:3:4")).toBe("2a02:4780:37:415e::/64");
    expect(limitKey("2a02::1")).toBe("2a02:0:0:0::/64");
    expect(limitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(limitKey("::ffff:203.0.113.7")).toBe("::ffff:203.0.113.7");
    const allow = createRateLimiter(1, 1000, () => 0);
    expect(allow("2a02:4780:37:415e::1")).toBe(true);
    expect(allow("2a02:4780:37:415e::2")).toBe(false);
  });
});
