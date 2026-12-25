import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for PocketBrain.
 * Tests import TypeScript sources directly and use real SQLite files.
 */
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: true,
  },
});
