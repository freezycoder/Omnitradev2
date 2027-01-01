import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { documentOverflow, trackPageHealth } from "./page-health";

const DESKTOP_SHOTS = path.join(process.cwd(), "test-results", "screenshots", "verify");
const MOBILE_SHOTS = path.join(DESKTOP_SHOTS, "mobile");

test.beforeAll(() => {
  fs.mkdirSync(DESKTOP_SHOTS, { recursive: true });
  fs.mkdirSync(MOBILE_SHOTS, { recursive: true });
});

test.describe("desktop verification routes", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("overview and track record panel", async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto("/overview");
    await expect(page.getByRole("heading", { level: 1, name: /^Scanner\b/ })).toBeVisible();
    await expect(page.getByText("Track record", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("API error")).toHaveCount(0);
    await page.screenshot({ path: path.join(DESKTOP_SHOTS, "overview.png"), fullPage: true });
    expect(problems).toEqual([]);
  });

  test("ticker with AAPL query", async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto("/ticker?ticker=AAPL");
    await expect(page.getByRole("heading", { level: 1, name: /^Ticker Analysis\b/ })).toBeVisible();
    await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
    await expect(page.getByText("Price", { exact: true })).toBeVisible();
    await expect(page.getByText("API error")).toHaveCount(0);
    await page.screenshot({ path: path.join(DESKTOP_SHOTS, "ticker-aapl.png"), fullPage: true });
    expect(problems).toEqual([]);
  });
});

test.describe("mobile 375px verification routes", () => {
  test.use({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true
  });

  test("overview shows track record", async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto("/overview");
    await expect(page.getByRole("heading", { level: 1, name: /^Scanner\b/ })).toBeVisible();
    await expect(page.getByText("Track record")).toBeVisible();
    await expect(page.getByText("API error")).toHaveCount(0);
    const metrics = await documentOverflow(page);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    await page.screenshot({ path: path.join(MOBILE_SHOTS, "overview-375.png"), fullPage: true });
    expect(problems).toEqual([]);
  });

  test("ticker AAPL at 375px", async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto("/ticker?ticker=AAPL");
    await expect(page.getByRole("heading", { level: 1, name: /^Ticker Analysis\b/ })).toBeVisible();
    await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
    await expect(page.getByText("AAPL · selected")).toBeVisible();
    await expect(page.getByText("API error")).toHaveCount(0);
    const metrics = await documentOverflow(page);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
    await page.screenshot({
      path: path.join(MOBILE_SHOTS, "ticker-aapl.png"),
      fullPage: true
    });
    expect(problems).toEqual([]);
  });
});