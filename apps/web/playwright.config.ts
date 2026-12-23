import { defineConfig, devices } from "@playwright/test"

const port = 3230

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  use: { baseURL: `http://localhost:${port}`, trace: "on-first-retry" },
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["iPhone 13"], browserName: "chromium" } },
  ],
  // The production build is tested, because only it has the security rules visitors get.
  webServer: { command: `npm run build && npm start -- --port ${port}`, url: `http://localhost:${port}`, timeout: 120_000, reuseExistingServer: true },
})
