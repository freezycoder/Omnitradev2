"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartLegend } from "@/components/ChartLegend";
import { TerminalPanel } from "@/components/TerminalPanel";
import { fetchTrackRecord, TrackRecordCohort, TrackRecordPayload } from "@/lib/api";
import { asNumber, formatSignedPct } from "@/lib/format";

function formatCount(value: unknown): string {
  const number = asNumber(value);
  return number === null ? "0" : number.toLocaleString();
}

function formatHitRate(value: unknown): string {
  const number = asNumber(value);
  return number === null ? "N/A" : `${number.toFixed(1)}%`;
}

function returnTone(value: unknown): string {
  const number = asNumber(value);
  if (number === null) return "text-[var(--text)]";
  return number >= 0 ? "text-[var(--green)]" : "text-[var(--red)]";
}

function HeadlineStat({
  label,
  value,
  meta,
  valueClassName = "text-[var(--text)]"
}: {
  label: string;
  value: string;
  meta: string;
  valueClassName?: string;
}) {
  return (
    <div className="border-b border-r border-[var(--line-soft)] p-3">
      <div className="text-xs text-[var(--muted)]">{label}</div>
      <div className={`mono mt-1 text-xl font-semibold ${valueClassName}`}>{value}</div>
      <div className="mt-1 text-xs leading-5 text-[var(--dim)]">{meta}</div>
    </div>
  );
}

function cohortLabel(row: TrackRecordCohort): string {
  return `${String(row.score_bucket ?? "N/A")} · ${formatCount(row.resolved_signals)}`;
}

export function TrackRecordPanel() {
  const [data, setData] = useState<TrackRecordPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchTrackRecord()
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const buckets = data?.by_score_bucket ?? [];
  const horizons = data?.by_horizon ?? [];
  const sufficient = data?.sufficient === true && (asNumber(data.resolved_signals) ?? 0) > 0;
  const period =
    data?.period_start && data?.period_end ? `${data.period_start} to ${data.period_end}` : "Date range unavailable";
  const sampleSize = formatCount(data?.sample_size ?? data?.resolved_signals);
  const chartRows = buckets.map((row) => ({
    bucket: cohortLabel(row),
    hitRate: asNumber(row.hit_rate) ?? 0
  }));

  return (
    <TerminalPanel title="Track record" eyebrow={data?.source_label ?? "Historical seed data"}>
      {loading ? (
        <div role="status" className="text-sm text-[var(--muted)]">
          Loading resolved signal outcomes from the bundled history.
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="text-sm text-[var(--red)]">
          Track record is unavailable. {error}
        </div>
      ) : null}
      {!loading && !error && !sufficient ? (
        <div role="status" className="text-sm text-[var(--muted)]">
          <div className="font-semibold text-[var(--text)]">No resolved track record yet</div>
          <p className="mt-2 leading-6">
            {data?.message ?? "Not enough resolved signals in the bundled history to show a track record."}
          </p>
          <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
            {data?.methodology ??
              "A hit is a resolved signal whose forward return is positive over its logged evaluation window."}
          </p>
        </div>
      ) : null}
      {!loading && !error && sufficient && data ? (
        <div>
          <p className="mb-4 text-sm text-[var(--muted)]">
            <span className="font-semibold text-[var(--text)]">Historical seed data</span>
            {" · "}
            {period}
            {" · "}
            {sampleSize} resolved signals
          </p>
          <div className="grid border-l border-t border-[var(--line-soft)] sm:grid-cols-2 xl:grid-cols-4">
            <HeadlineStat
              label="Resolved signals"
              value={formatCount(data.resolved_signals)}
              meta="Closed outcomes in the bundled log"
            />
            <HeadlineStat
              label="Hit rate"
              value={formatHitRate(data.hit_rate)}
              meta={`${formatCount(data.hits)} moved with the signal`}
              valueClassName={(asNumber(data.hit_rate) ?? 0) >= 50 ? "text-[var(--green)]" : "text-[var(--amber)]"}
            />
            <HeadlineStat
              label="Average forward return"
              value={formatSignedPct(data.average_forward_return_pct, 2)}
              meta="Mean realized return at resolution"
              valueClassName={returnTone(data.average_forward_return_pct)}
            />
            <HeadlineStat
              label="Median forward return"
              value={formatSignedPct(data.median_forward_return_pct, 2)}
              meta="Middle realized return at resolution"
              valueClassName={returnTone(data.median_forward_return_pct)}
            />
          </div>
          {horizons.length > 0 ? (
            <p className="mt-4 text-xs leading-5 text-[var(--dim)]">
              {horizons
                .map(
                  (row) =>
                    `${String(row.horizon ?? "Horizon")} ${formatHitRate(row.hit_rate)} hit (${formatCount(row.resolved_signals)})`
                )
                .join(" · ")}
            </p>
          ) : null}
          {chartRows.length > 0 ? (
            <div className="mt-5">
              <ChartLegend
                items={[{ label: "Hit rate", color: "var(--chart-positive)" }]}
                summary="Share of resolved signals in each score bucket whose forward return was positive."
              />
              <div className="chart-frame h-72">
                <ResponsiveContainer width="100%" height="100%" minWidth={1} minHeight={1} initialDimension={{ width: 1, height: 1 }}>
                  <BarChart data={chartRows} margin={{ top: 8, right: 8, left: 0, bottom: 8 }}>
                    <CartesianGrid stroke="var(--line-soft)" vertical={false} />
                    <XAxis
                      dataKey="bucket"
                      stroke="var(--dim)"
                      fontSize={10}
                      interval="preserveStartEnd"
                      minTickGap={8}
                      tickFormatter={(value) => String(value).split(" · ")[0]}
                      tick={{ fill: "var(--dim)", fontSize: 10 }}
                    />
                    <YAxis
                      stroke="var(--dim)"
                      fontSize={11}
                      width={40}
                      domain={[0, 100]}
                      tickFormatter={(value) => `${value}%`}
                      tick={{ fill: "var(--dim)", fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", color: "var(--text)" }}
                      formatter={(value) => [`${Number(value).toFixed(1)}%`, "Hit rate"]}
                    />
                    <Bar dataKey="hitRate" name="Hit rate" fill="var(--chart-positive)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}
          <p className="mt-4 text-xs leading-5 text-[var(--dim)]">{data.methodology}</p>
        </div>
      ) : null}
    </TerminalPanel>
  );
}
