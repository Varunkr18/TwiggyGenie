import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Refuses to run without a safe TEST_DATABASE_URL, then migrates and seeds it.
    globalSetup: ["./src/test/global-setup.ts"],
    // Test files share one database; run them one at a time.
    fileParallelism: false,
    // Generous: the Neon test branch can take seconds to wake.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
