import globalScan from "@/data/global-scan.json";
import internationalScan from "@/data/international-scan.json";
import type { EtfScreenerPayload, ScanPayload } from "@/lib/api";

function tickerHref(ticker: string) {
  return `/ticker?ticker=${encodeURIComponent(ticker)}`;
}

function etfHref(ticker: string) {
  return `/etf/${encodeURIComponent(ticker)}`;
}

export type CommandPaletteKind = "route" | "ticker" | "etf";

export type CommandPaletteItem = {
  id: string;
  kind: CommandPaletteKind;
  href: string;
  label: string;
  hint: string;
  keywords: string;
};

export type CommandPaletteRecent = {
  id: string;
  kind: CommandPaletteKind;
  href: string;
  label: string;
  hint: string;
};

export const COMMAND_PALETTE_RECENT_KEY = "omnitrade.commandPalette.recent";
export const COMMAND_PALETTE_RECENT_LIMIT = 6;
export const TICKER_PATTERN = /^[A-Z0-9.-]{1,10}$/;

type RouteDefinition = {
  href: string;
  label: string;
  hint: string;
  keywords: string;
  adminOnly?: boolean;
};

const ROUTE_DEFINITIONS: RouteDefinition[] = [
  { href: "/", label: "Landing", hint: "HOME", keywords: "home landing start" },
  { href: "/overview", label: "Scanner", hint: "SCAN", keywords: "overview scanner research" },
  { href: "/long-term", label: "Long Term", hint: "LONG", keywords: "scanner long-term horizon" },
  { href: "/short-term", label: "Short Term", hint: "SHORT", keywords: "scanner short-term setups" },
  { href: "/international", label: "International", hint: "INTL", keywords: "scanner global adrs" },
  { href: "/ticker", label: "Ticker Analysis", hint: "TICK", keywords: "ticker symbol analysis" },
  { href: "/etf", label: "ETF Screener", hint: "ETF", keywords: "etf funds screener" },
  { href: "/etf/compare", label: "ETF Comparison", hint: "CMP", keywords: "etf compare comparison" },
  { href: "/watchlist", label: "Watchlist", hint: "LIST", keywords: "watchlist saved tickers" },
  { href: "/portfolio", label: "Portfolio", hint: "BOOK", keywords: "portfolio book strategy" },
  { href: "/performance", label: "Performance Lab", hint: "LAB", keywords: "performance validation admin", adminOnly: true },
  {
    href: "/long-term-performance",
    label: "Long-Term Performance",
    hint: "LTPR",
    keywords: "long-term performance validation admin",
    adminOnly: true
  },
  { href: "/calibration", label: "Calibration", hint: "CAL", keywords: "calibration shadow admin", adminOnly: true }
];

function asScan(payload: unknown): ScanPayload {
  return payload as ScanPayload;
}

function normalizeSymbol(value: unknown): string {
  return String(value ?? "")
    .trim()
    .toUpperCase();
}

export function isValidTickerSymbol(value: string): boolean {
  return TICKER_PATTERN.test(normalizeSymbol(value));
}

export function routeItems(isAdmin: boolean): CommandPaletteItem[] {
  return ROUTE_DEFINITIONS.filter((route) => !route.adminOnly || isAdmin).map((route) => ({
    id: `route:${route.href}`,
    kind: "route" as const,
    href: route.href,
    label: route.label,
    hint: route.hint,
    keywords: `${route.label} ${route.href} ${route.hint} ${route.keywords}`
  }));
}

function upsertTicker(
  catalog: Map<string, CommandPaletteItem>,
  symbol: string,
  name: string | undefined,
  kind: "ticker" | "etf"
) {
  if (!isValidTickerSymbol(symbol)) return;
  const existing = catalog.get(`${kind}:${symbol}`);
  const labelName = name?.trim();
  const hint = labelName || existing?.hint || (kind === "etf" ? "ETF" : "Ticker");
  catalog.set(`${kind}:${symbol}`, {
    id: `${kind}:${symbol}`,
    kind,
    href: kind === "etf" ? etfHref(symbol) : tickerHref(symbol),
    label: symbol,
    hint,
    keywords: `${symbol} ${hint} ${kind}`
  });
}

