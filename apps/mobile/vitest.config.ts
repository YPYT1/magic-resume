import { defineConfig } from "vitest/config";

/**
 * The mobile app has its own config so Vitest never climbs into the web
 * project's `vite.config.ts` at the repository root.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/core/**/*.test.ts"],
  },
});
