import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { documentOverflow, trackPageHealth } from "./page-health";

const SCREENSHOT_DIR = path.join(process.cwd(), "test-results", "screenshots", "mobile");

type MobileRoute = {
  slug: string;
  path: string;
  heading: RegExp;
  content: (page: Page) => Promise<void>;
};

const routes: MobileRoute[] = [
  {
    slug: "landing",
    path: "/",
    heading: /^Quant stock research\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: "Open terminal" })).toBeVisible();
    }
  },
  {
    slug: "overview",
    path: "/overview",
    heading: /^Scanner\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Overview/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "AAPL" }).first()).toBeVisible();
      await expect(page.getByText("Track record")).toBeVisible();
    }
  },
  {
    slug: "long-term",
    path: "/long-term",
    heading: /^Scanner\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Long term/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "AAPL" }).first()).toBeVisible();
    }
  },
  {
    slug: "short-term",
    path: "/short-term",
    heading: /^Scanner\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Short term/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "AAPL" }).first()).toBeVisible();
    }
  },
  {
    slug: "international",
    path: "/international",
    heading: /^Scanner\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /International/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "TSM" }).first()).toBeVisible();
    }
  },
  {
    slug: "ticker",
    path: "/ticker",
    heading: /^Ticker Analysis\b/,
    content: async (page) => {
      await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
      await expect(page.getByText("Price", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Factor-score breakdown" })).toBeVisible();
      await expect(page.getByText("Long-term score", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Vs. sector peers" })).toBeVisible();
    }
  },
  {
    slug: "ticker-aapl",
    path: "/ticker?ticker=AAPL",
    heading: /^Ticker Analysis\b/,
    content: async (page) => {
      await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
      await expect(page.getByText("Price", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Factor-score breakdown" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Vs. sector peers" })).toBeVisible();
      await expect(page.getByText("AAPL · selected")).toBeVisible();
    }
  },
  {
    slug: "etf",
    path: "/etf",
    heading: /^ETF screener\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Screener/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "SPY" }).first()).toBeVisible();
    }
  },
  {
    slug: "etf-compare",
    path: "/etf/compare",
    heading: /^ETF comparison\b/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Comparison/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByPlaceholder("QQQ, SPY, XLK")).toHaveValue("QQQ,SPY");
      await expect(page.getByRole("button", { name: "Compare" })).toBeVisible();
    }
  },
  {
    slug: "watchlist",
    path: "/watchlist",
    heading: /^Watchlist\b/,
    content: async (page) => {
      await expect(page.getByText("Loading saved tickers and market context.")).toHaveCount(0);
      await expect(page.getByText("Saved", { exact: true })).toBeVisible();
      await expect(page.getByText("API error")).toHaveCount(0);
    }
  },
  {
    slug: "portfolio",
    path: "/portfolio",
    heading: /^Portfolio\b/,
    content: async (page) => {
      await expect(page.getByText("Total PnL", { exact: true })).toBeVisible();
    }
  }
];

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await documentOverflow(page);
  expect(
    metrics.scrollWidth,
    `document scrollWidth ${metrics.scrollWidth} exceeds innerWidth ${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

for (const route of routes) {
  test(`${route.slug} renders at 375px without page errors or overflow`, async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto(route.path);
    await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open navigation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open command palette" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeHidden();
    await route.content(page);
    await expect(page.getByText("API error")).toHaveCount(0);
    if (await page.locator(".recharts-surface").count()) {
      await expect(page.locator(".recharts-surface").first()).toBeVisible();
      await page.waitForTimeout(700);
    }
    await assertNoHorizontalOverflow(page);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `${route.slug}.png`),
      fullPage: true
    });
    expect(problems, problems.join("\n")).toEqual([]);
  });
}

test("mobile navigation drawer opens, closes, and follows route changes", async ({ page }) => {
  const problems = trackPageHealth(page);
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1, name: /^Scanner\b/ })).toBeVisible();

  const openButton = page.getByRole("button", { name: "Open navigation" });
  const drawer = page.getByRole("dialog", { name: "Navigation" });

  await openButton.click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: /Scanner$/ })).toBeVisible();
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, "drawer-open.png"),
    fullPage: false
  });
  await assertNoHorizontalOverflow(page);

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  await openButton.click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Close" }).click();
  await expect(drawer).toBeHidden();

  await openButton.click();
  await expect(drawer).toBeVisible();
  await page.getByRole("button", { name: "Dismiss navigation" }).click({ position: { x: 350, y: 420 } });
  await expect(drawer).toBeHidden();

  await openButton.click();
  await expect(drawer).toBeVisible();
  await drawer.getByRole("link", { name: /Ticker Analysis$/ }).click();
  await expect(page).toHaveURL(/\/ticker/);
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: /^Ticker Analysis\b/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  expect(problems, problems.join("\n")).toEqual([]);
});

test("command palette fits the 375px viewport", async ({ page }) => {
  const problems = trackPageHealth(page);
  await page.goto("/overview");
  await expect(page.getByRole("heading", { level: 1, name: /^Scanner\b/ })).toBeVisible();
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByTestId("command-palette");
  await expect(palette).toBeVisible();
  await page.getByLabel("Command palette search").fill("AAPL");
  await expect(palette.getByRole("option", { name: /AAPL/ })).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, "command-palette.png"),
    fullPage: false
  });
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  expect(problems, problems.join("\n")).toEqual([]);
});
