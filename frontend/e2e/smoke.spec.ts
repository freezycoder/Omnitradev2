import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

const FRONTEND_ORIGIN = "http://127.0.0.1:3000";
const SCREENSHOT_DIR = path.join(process.cwd(), "test-results", "screenshots");

const IGNORED_CONSOLE = [/favicon\.ico/i, /ResizeObserver loop/i];

type SmokeRoute = {
  slug: string;
  path: string;
  heading: RegExp;
  navLabel?: RegExp;
  content: (page: Page) => Promise<void>;
};

const routes: SmokeRoute[] = [
  {
    slug: "overview",
    path: "/overview",
    heading: /^Scanner\b/,
    navLabel: /Scanner$/,
    content: async (page) => {
      await expect(page.getByRole("link", { name: /Overview/ })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("link", { name: "AAPL" }).first()).toBeVisible();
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
    navLabel: /Ticker Analysis$/,
    content: async (page) => {
      await expect(page.getByLabel("Ticker")).toHaveValue("AAPL");
      await expect(page.getByText("Price", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Factor-score breakdown" })).toBeVisible();
      await expect(page.getByText("Long-term score", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Vs. sector peers" })).toBeVisible();
      await expect(page.getByRole("link", { name: /AAPL/ }).first()).toBeVisible();
    }
  },
  {
    slug: "etf",
    path: "/etf",
    heading: /^ETF screener\b/,
    navLabel: /ETFs$/,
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
    }
  },
  {
    slug: "watchlist",
    path: "/watchlist",
    heading: /^Watchlist\b/,
    navLabel: /Watchlist$/,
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
    navLabel: /Portfolio$/,
    content: async (page) => {
      await expect(page.getByText("Total PnL", { exact: true })).toBeVisible();
    }
  },
  {
    slug: "performance",
    path: "/performance",
    heading: /^Performance\b/,
    navLabel: /Performance Lab$/,
    content: async (page) => {
      await expect(page.getByText("Gross expectancy", { exact: true }).first()).toBeVisible();
    }
  },
  {
    slug: "long-term-performance",
    path: "/long-term-performance",
    heading: /^Long-Term Performance\b/,
    navLabel: /Long-Term Performance$/,
    content: async (page) => {
      await expect(page.getByText("Tracked", { exact: true })).toBeVisible();
    }
  },
  {
    slug: "calibration",
    path: "/calibration",
    heading: /^Calibration\b/,
    navLabel: /Calibration$/,
    content: async (page) => {
      await expect(page.getByText("Alternative-signal activation gate")).toBeVisible();
    }
  }
];

function isFrontendRequest(url: string) {
  try {
    return new URL(url).origin === FRONTEND_ORIGIN;
  } catch {
    return false;
  }
}

function trackPageHealth(page: Page) {
  const problems: string[] = [];

  page.on("pageerror", (error) => {
    problems.push(`pageerror: ${error.message}`);
  });

  page.on("console", (message) => {
    if (message.type() !== "error") {
      return;
    }
    const text = message.text();
    if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) {
      return;
    }
    problems.push(`console: ${text}`);
  });

  page.on("requestfailed", (request) => {
    if (!isFrontendRequest(request.url())) {
      return;
    }
    const failure = request.failure()?.errorText ?? "failed";
    if (failure.includes("ERR_ABORTED") || request.url().includes("favicon.ico")) {
      return;
    }
    problems.push(`requestfailed: ${failure} ${request.url()}`);
  });

  page.on("response", (response) => {
    if (!isFrontendRequest(response.url()) || response.status() < 400) {
      return;
    }
    if (response.url().includes("favicon.ico")) {
      return;
    }
    problems.push(`response ${response.status()}: ${response.url()}`);
  });

  return problems;
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

for (const route of routes) {
  test(`${route.slug} renders without page errors`, async ({ page }) => {
    const problems = trackPageHealth(page);
    await page.goto(route.path);
    await expect(page.getByRole("heading", { level: 1, name: route.heading })).toBeVisible();
    if (route.navLabel) {
      await expect(
        page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: route.navLabel })
      ).toBeVisible();
    }
    await route.content(page);
    await expect(page.getByText("API error")).toHaveCount(0);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, `${route.slug}.png`),
      fullPage: true
    });
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
