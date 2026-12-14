import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  // Self-contained server.js for Hostinger Node.js (deployed via deploy/site branch).
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
};

export default config;
