import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/public/ocr/**",
      "**/.next/**",
      "**/node_modules/**",
      "**/next-env.d.ts",
      // The marketing pages came from the design mockup as plain JSX.
      "apps/site/src/mk/**",
      "apps/site/public/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
