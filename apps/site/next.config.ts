import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // Self-contained server.js for Hostinger Node.js (deployed via deploy/site branch).
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  // Workspace package ships TypeScript source.
  transpilePackages: ["@motivera/shared", "@motivera/ui"],
};

export default config;