export function collectTickersFromScan(scan: ScanPayload, catalog: Map<string, CommandPaletteItem>) {
  for (const symbol of scan.universe ?? []) {
    upsertTicker(catalog, normalizeSymbol(symbol), undefined, "ticker");
  }
  for (const row of [...(scan.market_rows ?? []), ...(scan.long_term ?? []), ...(scan.short_term ?? [])]) {
    const symbol = normalizeSymbol(row.ticker);
    const name = typeof row.company_name === "string" ? row.company_name : undefined;
    upsertTicker(catalog, symbol, name, "ticker");
  }
}

export function collectEtfsFromScreener(payload: EtfScreenerPayload, catalog: Map<string, CommandPaletteItem>) {
  for (const row of payload.rows ?? []) {
    const symbol = normalizeSymbol(row.ticker);
    const name = typeof row.name === "string" ? row.name : undefined;
    upsertTicker(catalog, symbol, name, "etf");
  }
}

export function bundledTickerCatalog(): CommandPaletteItem[] {
  const catalog = new Map<string, CommandPaletteItem>();
  collectTickersFromScan(asScan(globalScan), catalog);
  collectTickersFromScan(asScan(internationalScan), catalog);
  return [...catalog.values()].sort((left, right) => left.label.localeCompare(right.label));
}

function subsequenceScore(query: string, text: string): number | null {
  let queryIndex = 0;
  let first = -1;
  let last = -1;
  for (let index = 0; index < text.length && queryIndex < query.length; index += 1) {
    if (text[index] === query[queryIndex]) {
      if (first === -1) first = index;
      last = index;
      queryIndex += 1;
    }
  }
  if (queryIndex !== query.length) return null;
  return 40 - Math.min(30, last - first);
}

export function scoreItem(query: string, item: CommandPaletteItem): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystacks = [item.label, item.hint, item.href, item.keywords].map((value) => value.toLowerCase());
  let best: number | null = null;
  for (const haystack of haystacks) {
    if (haystack === needle) {
      best = Math.max(best ?? 0, 120);
      continue;
    }
    if (haystack.startsWith(needle)) {
      best = Math.max(best ?? 0, 100);
      continue;
    }
    const contained = haystack.indexOf(needle);
    if (contained >= 0) {
      best = Math.max(best ?? 0, 80 - Math.min(20, contained));
      continue;
    }
    if (needle.length >= 5) {
      const fuzzy = subsequenceScore(needle, haystack);
      if (fuzzy !== null) {
        best = Math.max(best ?? 0, fuzzy);
      }
    }
  }
  return best;
}

export function filterPaletteItems(query: string, items: CommandPaletteItem[]): CommandPaletteItem[] {
  const needle = query.trim();
  if (!needle) return items;
  return items
    .map((item) => ({ item, score: scoreItem(needle, item) }))
    .filter((entry): entry is { item: CommandPaletteItem; score: number } => entry.score !== null)
    .sort((left, right) => right.score - left.score || left.item.label.localeCompare(right.item.label))
    .map((entry) => entry.item);
}

export function directTickerItem(query: string): CommandPaletteItem | null {
  const symbol = normalizeSymbol(query);
  if (!isValidTickerSymbol(symbol)) return null;
  return {
    id: `direct:${symbol}`,
    kind: "ticker",
    href: tickerHref(symbol),
    label: symbol,
    hint: "Open ticker",
    keywords: symbol
  };
}

export function readRecentItems(): CommandPaletteRecent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(COMMAND_PALETTE_RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is CommandPaletteRecent => {
        if (!entry || typeof entry !== "object") return false;
        const item = entry as CommandPaletteRecent;
        return Boolean(item.id && item.href && item.label && item.kind);
      })
      .slice(0, COMMAND_PALETTE_RECENT_LIMIT);
  } catch {
    return [];
  }
}

export function rememberRecentItem(item: CommandPaletteItem): CommandPaletteRecent[] {
  const next: CommandPaletteRecent[] = [
    { id: item.id, kind: item.kind, href: item.href, label: item.label, hint: item.hint },
    ...readRecentItems().filter((entry) => entry.href !== item.href)
  ].slice(0, COMMAND_PALETTE_RECENT_LIMIT);
  try {
    window.localStorage.setItem(COMMAND_PALETTE_RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota or private-mode storage failures.
  }
  return next;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function shortcutHint(isMac: boolean): string {
  return isMac ? "⌘K" : "Ctrl K";
}
