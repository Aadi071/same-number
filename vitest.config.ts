import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 60_000,
    sequence: { concurrent: true },
    maxConcurrency: 4,
    // Every test starts a browser or uses one, so more files at once would only be slower.
    maxWorkers: 2,
  },
});
