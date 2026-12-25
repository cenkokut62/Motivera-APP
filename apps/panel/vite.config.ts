import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Maps only when they will be uploaded to Sentry; scripts/deploy.sh removes them before publishing.
  build: { sourcemap: process.env.SENTRY_AUTH_TOKEN ? "hidden" : false },
});
