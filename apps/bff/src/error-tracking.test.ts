import { captureException } from "@sentry/node";
import { Hono } from "hono";
import { afterEach, expect, test, vi } from "vitest";
import { startErrorTracking } from "./error-tracking";

const sent: string[] = [];
const transport = () => ({
  send: async (envelope: unknown) => {
    sent.push(JSON.stringify(envelope));
    return {};
  },
  flush: async () => true,
});

afterEach(() => vi.restoreAllMocks());

test("logged errors are sent without what the provider said", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  startErrorTracking("", transport);
  console.error("not_sent");
  startErrorTracking("https://key@o1.ingest.de.sentry.io/1", transport);

  console.error("billing: checkout failed", "Ayse Yılmaz <ayse@ornek.com>");
  const app = new Hono().get("/v1/x/:id", () => {
    throw new Error('invalid input "Ayse Yılmaz" for 0532 123 45 67');
  });
  expect((await app.request("/v1/x/a1b2c3d4?token=gizli")).status).toBe(500);
  captureException({ code: "23505", message: "Ayse Yılmaz", details: "(ayse@ornek.com)" });
  await vi.waitFor(() => expect(sent).toHaveLength(3));

  const all = sent.join("\n");
  expect(all).toContain("billing: checkout failed");
  expect(all).toContain("invalid input");
  expect(all).not.toMatch(/not_sent|ayse|yılmaz|532 123|a1b2c3d4|gizli/i);
  expect(all).not.toMatch(/"(user|request|breadcrumbs|contexts|extra|server_name)":/);
});
