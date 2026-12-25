import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // Self-contained server.js for Hostinger Node.js (deployed via deploy/site branch).
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // Workspace package ships TypeScript source.
  transpilePackages: ["@motivera/shared", "@motivera/ui"],
  poweredByHeader: false,
  // Signup and sign-in live on the panel.
  redirects: async () => [
    { source: "/kayit", destination: "https://panel.motivera.app/kayit", permanent: true },
    { source: "/giris", destination: "https://panel.motivera.app", permanent: true },
  ],
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        // Scripts are left open: Next writes inline ones, and a nonce would end static pages.
        {
          key: "Content-Security-Policy",
          value:
            "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; upgrade-insecure-requests",
        },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), usb=()" },
      ],
    },
  ],
};

export default config;
