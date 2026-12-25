import { defineConfig } from "@playwright/test";

// The panel against a made-up Supabase and BFF: every request is answered in the test, nothing reaches a server.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: !!process.env.CI,
  // The installed Chrome, so no browser is downloaded.
  use: {
    baseURL: "http://localhost:5185",
    channel: "chrome",
    locale: "tr-TR",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm --filter @motivera/panel exec vite --port 5185 --strictPort",
    url: "http://localhost:5185",
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: "http://supabase.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "e2e",
      VITE_BFF_URL: "http://bff.test",
      VITE_TURNSTILE_SITE_KEY: "e2e",
      VITE_SIGNUP_OPEN: "true",
      VITE_SENTRY_DSN: "",
    },
  },
});
