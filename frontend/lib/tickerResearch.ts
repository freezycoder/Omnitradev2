import { asNumber, pickRecord } from "@/lib/format";

export type FactorScoreItem = {
  key: string;
  label: string;
  group: string;
  value: number | null;
  available: boolean;
  unavailableReason: string | null;
  scaleMin: number;
  scaleMax: number;
};

export type FactorScoreBreakdown = {
  scaleMin: number;
  scaleMax: number;
  factors: FactorScoreItem[];
};

export type SectorPeerRow = {
  ticker: string;
  score: number | null;
  longTermScore: number | null;
  shortTermScore: number | null;
  relativeStrengthScore: number | null;
  sectorRank: number | null;
  deltaVsPeerMedian: number | null;
  isSelected: boolean;
};

export type SectorPeerComparison = {
  groupBy: "sector" | "industry" | null;
  groupLabel: string | null;
  peerMedianScore: number | null;
  selectedRank: number | null;
  peerCount: number;
  rows: SectorPeerRow[];
  emptyReason: string | null;
};

type ScanRow = Record<string, unknown>;

const SCALE_MIN = 0;
const SCALE_MAX = 100;
const MAX_PEERS = 6;
const MISSING_GROUP_VALUES = new Set(["", "n/a", "na", "none", "unknown", "null"]);

const HEADLINE_FACTORS = [
  ["long_term_score", "Long-term score", "headline"],
  ["short_term_score", "Short-term score", "headline"],
  ["relative_strength", "Relative strength", "headline"],
  ["accounting_quality", "Accounting quality", "headline"]
] as const;

const LONG_TERM_MODEL_FACTORS = [
  ["trend_factor", "Trend", "long_term_model"],
  ["quality_factor", "Quality", "long_term_model"],
  ["growth_factor", "Growth", "long_term_model"],
  ["valuation_factor", "Valuation", "long_term_model"],
  ["balance_sheet_factor", "Balance sheet", "long_term_model"]
] as const;

function normalizeTicker(value: unknown): string {
  return String(value ?? "").trim().toUpperCase();
}

function normalizeGroup(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text || MISSING_GROUP_VALUES.has(text.toLowerCase())) return null;
  return text;
}

function asRows(value: unknown): ScanRow[] {
  return Array.isArray(value) ? value.filter((row): row is ScanRow => Boolean(row) && typeof row === "object" && !Array.isArray(row)) : [];
}

function factorItem(
  key: string,
  label: string,
  group: string,
  value: number | null,
  unavailableReason: string
): FactorScoreItem {
  return {
    key,
    label,
    group,
    value,
    available: value !== null,
    unavailableReason: value === null ? unavailableReason : null,
    scaleMin: SCALE_MIN,
    scaleMax: SCALE_MAX
  };
}

export function buildFactorScoreBreakdown(tickerPayload: Record<string, unknown>): FactorScoreBreakdown {
  const longView = pickRecord(tickerPayload.long_term_view);
  const shortView = pickRecord(tickerPayload.short_term_view);
  const relativeStrength = pickRecord(tickerPayload.relative_strength_view);
  const accounting = pickRecord(tickerPayload.accounting_quality_view);
  const relativeStatus = String(relativeStrength.status ?? "").trim().toLowerCase();
  const values: Record<string, number | null> = {
    long_term_score: asNumber(longView.score),
    short_term_score: asNumber(shortView.score),
    relative_strength: relativeStatus === "unavailable" ? null : asNumber(relativeStrength.score),
    accounting_quality: asNumber(accounting.accounting_quality_score),
    trend_factor: asNumber(longView.trend_factor),
    quality_factor: asNumber(longView.quality_factor),
    growth_factor: asNumber(longView.growth_factor),
    valuation_factor: asNumber(longView.valuation_factor),
    balance_sheet_factor: asNumber(longView.balance_sheet_factor)
  };

  return {
    scaleMin: SCALE_MIN,
    scaleMax: SCALE_MAX,
    factors: [...HEADLINE_FACTORS, ...LONG_TERM_MODEL_FACTORS].map(([key, label, group]) =>
      factorItem(key, label, group, values[key] ?? null, `${label} is unavailable for this ticker.`)
    )
  };
}

