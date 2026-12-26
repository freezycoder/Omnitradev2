import { expect, test } from "@playwright/test";

import {
  buildFactorScoreBreakdown,
  buildSectorPeerComparison,
  collectScanUniverseRows
} from "../lib/tickerResearch";

const tickerPayload = {
  ticker: "AAPL",
  sector: "Technology",
  fundamentals: { sector: "Technology", industry: "Consumer Electronics" },
  long_term_view: {
    score: 90,
    trend_factor: 52,
    quality_factor: 68,
    growth_factor: 68,
    valuation_factor: 50,
    balance_sheet_factor: 60
  },
  short_term_view: { score: 84 },
  relative_strength_view: { score: 71, status: "outperforming" },
  accounting_quality_view: { accounting_quality_score: 89 }
};

const scanPayload = {
  long_term: [
    { ticker: "AAPL", sector: "Technology", long_term_score: 90 },
    { ticker: "MSFT", sector: "Technology", long_term_score: 88 },
    { ticker: "NVDA", sector: "Technology", long_term_score: 95 },
    { ticker: "JPM", sector: "Financial Services", long_term_score: 72 }
  ],
  short_term: [
    { ticker: "AAPL", sector: "Technology", short_term_score: 84 },
    { ticker: "MSFT", sector: "Technology", short_term_score: 60 },
    { ticker: "NVDA", sector: "Technology", short_term_score: 88 },
    { ticker: "JPM", sector: "Financial Services", short_term_score: 61 }
  ],
  market_rows: [
    { ticker: "AAPL", relative_strength_score: 71, long_term_score: 90, short_term_score: 84 },
    { ticker: "MSFT", relative_strength_score: 64, long_term_score: 88, short_term_score: 60 },
    { ticker: "NVDA", relative_strength_score: 90, long_term_score: 95, short_term_score: 88 },
    { ticker: "JPM", relative_strength_score: 48, long_term_score: 72, short_term_score: 61 }
  ]
};

test("factor breakdown uses real ticker score fields", () => {
  const breakdown = buildFactorScoreBreakdown(tickerPayload);
  const byKey = Object.fromEntries(breakdown.factors.map((factor) => [factor.key, factor]));

  expect(breakdown.scaleMin).toBe(0);
  expect(breakdown.scaleMax).toBe(100);
  expect(byKey.long_term_score.value).toBe(90);
  expect(byKey.short_term_score.value).toBe(84);
  expect(byKey.relative_strength.value).toBe(71);
  expect(byKey.accounting_quality.value).toBe(89);
  expect(byKey.trend_factor.value).toBe(52);
  expect(byKey.long_term_score.available).toBe(true);
});

test("factor breakdown marks unavailable relative strength without inventing a value", () => {
  const breakdown = buildFactorScoreBreakdown({
    ...tickerPayload,
    relative_strength_view: { score: null, status: "unavailable" }
  });
  const relativeStrength = breakdown.factors.find((factor) => factor.key === "relative_strength");

  expect(relativeStrength?.available).toBe(false);
  expect(relativeStrength?.value).toBeNull();
});

test("sector peers keep the selected ticker and same-sector names sorted by score", () => {
  const comparison = buildSectorPeerComparison(tickerPayload, collectScanUniverseRows(scanPayload));
  const tickers = comparison.rows.map((row) => row.ticker);

  expect(comparison.groupBy).toBe("sector");
  expect(comparison.groupLabel).toBe("Technology");
  expect(tickers).toEqual(["NVDA", "AAPL", "MSFT"]);
  expect(comparison.rows.find((row) => row.ticker === "AAPL")?.isSelected).toBe(true);
  expect(tickers.includes("JPM")).toBe(false);
});

test("sector peers fall back to industry when sector is missing", () => {
  const comparison = buildSectorPeerComparison(
    { ticker: "AAPL", sector: "N/A", fundamentals: { industry: "Consumer Electronics" }, long_term_view: { score: 90 } },
    [
      { ticker: "AAPL", industry: "Consumer Electronics", long_term_score: 90, short_term_score: 84 },
      { ticker: "SONY", industry: "Consumer Electronics", long_term_score: 70, short_term_score: 60 },
      { ticker: "MSFT", industry: "Software", long_term_score: 88, short_term_score: 60 }
    ]
  );

  expect(comparison.groupBy).toBe("industry");
  expect(comparison.rows.map((row) => row.ticker)).toEqual(["AAPL", "SONY"]);
});

test("selected rank uses the current ticker score when it differs from the scan", () => {
  const comparison = buildSectorPeerComparison(
    { ...tickerPayload, long_term_view: { ...tickerPayload.long_term_view, score: 100 } },
    collectScanUniverseRows(scanPayload)
  );
  const selected = comparison.rows.find((row) => row.ticker === "AAPL");

  expect(selected?.score).toBe(100);
  expect(selected?.sectorRank).toBe(1);
  expect(comparison.rows[0]?.ticker).toBe("AAPL");
});

test("sector peers return an empty state when sector and industry are missing", () => {
  const comparison = buildSectorPeerComparison(
    { ticker: "AAPL", sector: "N/A", fundamentals: {}, long_term_view: { score: 90 } },
    [
      { ticker: "AAPL", long_term_score: 90, short_term_score: 84 },
      { ticker: "MSFT", long_term_score: 88, short_term_score: 60 }
    ]
  );

  expect(comparison.rows).toEqual([]);
  expect(String(comparison.emptyReason)).toMatch(/peer/i);
});

test("ticker page peer row navigates to the peer analysis", async ({ page }) => {
  await page.goto("/ticker?ticker=AAPL");
  await expect(page.getByRole("heading", { name: "Vs. sector peers" })).toBeVisible();
  const peerLink = page.getByRole("link", { name: "MSFT", exact: true });
  await expect(peerLink).toBeVisible();
  await peerLink.click();
  await expect(page.getByLabel("Ticker")).toHaveValue("MSFT");
  await expect(page).toHaveURL(/ticker=MSFT/);
  await expect(page.getByText("MSFT · selected")).toBeVisible();
  await expect(page.getByText("API error")).toHaveCount(0);
});
