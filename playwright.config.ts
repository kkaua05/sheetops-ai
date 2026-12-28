import { defineConfig, devices } from "@playwright/test";

// Port 3000 is often taken by another local app. Set PORT to point the tests
// (and the dev server Playwright starts) somewhere else, e.g. `PORT=3001`.
const PORT = Number(process.env.PORT ?? 3000);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      // The full suite runs here.
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    // Other engines and a phone only run the cross-browser smoke test: the
    // whole suite in every browser would triple the CI time for little extra
    // coverage. Install them once with `npx playwright install firefox webkit`.
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      testMatch: /cross-browser\.spec\.ts/,
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testMatch: /cross-browser\.spec\.ts/,
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
      testMatch: /cross-browser\.spec\.ts/,
    },
    {
      name: "mobile-webkit",
      use: { ...devices["iPhone 14"] },
      testMatch: /cross-browser\.spec\.ts/,
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
