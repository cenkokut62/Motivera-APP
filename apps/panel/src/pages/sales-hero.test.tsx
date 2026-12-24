import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PanelState } from "../lib/panel";

vi.mock("../lib/supabase", () => ({ supabase: {}, BFF_URL: "", bffPost: vi.fn() }));
const { SalesHero } = await import("./sales-hero");

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const text = (p: Partial<PanelState>) =>
  renderToStaticMarkup(
    <SalesHero panel={{ tenantName: "Kaya Tekstil", ...p } as PanelState} staff={3} />,
  );

describe("SalesHero", () => {
  it("names a deadline only while a trial runs", () => {
    expect(text({ trialEndsAt: inDays(4.5) })).toContain("5 gün var");
    expect(text({ trialEndsAt: inDays(0.5) })).toContain("24 saat içinde bitiyor");
    for (const none of [text({ trialEndsAt: null }), text({ trialEndsAt: null, locked: true })]) {
      expect(none).not.toContain("saat içinde");
      expect(none).not.toContain("bitince");
    }
  });
});
