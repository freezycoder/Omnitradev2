"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { SectorPeerComparison } from "@/lib/tickerResearch";

function formatScore(value: number | null): string {
  return value === null ? "N/A" : String(value);
}

function formatDelta(value: number | null): string {
  if (value === null) return "N/A";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}`;
}

export function SectorPeersTable({
  comparison,
  tickerHref
}: {
  comparison: SectorPeerComparison;
  tickerHref: (ticker: string) => string;
}) {
  const router = useRouter();

  if (!comparison.rows.length) {
    return (
      <div className="border border-dashed border-[var(--line-strong)] p-4 text-sm text-[var(--muted)]">
        {comparison.emptyReason ?? "No sector peers are available in the loaded scan universe."}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      <p className="text-xs leading-5 text-[var(--dim)]">
        {comparison.groupBy === "industry" ? "Industry" : "Sector"} {comparison.groupLabel ?? "peers"}
        {comparison.peerMedianScore !== null ? ` · peer median ${comparison.peerMedianScore}` : ""}
        {comparison.selectedRank !== null ? ` · selected rank ${comparison.selectedRank}` : ""}
      </p>
      <ul className="space-y-2">
        {comparison.rows.map((row) => {
          const href = tickerHref(row.ticker);
          return (
            <li key={row.ticker}>
              <div
                onClick={() => router.push(href)}
                aria-current={row.isSelected ? "true" : undefined}
                className={`min-w-0 cursor-pointer border px-3 py-3 transition-colors hover:bg-[var(--accent-soft)] ${
                  row.isSelected
                    ? "border-[var(--accent-line)] bg-[var(--accent-soft)]"
                    : "border-[var(--line-soft)] bg-[var(--surface-muted)]"
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <Link
                    href={href}
                    onClick={(event) => event.stopPropagation()}
                    className={`min-w-0 truncate font-semibold underline-offset-4 hover:underline ${
                      row.isSelected ? "text-[var(--accent-strong)]" : "text-white"
                    }`}
                  >
                    {row.ticker}
                    {row.isSelected ? " · selected" : ""}
                  </Link>
                  <div className="mono shrink-0 text-white">{formatScore(row.score)}</div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-[var(--muted)] sm:grid-cols-3">
                  <div>Long {formatScore(row.longTermScore)}</div>
                  <div>Short {formatScore(row.shortTermScore)}</div>
                  <div>RS {formatScore(row.relativeStrengthScore)}</div>
                  <div>Rank {row.sectorRank === null ? "N/A" : row.sectorRank}</div>
                  <div>Vs median {formatDelta(row.deltaVsPeerMedian)}</div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
