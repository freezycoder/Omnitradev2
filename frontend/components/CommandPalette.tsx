"use client";

import { useRouter } from "next/navigation";
import { KeyboardEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  bundledTickerCatalog,
  collectEtfsFromScreener,
  collectTickersFromScan,
  CommandPaletteItem,
  CommandPaletteRecent,
  directTickerItem,
  filterPaletteItems,
  isTypingTarget,
  readRecentItems,
  rememberRecentItem,
  routeItems,
  shortcutHint
} from "@/lib/commandPalette";
import { fetchEtfScreener, fetchOverview } from "@/lib/api";

type CommandPaletteProps = {
  open: boolean;
  isAdmin: boolean;
  onOpenChange: (open: boolean) => void;
};

type PaletteSection = {
  id: string;
  label: string;
  items: CommandPaletteItem[];
};

function recentToItem(item: CommandPaletteRecent): CommandPaletteItem {
  return {
    id: item.id,
    kind: item.kind,
    href: item.href,
    label: item.label,
    hint: item.hint,
    keywords: `${item.label} ${item.hint} ${item.href}`
  };
}

export function CommandPaletteTrigger({
  onClick,
  compact = false
}: {
  onClick: () => void;
  compact?: boolean;
}) {
  const [hint, setHint] = useState("Ctrl K");

  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform) || navigator.userAgent.includes("Mac");
    setHint(shortcutHint(isMac));
  }, []);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open command palette"
      className={`inline-flex min-h-11 items-center gap-2 border border-[var(--line)] bg-[var(--surface-muted)] px-2.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-accent)] ${
        compact ? "max-w-[7.25rem] shrink sm:max-w-[9.5rem]" : "w-full"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 fill-none stroke-[var(--accent)]" strokeWidth="1.75">
        <circle cx="8.5" cy="8.5" r="5.25" />
        <path d="M12.5 12.5 17 17" />
      </svg>
      <span className="mono min-w-0 flex-1 truncate text-[10px] uppercase tracking-[0.14em] text-[var(--muted)]">
        {compact ? "Jump" : "Search / jump"}
      </span>
      <kbd className={`mono shrink-0 border border-[var(--line-soft)] px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-[var(--dim)] ${compact ? "hidden sm:inline" : ""}`}>
        {hint}
      </kbd>
    </button>
  );
}

export function CommandPalette({ open, isAdmin, onOpenChange }: CommandPaletteProps) {
  const router = useRouter();
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [recent, setRecent] = useState<CommandPaletteRecent[]>([]);
  const [tickers, setTickers] = useState<CommandPaletteItem[]>(() => bundledTickerCatalog());
  const [etfs, setEtfs] = useState<CommandPaletteItem[]>([]);

  const routes = useMemo(() => routeItems(isAdmin), [isAdmin]);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      const key = event.key.toLowerCase();
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && key === "k") {
        event.preventDefault();
        onOpenChange(!open);
        return;
      }
      if (open && event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        return;
      }
      if (!open && event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target)) {
        event.preventDefault();
        onOpenChange(true);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setQuery("");
    setActiveIndex(0);
    setRecent(readRecentItems());
    inputRef.current?.focus();

    const tickerCatalog = new Map(bundledTickerCatalog().map((item) => [item.id, item]));
    Promise.allSettled([
      fetchOverview({ universe: "global" }),
      fetchOverview({ universe: "international" }),
      fetchEtfScreener()
    ]).then(([globalResult, internationalResult, etfResult]) => {
      if (globalResult.status === "fulfilled") collectTickersFromScan(globalResult.value, tickerCatalog);
      if (internationalResult.status === "fulfilled") collectTickersFromScan(internationalResult.value, tickerCatalog);
      setTickers([...tickerCatalog.values()].sort((left, right) => left.label.localeCompare(right.label)));
      if (etfResult.status === "fulfilled") {
        const etfCatalog = new Map<string, CommandPaletteItem>();
        collectEtfsFromScreener(etfResult.value, etfCatalog);
        setEtfs([...etfCatalog.values()].sort((left, right) => left.label.localeCompare(right.label)));
      }
    });

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused.current?.focus();
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
  }, [open]);

  const sections = useMemo<PaletteSection[]>(() => {
    const needle = query.trim();
    if (!needle) {
      const next: PaletteSection[] = [];
      if (recent.length > 0) {
        next.push({ id: "recent", label: "Recent", items: recent.map(recentToItem) });
      }
      next.push({ id: "routes", label: "Routes", items: routes });
      return next;
    }

    const matchedRoutes = filterPaletteItems(needle, routes);
    const matchedTickers = filterPaletteItems(needle, tickers);
    const matchedEtfs = filterPaletteItems(needle, etfs);
    const direct = directTickerItem(needle);
    const tickerIds = new Set(matchedTickers.map((item) => item.label));
    const etfIds = new Set(matchedEtfs.map((item) => item.label));
    const next: PaletteSection[] = [];
    if (matchedTickers.length > 0) next.push({ id: "tickers", label: "Tickers", items: matchedTickers });
    if (matchedEtfs.length > 0) next.push({ id: "etfs", label: "ETFs", items: matchedEtfs });
    if (direct && !tickerIds.has(direct.label) && !etfIds.has(direct.label)) {
      next.push({ id: "direct", label: "Go to ticker", items: [direct] });
    }
    if (matchedRoutes.length > 0) next.push({ id: "routes", label: "Routes", items: matchedRoutes });
    return next;
  }, [etfs, query, recent, routes, tickers]);

  const flatItems = useMemo(() => sections.flatMap((section) => section.items), [sections]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const active = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    active?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, flatItems.length]);

  function closePalette() {
    onOpenChange(false);
  }

  function navigateTo(item: CommandPaletteItem) {
    rememberRecentItem(item);
    closePalette();
    router.push(item.href);
  }

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (flatItems.length === 0 ? 0 : (index + 1) % flatItems.length));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (flatItems.length === 0 ? 0 : (index - 1 + flatItems.length) % flatItems.length));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const typed = directTickerItem(query);
      const selected = flatItems[activeIndex];
      const exactSymbol = typed
        ? flatItems.find((item) => item.label === typed.label && (item.kind === "ticker" || item.kind === "etf"))
        : undefined;
      const target = exactSymbol ?? selected ?? typed;
      if (target) navigateTo(target);
      return;
    }
    if (event.key === "Tab") {
      const focusable = event.currentTarget.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  if (!open || typeof document === "undefined") return null;

  let runningIndex = 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center overflow-x-hidden bg-black/75 p-3 pt-[12vh] backdrop-blur-xs sm:p-4 sm:pt-[14vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closePalette();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid="command-palette"
        className="flex max-h-[min(32rem,76vh)] w-full max-w-xl min-w-0 flex-col overflow-hidden border border-[var(--line-strong)] bg-[var(--surface)] shadow-2xl"
        onKeyDown={onDialogKeyDown}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line-soft)] px-4 py-3">
          <div className="min-w-0">
            <div id={titleId} className="font-display text-lg tracking-wide uppercase text-white">
              Command palette
            </div>
            <div className="mono truncate text-[10px] uppercase tracking-[0.16em] text-[var(--dim)]">Jump to a route, ticker, or ETF</div>
          </div>
          <button type="button" onClick={closePalette} className="mono shrink-0 text-[10px] uppercase tracking-[0.14em] text-[var(--dim)] hover:text-white">
            Esc
          </button>
        </div>
        <div className="border-b border-[var(--line-soft)] px-3 py-3">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search routes, tickers, ETFs…"
            aria-label="Command palette search"
            aria-controls="command-palette-results"
            aria-autocomplete="list"
            className="field w-full min-w-0"
            autoComplete="off"
            autoFocus
            spellCheck={false}
          />
        </div>
        <div
          ref={listRef}
          id="command-palette-results"
          role="listbox"
          aria-label="Command palette results"
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 py-2"
        >
          {flatItems.length === 0 ? (
            <div className="px-3 py-6 text-sm text-[var(--muted)]">No matching routes, tickers, or ETFs.</div>
          ) : (
            sections.map((section) => (
              <div key={section.id} className="mb-2">
                <div className="mono px-2 py-1 text-[10px] uppercase tracking-[0.2em] text-[var(--dim)]">{section.label}</div>
                {section.items.map((item) => {
                  const index = runningIndex;
                  runningIndex += 1;
                  const active = index === activeIndex;
                  return (
                    <button
                      key={`${section.id}:${item.id}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-index={index}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => navigateTo(item)}
                      className={`flex min-h-11 w-full min-w-0 items-center justify-between gap-3 px-3 text-left ${
                        active
                          ? "bg-[var(--surface-accent)] text-[var(--accent-strong)]"
                          : "text-[var(--text)] hover:bg-[var(--surface-muted)]"
                      }`}
                    >
                      <span className="min-w-0 truncate font-display text-lg leading-none tracking-[0.04em] uppercase">{item.label}</span>
                      <span className="mono min-w-0 max-w-[40%] truncate text-[10px] uppercase tracking-[0.12em] text-[var(--dim)]">{item.hint}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
