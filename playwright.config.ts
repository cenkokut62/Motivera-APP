import { defineConfig } from "@playwright/test";

// The panel and HQ against a made-up Supabase and BFF: every request is answered in the test, nothing reaches a server.
const server = (app: "panel" | "hq", port: number) => ({
  command: `pnpm --filter @motivera/${app} exec vite --port ${port} --strictPort`,
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  env: {
    VITE_SUPABASE_URL: "http://supabase.test",
    VITE_SUPABASE_PUBLISHABLE_KEY: "e2e",
    VITE_BFF_URL: "http://bff.test",
    VITE_TURNSTILE_SITE_KEY: "e2e",
    VITE_SIGNUP_OPEN: "true",
    VITE_SENTRY_DSN: "",
  },
});

export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  // The installed Chrome, so no browser is downloaded.
  use: { channel: "chrome", locale: "tr-TR", trace: "retain-on-failure" },
  projects: [
    { name: "panel", testMatch: "panel.spec.ts", use: { baseURL: "http://localhost:5185" } },
    { name: "hq", testMatch: "hq.spec.ts", use: { baseURL: "http://localhost:5186" } },
  ],
  webServer: [server("panel", 5185), server("hq", 5186)],
});
