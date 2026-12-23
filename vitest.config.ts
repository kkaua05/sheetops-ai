import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Node 25+ ships an experimental `localStorage` global that, without
 * `--localstorage-file`, prints an ExperimentalWarning in every test process
 * and shadows jsdom's own storage (`src/tests/setup.ts` also guards against
 * that). The tests never want the native one, so it is switched off in the
 * test processes. The flag only exists on newer Node versions (passing an
 * unknown flag would crash older ones, and `engines` allows Node 20), hence the
 * check.
 */
const NO_NATIVE_WEBSTORAGE = "--no-experimental-webstorage";
const execArgv = process.allowedNodeEnvironmentFlags.has(NO_NATIVE_WEBSTORAGE) ? [NO_NATIVE_WEBSTORAGE] : [];

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/tests/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "playwright-report", "test-results"],
    poolOptions: {
      forks: { execArgv },
      threads: { execArgv },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
