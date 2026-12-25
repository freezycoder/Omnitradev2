"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ChartLegend } from "@/components/ChartLegend";
import { SectionHeader } from "@/components/SectionHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { TerminalPanel } from "@/components/TerminalPanel";
import { CalibrationPayload, fetchCalibration, fetchOverview, ScanPayload } from "@/lib/api";
import { asNumber, formatPct, pickArray, pickRecord, sentenceCase } from "@/lib/format";

const GITHUB_URL = "https://github.com/freezycoder/Omnitradev2";

type Phase = "loading" | "ready" | "unavailable";
type Tone = "positive" | "negative" | "warning" | "neutral" | "info";

function sourceLabel(value: unknown) {
  const source = String(value ?? "unavailable");
  if (source === "cached_real") return "Cached scan";
  if (source === "live") return "Live scan";
  if (source === "demo") return "Demo scan";
  return sentenceCase(source);
}

function recommendationTone(row: Record<string, unknown>): Tone {
  const tone = String(row.tone ?? "").toLowerCase();
  if (tone === "positive") return "positive";
  if (tone === "negative") return "negative";
  if (tone === "watch" || tone === "warning") return "warning";
  if (tone === "neutral") return "neutral";
  return "info";
}

function preferScan(current: ScanPayload | null, next: ScanPayload): ScanPayload {
  if (!current?.updated_at) return next;
  if (!next.updated_at) return current;
  const nextTime = Date.parse(next.updated_at);
  const currentTime = Date.parse(current.updated_at);
  if (Number.isFinite(nextTime) && Number.isFinite(currentTime)) {
    return nextTime >= currentTime ? next : current;
  }
  return next.updated_at >= current.updated_at ? next : current;
}

