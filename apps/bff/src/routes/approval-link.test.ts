import { expect, it } from "vitest";
import { approvalLinkRoutes, show } from "./approval-link";

it("shows request values as text, never as JSON", () => {
  expect(show({ from: "2026-12-24", to: "2026-12-26" })).toBe("24.12.2026 – 26.12.2026");
  expect(show({ from: "2026-12-24", to: "2026-12-24" })).toBe("24.12.2026");
  const line = { category: "Yemek", date: "2026-12-21", amount: 450, currency: "TRY", total: 450 };
  expect(
    show({
      total: 3023.35,
      items: [
        { ...line, over: true, note: "Müşteri yemeği" },
        { ...line, category: "Konaklama", amount: 50, currency: "USD", total: 2573.35 },
      ],
    }),
  ).toBe(
    "Yemek · 21.12.2026 · 450,00 TL · limit üstü · Müşteri yemeği\nKonaklama · 21.12.2026 · 2.573,35 TL (50,00 USD)\nToplam: 3.023,35 TL",
  );
});

it("answers in the link's language, also when the database refuses", async () => {
  const app = approvalLinkRoutes({
    show: async () => ({
      state: "open",
      flowName: "Avans talebi",
      subjectName: null,
      approverName: null,
      fields: [],
    }),
    decide: async () => {
      throw { message: "Liste kapalı" };
    },
  });
  const page = await (await app.request("/tok?lang=de")).text();
  expect(page).toContain(">Genehmigen</button>");
  const body = new URLSearchParams({ decision: "approve" });
  const refused = await app.request("/tok?lang=de", { method: "POST", body });
  expect(await refused.text()).toContain("Die Liste ist geschlossen");
});
