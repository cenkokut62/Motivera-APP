import { captureError, startErrorTracking } from "@motivera/ui/error-tracking";
import { expect, test, vi } from "vitest";

const sent: string[] = [];
const transport = () => ({
  send: async (envelope: unknown) => {
    sent.push(JSON.stringify(envelope));
    return {};
  },
  flush: async () => true,
});
const options = { release: "abc123", route: () => "/:slug/personel/:employeeId", transport };
const SECRETS =
  /ayse|yılmaz|ornek\.com|5321234567|532 123|a1b2c3d4|access_token|eyJhb|ornek-firma|12345678901/i;

test("without a DSN nothing starts", async () => {
  startErrorTracking({ ...options, dsn: "" });
  captureError(new Error("boom"));
  await new Promise((r) => setTimeout(r, 20));
  expect(sent).toEqual([]);
});

test("what leaves the browser carries no personal data", async () => {
  startErrorTracking({ ...options, dsn: "https://key@o1.ingest.de.sentry.io/1" });
  const nested = new Error('Unexpected token, "Ayse Yılmaz" is not valid JSON', {
    cause: new Error("Key (email)=(ayse@ornek.com) already exists"),
  });
  nested.stack += "\n    at load (https://panel.motivera.app/ornek-firma/personel/a1b2c3d4:1:1)";
  captureError(nested);
  captureError(
    new Error(
      "GET https://panel.motivera.app/sifre-yenile#access_token=eyJhbGciOi.x failed for 0532 123 45 67, 12345678901",
    ),
  );
  captureError(new Error('Unexpected token, "{"ad":"Ayse","a":x}" is not valid JSON'));
  captureError(new Error("GET https://panel.motivera.app/ornek-firma/personel/9 failed"));
  captureError({ code: "23505", message: "Ayse Yılmaz", details: "(ayse@ornek.com)" });
  captureError(Object.assign(new Error("Ayse Yılmaz var"), { name: "PostgrestError" }));
  await vi.waitFor(() => expect(sent).toHaveLength(6));

  const all = sent.join("\n");
  expect(all).not.toMatch(SECRETS);
  expect(all).toContain("/:slug/personel/:employeeId");
  expect(all).toContain("is not valid JSON");
  expect(all).toContain("abc123");
  expect(all).toContain('"infer_ip":"never"');
  expect(all).not.toMatch(/"(user|request|breadcrumbs|contexts|extra|server_name)":/);
});