async function loadSavedScan(): Promise<ScanPayload | null> {
  try {
    const response = await fetch("/api/saved-scan?universe=global", { cache: "no-store" });
    if (!response.ok) return null;
    const payload = (await response.json()) as ScanPayload;
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

function phaseFor(value: unknown, settled: boolean): Phase {
  if (value) return "ready";
  if (!settled) return "loading";
  return "unavailable";
}

function MiniBars({
  rows,
  color
}: {
  rows: { label: string; value: number }[];
  color: "positive" | "secondary";
}) {
  const barClass = color === "positive" ? "bg-[var(--chart-positive)]" : "bg-[var(--chart-secondary)]";
  const peak = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="flex min-w-0 gap-2">
      <div className="mono flex h-28 shrink-0 flex-col justify-between pb-5 text-[10px] text-[var(--dim)]">
        <span>{Math.round(peak)}</span>
        <span>0</span>
      </div>
      <div className="flex h-28 min-w-0 flex-1 items-end gap-1.5 sm:gap-2">
        {rows.map((row) => (
          <div key={row.label} className="flex h-full min-w-0 flex-1 flex-col justify-end">
            <div className="flex min-h-0 flex-1 items-end">
              <div className={`w-full ${barClass}`} style={{ height: `${Math.max(6, (row.value / peak) * 100)}%` }} />
            </div>
            <div className="mono mt-1 truncate text-center text-[10px] uppercase tracking-[0.04em] text-[var(--dim)]">{row.label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="skeleton h-3 w-24" />
      <div className="skeleton mt-4 h-12 w-24" />
      <div className="skeleton mt-4 h-28 w-full" />
    </div>
  );
}

function CardFallback({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="border border-dashed border-[var(--line)] bg-[var(--surface-muted)] px-3 py-4">
      <div className="font-display text-2xl uppercase leading-none tracking-[0.04em] text-[var(--text)]">{title}</div>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{detail}</p>
    </div>
  );
}

function strategyTick(row: Record<string, unknown>) {
  const family = String(row.strategy_family ?? "");
  if (family === "short_term_day") return "Day";
  if (family === "short_term_swing") return "Swing";
  const label = String(row.label ?? "").trim();
  return label || "Strategy";
}

function rankedLongRows(scan: ScanPayload) {
  return [...pickArray(scan.long_term)].sort(
    (left, right) => (asNumber(right.long_term_score) ?? -1) - (asNumber(left.long_term_score) ?? -1)
  );
}

function SignalCard({ phase, scan }: { phase: Phase; scan: ScanPayload | null }) {
  const rows = scan ? rankedLongRows(scan) : [];
  const top = rows[0];
  const score = asNumber(top?.long_term_score);
  const ready = phase === "ready" && top && score !== null;

  return (
    <TerminalPanel title="Signals" eyebrow={scan ? sourceLabel(scan.source) : "Multi-horizon"}>
      {ready && top ? (
        <div>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="mono text-[10px] uppercase tracking-[0.16em] text-[var(--dim)]">
                {String(top.ticker ?? "N/A")} · long score
              </div>
              <div className="metric-number mt-2 text-5xl leading-none text-[var(--accent-strong)]">{score.toFixed(0)}</div>
            </div>
            <StatusBadge tone={recommendationTone(top)}>{String(top.recommendation_label ?? "Scored")}</StatusBadge>
          </div>
          <p className="mt-3 truncate text-sm text-[var(--muted)]">{String(top.company_name ?? "Scanned name")}</p>
          <div className="mt-4 h-[2px] w-full overflow-hidden bg-[var(--line-soft)]">
            <div className="animate-draw h-full bg-[var(--accent)]" style={{ width: `${Math.max(0, Math.min(score, 100))}%` }} />
          </div>
          <ul className="mt-4 space-y-2">
            {rows.slice(1, 4).map((row) => (
              <li key={String(row.ticker)} className="flex items-center justify-between gap-3 border-b border-[var(--line-soft)] pb-2 text-sm">
                <span className="truncate font-semibold text-white">{String(row.ticker ?? "N/A")}</span>
                <span className="mono text-[var(--text)]">{asNumber(row.long_term_score)?.toFixed(0) ?? "N/A"}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {phase === "loading" ? <CardSkeleton /> : null}
      {phase === "unavailable" || (phase === "ready" && !ready) ? (
        <CardFallback
          title="Scan quiet"
          detail="Signal scores appear from the bundled scan or the research API. The terminal still opens without them."
        />
      ) : null}
    </TerminalPanel>
  );
}

function ScoringCard({ phase, scan }: { phase: Phase; scan: ScanPayload | null }) {
  const bars = (scan ? rankedLongRows(scan) : []).slice(0, 4).map((row) => ({
    ticker: String(row.ticker ?? "N/A"),
    score: asNumber(row.long_term_score) ?? 0
  }));
  const ready = phase === "ready" && bars.length > 0;

  return (
    <TerminalPanel title="Scoring" eyebrow={scan?.universe_name ? String(scan.universe_name) : "Factor model"}>
      {ready ? (
        <div>
          <ChartLegend
            items={[{ label: "Long score", color: "var(--chart-positive)" }]}
            summary="Top long-term scores from the current scan."
          />
          <MiniBars rows={bars.map((row) => ({ label: row.ticker, value: row.score }))} color="positive" />
        </div>
      ) : null}
      {phase === "loading" ? <CardSkeleton /> : null}
      {phase === "unavailable" || (phase === "ready" && !ready) ? (
        <CardFallback
          title="No score bars"
          detail="A small score chart draws from the same scan used by the terminal. It stays blank instead of failing when that scan is missing."
        />
      ) : null}
    </TerminalPanel>
  );
}

function headlineWinRate(payload: CalibrationPayload): number | null {
  const strategies = [...pickArray(payload.strategy_comparison)].sort(
    (left, right) => (asNumber(right.resolved_signals) ?? 0) - (asNumber(left.resolved_signals) ?? 0)
  );
  for (const row of strategies) {
    const rate = asNumber(row.win_rate);
    if (rate !== null) return rate;
  }
  for (const row of pickArray(payload.score_buckets)) {
    const rate = asNumber(row.win_rate);
    if (rate !== null) return rate;
  }
  return null;
}

function CalibrationCard({ phase, calibration }: { phase: Phase; calibration: CalibrationPayload | null }) {
  const summary = pickRecord(calibration?.summary);
  const resolved = asNumber(summary.resolved_signals);
  const winRate = calibration ? headlineWinRate(calibration) : null;
  const bars = pickArray(calibration?.strategy_comparison).map((row) => ({
    strategy: strategyTick(row),
    winRate: asNumber(row.win_rate) ?? 0
  }));
  const ready = phase === "ready" && calibration && (resolved !== null || winRate !== null || bars.length > 0);

  return (
    <TerminalPanel title="Calibration" eyebrow="Outcome tracking">
      {ready ? (
        <div>
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="mono text-[10px] uppercase tracking-[0.16em] text-[var(--dim)]">Resolved signals</div>
              <div className="metric-number mt-2 text-5xl leading-none text-[var(--text)]">{resolved === null ? "N/A" : String(resolved)}</div>
            </div>
            <div className="text-right">
              <div className="mono text-[10px] uppercase tracking-[0.16em] text-[var(--dim)]">Win rate</div>
              <div className="metric-number mt-2 text-3xl leading-none text-[var(--green)]">
                {winRate === null ? "N/A" : formatPct(winRate, 1)}
              </div>
            </div>
          </div>
          {bars.length > 0 ? (
            <div className="mt-4">
              <MiniBars rows={bars.map((row) => ({ label: row.strategy, value: row.winRate }))} color="secondary" />
            </div>
          ) : (
            <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
              Shadow-mode outcomes are logged. Strategy win rates appear after resolved signals land in the local history.
            </p>
          )}
        </div>
      ) : null}
      {phase === "loading" ? <CardSkeleton /> : null}
      {phase === "unavailable" || (phase === "ready" && !ready) ? (
        <CardFallback
          title="History local"
          detail="Calibration reads the research API when it is reachable. With no API or keys, outcome stats stay tucked away and this card stays quiet."
        />
      ) : null}
    </TerminalPanel>
  );
}

export function LandingPage() {
  const [scan, setScan] = useState<ScanPayload | null>(null);
  const [scanSettled, setScanSettled] = useState(false);
  const [calibration, setCalibration] = useState<CalibrationPayload | null>(null);
  const [calibrationSettled, setCalibrationSettled] = useState(false);

  useEffect(() => {
    let active = true;
    let scanPending = 2;

    const finishScan = () => {
      scanPending -= 1;
      if (scanPending === 0 && active) setScanSettled(true);
    };

    loadSavedScan()
      .then((saved) => {
        if (active && saved) setScan((current) => preferScan(current, saved));
      })
      .finally(finishScan);

    fetchOverview()
      .then((live) => {
        if (active) setScan((current) => preferScan(current, live));
      })
      .catch(() => undefined)
      .finally(finishScan);

    const calibrationTimer = window.setTimeout(() => {
      if (active) setCalibrationSettled(true);
    }, 4000);

    fetchCalibration()
      .then((payload) => {
        if (active) setCalibration(payload);
      })
      .catch(() => undefined)
      .finally(() => {
        window.clearTimeout(calibrationTimer);
        if (active) setCalibrationSettled(true);
      });

    return () => {
      active = false;
      window.clearTimeout(calibrationTimer);
    };
  }, []);

  const scanPhase = phaseFor(scan, scanSettled);
  const calibrationPhase = phaseFor(calibration, calibrationSettled);

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col overflow-x-clip">
      <SectionHeader title="Quant stock research" badge="Signals · Scores · Calibration" />
      <p className="max-w-3xl text-base leading-7 text-[var(--muted)] sm:text-lg">
        Screen multi-horizon signals, score the universe, and track outcomes through shadow-mode calibration — using yfinance, Finnhub, SEC EDGAR, and FRED.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link href="/overview" className="button button-primary">
          Open terminal
        </Link>
        <a href={GITHUB_URL} className="button" target="_blank" rel="noreferrer">
          GitHub
        </a>
      </div>
      <div className="mt-6 grid min-w-0 gap-4 lg:grid-cols-3">
        <SignalCard phase={scanPhase} scan={scan} />
        <ScoringCard phase={scanPhase} scan={scan} />
        <CalibrationCard phase={calibrationPhase} calibration={calibration} />
      </div>
    </div>
  );
}
