import type { Page, Route } from "@playwright/test";

const USER = {
  id: "00000000-0000-4000-a000-000000000001",
  aud: "authenticated",
  role: "authenticated",
  email: "ik@ornektekstil.test",
  app_metadata: {},
  user_metadata: { full_name: "Elif Kaya" },
  created_at: "2026-01-01T00:00:00Z",
};
const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (aal: string) =>
  `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: USER.id, exp: 4102444800, aal })}.e2e`;
const TENANT = {
  slug: "ornek-tekstil",
  name: "Örnek Tekstil A.Ş.",
  status: "active",
  owner_user_id: USER.id,
  trial_ends_at: null,
};

export interface Mocks {
  /** Answers by RPC name. */
  rpc?: Record<string, unknown>;
  /** Rows by table name. */
  tables?: Record<string, unknown[]>;
  /** The session the fake login hands out: "aal2" has passed two-factor (HQ). */
  aal?: "aal1" | "aal2";
}

/** Fakes Turnstile, the BFF and Supabase; returns the bodies of the calls the page made, by name. */
export async function mockBackend(page: Page, { rpc = {}, tables = {}, aal = "aal1" }: Mocks = {}) {
  const calls: Record<string, unknown[]> = {};
  // A file upload is not JSON: its body is kept as text.
  const note = (name: string, route: Route) => {
    const request = route.request();
    const json = !request.headers()["content-type"]?.startsWith("multipart/");
    (calls[name] ??= []).push(json ? request.postDataJSON() : request.postData());
  };
  const reply = (route: Route, json: unknown, status = 200) =>
    route.fulfill({
      status,
      json,
      headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "*",
      },
    });

  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: 'window.turnstile={render:(el,o)=>{setTimeout(()=>o.callback("e2e-token"));return "w"},reset(){}}',
    }),
  );
  await page.route("http://bff.test/**", (route) => {
    if (route.request().method() === "OPTIONS") return reply(route, {});
    const path = new URL(route.request().url()).pathname;
    note(path, route);
    if (path === "/v1/auth/login" || path === "/v1/auth/hq/login")
      return reply(route, { session: { access_token: token(aal), refresh_token: "e2e" } });
    return reply(route, {});
  });
  await page.route("http://supabase.test/**", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return reply(route, {});
    const path = new URL(request.url()).pathname;
    const one = request.headers().accept?.includes("vnd.pgrst.object");
    if (path.startsWith("/auth/")) return reply(route, path.endsWith("/user") ? USER : {});
    if (path.startsWith("/rest/v1/rpc/")) {
      const name = path.slice("/rest/v1/rpc/".length);
      note(name, route);
      const data =
        name in rpc
          ? rpc[name]
          : name === "panel_access"
            ? { tenant_id: "00000000-0000-4000-a000-00000000000a", tenant_name: TENANT.name }
            : name === "my_permissions"
              ? ["panel.access"]
              : name === "my_features"
                ? ["flows"]
                : name.startsWith("setup")
                  ? []
                  : null;
      return reply(route, one && Array.isArray(data) ? data[0] : data);
    }
    if (request.method() !== "GET" && request.method() !== "HEAD")
      note(`${request.method()} ${path.slice("/rest/v1/".length)}`, route);
    const table = tables[path.slice("/rest/v1/".length)];
    if (table) return reply(route, one ? table[0] : table);
    if (path === "/rest/v1/tenants") return reply(route, one ? TENANT : [TENANT]);
    return reply(route, one ? null : []);
  });
  return calls;
}

export async function signInHq(page: Page) {
  await page.goto("/giris");
  await page.getByLabel("E-posta").fill(USER.email);
  await page.getByLabel("Şifre", { exact: true }).fill("deneme-sifresi");
  await page.getByRole("button", { name: "Devam et" }).click();
  await page.waitForURL((url) => url.pathname === "/");
}

export const HQ = {
  aal: "aal2" as const,
  tables: { hq_staff: [{ user_id: USER.id }] },
};

export async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("E-posta").fill(USER.email);
  await page.getByLabel("Şifre", { exact: true }).fill("deneme-sifresi");
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL("**/ornek-tekstil");
}
