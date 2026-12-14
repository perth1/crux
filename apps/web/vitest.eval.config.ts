import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * The assistant eval set (PLAN.md §7.3, §11): real Gemini calls against a fixed portfolio, so it
 * needs GEMINI_API_KEY (.env.local) and spends free-tier quota. Not part of `pnpm test` or CI.
 * Run: pnpm --filter web eval:assistant
 */
// GEMINI_API_KEY / GEMINI_MODEL / EVAL_* from .env.local when present (Node's own .env reader).
try {
  process.loadEnvFile(fileURLToPath(new URL("./.env.local", import.meta.url)));
} catch {
  // No .env.local: rely on the shell environment.
}

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/eval/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/eval/**/*.eval.ts"],
    environment: "node",
    testTimeout: 300_000,
    fileParallelism: false,
  },
});
