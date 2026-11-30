import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Cloudflare / OpenNext build output and generated types:
    ".open-next/**",
    ".wrangler/**",
    "cloudflare-env.d.ts",
    // Vendored at build time by scripts/fetch-depth-model.mjs (onnxruntime-web's own files):
    "public/worlds/matrix/depth/**",
  ]),
]);

export default eslintConfig;