function mergeRow(existing: ScanRow, incoming: ScanRow): ScanRow {
  const merged: ScanRow = { ...existing };
  for (const [key, value] of Object.entries(incoming)) {
    if (value === null || value === undefined || value === "") continue;
    if (merged[key] === null || merged[key] === undefined || merged[key] === "") {
      merged[key] = value;
    }
  }
  return merged;
}

export function collectScanUniverseRows(scanPayload: Record<string, unknown> | null | undefined): ScanRow[] {
  if (!scanPayload) return [];
  const byTicker = new Map<string, ScanRow>();
  for (const collection of [scanPayload.long_term, scanPayload.short_term, scanPayload.market_rows]) {
    for (const row of asRows(collection)) {
      const ticker = normalizeTicker(row.ticker);
      if (!ticker) continue;
      byTicker.set(ticker, { ...mergeRow(byTicker.get(ticker) ?? { ticker }, row), ticker });
    }
  }
  return [...byTicker.values()];
}

function scoreFromRow(row: ScanRow): number | null {
  return asNumber(row.long_term_score ?? row.score);
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

function emptyComparison(reason: string, groupBy: SectorPeerComparison["groupBy"] = null, groupLabel: string | null = null): SectorPeerComparison {
  return {
    groupBy,
    groupLabel,
    peerMedianScore: null,
    selectedRank: null,
    peerCount: 0,
    rows: [],
    emptyReason: reason
  };
}

function peerRow(
  ticker: string,
  scores: { longTermScore: number | null; shortTermScore: number | null; relativeStrengthScore: number | null },
  isSelected: boolean,
  sectorRank: number | null,
  peerMedian: number | null
): SectorPeerRow {
  const score = scores.longTermScore;
  return {
    ticker,
    score,
    longTermScore: scores.longTermScore,
    shortTermScore: scores.shortTermScore,
    relativeStrengthScore: scores.relativeStrengthScore,
    sectorRank,
    deltaVsPeerMedian: score === null || peerMedian === null ? null : Math.round((score - peerMedian) * 10) / 10,
    isSelected
  };
}

export function buildSectorPeerComparison(
  tickerPayload: Record<string, unknown>,
  universeRows: ScanRow[]
): SectorPeerComparison {
  const selectedTicker = normalizeTicker(tickerPayload.ticker);
  const fundamentals = pickRecord(tickerPayload.fundamentals);
  const selectedUniverse = universeRows.find((row) => normalizeTicker(row.ticker) === selectedTicker);
  const sector =
    normalizeGroup(tickerPayload.sector) ??
    normalizeGroup(fundamentals.sector) ??
    normalizeGroup(selectedUniverse?.sector);
  const industry =
    normalizeGroup(tickerPayload.industry) ??
    normalizeGroup(fundamentals.industry) ??
    normalizeGroup(selectedUniverse?.industry);
  const groupBy = sector ? "sector" : industry ? "industry" : null;
  const groupLabel = sector ?? industry;
  if (!groupBy || !groupLabel) {
    return emptyComparison("Sector and industry are unavailable, so sector peers cannot be loaded.");
  }

  const matched = universeRows.filter((row) => normalizeGroup(row[groupBy]) === groupLabel && normalizeTicker(row.ticker));
  const peerUniverse = matched.filter((row) => normalizeTicker(row.ticker) !== selectedTicker);
  if (!peerUniverse.length) {
    return emptyComparison(`No ${groupBy} peers are available in the loaded scan universe.`, groupBy, groupLabel);
  }

  const longView = pickRecord(tickerPayload.long_term_view);
  const shortView = pickRecord(tickerPayload.short_term_view);
  const relativeStrength = pickRecord(tickerPayload.relative_strength_view);
  const relativeStatus = String(relativeStrength.status ?? "").trim().toLowerCase();
  const selectedScores = {
    longTermScore: asNumber(longView.score) ?? asNumber(selectedUniverse?.long_term_score),
    shortTermScore: asNumber(shortView.score) ?? asNumber(selectedUniverse?.short_term_score),
    relativeStrengthScore:
      (relativeStatus === "unavailable" ? null : asNumber(relativeStrength.score)) ??
      asNumber(selectedUniverse?.relative_strength_score)
  };

  const scored = matched
    .map((row) => {
      const ticker = normalizeTicker(row.ticker);
      const score = ticker === selectedTicker && selectedScores.longTermScore !== null ? selectedScores.longTermScore : scoreFromRow(row);
      return { ticker, score, row };
    })
    .filter((item): item is { ticker: string; score: number; row: ScanRow } => item.score !== null);
  if (selectedScores.longTermScore !== null && !scored.some((item) => item.ticker === selectedTicker)) {
    scored.push({ ticker: selectedTicker, score: selectedScores.longTermScore, row: { ticker: selectedTicker } });
  }
  scored.sort((left, right) => right.score - left.score || left.ticker.localeCompare(right.ticker));
  const rankByTicker = new Map(scored.map((item, index) => [item.ticker, index + 1]));
  const peerMedian = median(scored.filter((item) => item.ticker !== selectedTicker).map((item) => item.score));

  const rankedPeers = [...peerUniverse]
    .sort((left, right) => (scoreFromRow(right) ?? Number.NEGATIVE_INFINITY) - (scoreFromRow(left) ?? Number.NEGATIVE_INFINITY) || normalizeTicker(left.ticker).localeCompare(normalizeTicker(right.ticker)))
    .slice(0, MAX_PEERS);

  const rows = [
    peerRow(selectedTicker, selectedScores, true, rankByTicker.get(selectedTicker) ?? null, peerMedian),
    ...rankedPeers.map((row) =>
      peerRow(
        normalizeTicker(row.ticker),
        {
          longTermScore: asNumber(row.long_term_score),
          shortTermScore: asNumber(row.short_term_score),
          relativeStrengthScore: asNumber(row.relative_strength_score)
        },
        false,
        rankByTicker.get(normalizeTicker(row.ticker)) ?? null,
        peerMedian
      )
    )
  ].sort((left, right) => (right.score ?? Number.NEGATIVE_INFINITY) - (left.score ?? Number.NEGATIVE_INFINITY) || left.ticker.localeCompare(right.ticker));

  return {
    groupBy,
    groupLabel,
    peerMedianScore: peerMedian === null ? null : Math.round(peerMedian * 10) / 10,
    selectedRank: rankByTicker.get(selectedTicker) ?? null,
    peerCount: peerUniverse.length,
    rows,
    emptyReason: null
  };
}

export function factorBreakdownFromPayload(tickerPayload: Record<string, unknown>): FactorScoreBreakdown {
  const raw = pickRecord(tickerPayload.factor_score_breakdown);
  const factors = asRows(raw.factors);
  if (!factors.length) return buildFactorScoreBreakdown(tickerPayload);
  return {
    scaleMin: asNumber(raw.scale_min) ?? SCALE_MIN,
    scaleMax: asNumber(raw.scale_max) ?? SCALE_MAX,
    factors: factors.map((factor) => ({
      key: String(factor.key ?? ""),
      label: String(factor.label ?? factor.key ?? "Factor"),
      group: String(factor.group ?? "headline"),
      value: asNumber(factor.value),
      available: factor.available === true && asNumber(factor.value) !== null,
      unavailableReason: factor.unavailable_reason ? String(factor.unavailable_reason) : null,
      scaleMin: asNumber(factor.scale_min) ?? SCALE_MIN,
      scaleMax: asNumber(factor.scale_max) ?? SCALE_MAX
    }))
  };
}

export function sectorPeersFromPayload(tickerPayload: Record<string, unknown>): SectorPeerComparison | null {
  const raw = pickRecord(tickerPayload.sector_peers);
  if (!Object.keys(raw).length) return null;
  const rows = asRows(raw.rows).map((row) => ({
    ticker: normalizeTicker(row.ticker),
    score: asNumber(row.score),
    longTermScore: asNumber(row.long_term_score),
    shortTermScore: asNumber(row.short_term_score),
    relativeStrengthScore: asNumber(row.relative_strength_score),
    sectorRank: asNumber(row.sector_rank),
    deltaVsPeerMedian: asNumber(row.delta_vs_peer_median),
    isSelected: row.is_selected === true
  }));
  const groupBy = raw.group_by === "industry" || raw.group_by === "sector" ? raw.group_by : null;
  return {
    groupBy,
    groupLabel: raw.group_label ? String(raw.group_label) : null,
    peerMedianScore: asNumber(raw.peer_median_score),
    selectedRank: asNumber(raw.selected_rank),
    peerCount: asNumber(raw.peer_count) ?? rows.filter((row) => !row.isSelected).length,
    rows,
    emptyReason: raw.empty_reason ? String(raw.empty_reason) : rows.length ? null : "No sector peers are available in the loaded scan universe."
  };
}
