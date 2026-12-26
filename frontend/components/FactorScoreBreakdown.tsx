import { FactorScoreBreakdown as FactorScoreBreakdownModel } from "@/lib/tickerResearch";

function barWidth(value: number | null, scaleMin: number, scaleMax: number): string {
  if (value === null) return "0%";
  const span = scaleMax - scaleMin || 1;
  const pct = Math.max(0, Math.min(100, ((value - scaleMin) / span) * 100));
  return `${pct}%`;
}

function toneClass(value: number | null): string {
  if (value === null) return "bg-[var(--line-strong)]";
  if (value >= 70) return "bg-[var(--green)]";
  if (value >= 45) return "bg-[var(--accent)]";
  return "bg-[var(--amber)]";
}

export function FactorScoreBreakdown({ breakdown }: { breakdown: FactorScoreBreakdownModel }) {
  const headline = breakdown.factors.filter((factor) => factor.group === "headline");
  const model = breakdown.factors.filter((factor) => factor.group !== "headline");

  return (
    <div className="min-w-0 space-y-5">
      <p className="text-xs leading-5 text-[var(--dim)]">
        Scores use the live OmniTrade model fields on a {breakdown.scaleMin}–{breakdown.scaleMax} scale. Missing factors stay blank instead of being estimated.
      </p>
      {[
        { title: "Headline scores", items: headline },
        { title: "Long-term model factors", items: model }
      ].map((section) => (
        <div key={section.title} className="space-y-3">
          <div className="mono text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">{section.title}</div>
          <ul className="space-y-3">
            {section.items.map((factor) => (
              <li key={factor.key} className="min-w-0">
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate text-[var(--muted)]">{factor.label}</span>
                  <span className="mono shrink-0 text-white">
                    {factor.available && factor.value !== null ? `${factor.value} / ${factor.scaleMax}` : "Unavailable"}
                  </span>
                </div>
                {factor.available && factor.value !== null ? (
                  <div
                    className="h-2.5 w-full overflow-hidden bg-[var(--surface-muted)]"
                    role="meter"
                    aria-label={`${factor.label} ${factor.value} out of ${factor.scaleMax}`}
                    aria-valuemin={factor.scaleMin}
                    aria-valuemax={factor.scaleMax}
                    aria-valuenow={factor.value}
                  >
                    <div className={`h-full ${toneClass(factor.value)}`} style={{ width: barWidth(factor.value, factor.scaleMin, factor.scaleMax) }} />
                  </div>
                ) : (
                  <div className="border border-dashed border-[var(--line-strong)] px-3 py-2 text-xs text-[var(--muted)]">
                    {factor.unavailableReason ?? `${factor.label} is unavailable for this ticker.`}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
