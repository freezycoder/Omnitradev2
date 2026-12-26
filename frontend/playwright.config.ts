import path from "node:path";

import { defineConfig } from "@playwright/test";

const frontendDir = __dirname;
const frontendOrigin = "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: path.join(frontendDir, "e2e/global-setup.ts"),
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 90_000 },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }]
  ],
  outputDir: "test-results/output",
  use: {
    baseURL: frontendOrigin,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off"
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /smoke\.mobile\.spec\.ts/,
      use: { viewport: { width: 1440, height: 900 } }
    },
    {
      name: "mobile",
      testMatch: /smoke\.mobile\.spec\.ts/,
      use: {
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true
      }
    }
  ],
  webServer: [
    {
      command: "bash e2e/serve-api.sh",
      cwd: frontendDir,
      url: "http://127.0.0.1:8788/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 180_000
    },
    {
      command: "npm run start -- --hostname 127.0.0.1 --port 3000",
      cwd: frontendDir,
      url: frontendOrigin,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000
    }
  ]
});
