from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from math import isfinite
from statistics import median
from typing import Any, Sequence


TRACKED_STRATEGY_FAMILIES = (
    "short_term_day",
    "short_term_swing",
    "long_term_3m",
    "long_term_6m",
    "long_term_12m",
)

HORIZON_LABELS = {
    "short_term_day": "1-2 Days",
    "short_term_swing": "5-15 Days",
    "long_term_3m": "3M",
    "long_term_6m": "6M",
    "long_term_12m": "12M",
}

HORIZON_ORDER = ("1-2 Days", "5-15 Days", "3M", "6M", "12M")
BUCKET_ORDER = ("80+", "70-79", "60-69", "50-59", "<50")

SOURCE_LABEL = "Historical seed data"
METHODOLOGY = (
    "A hit is a resolved signal whose forward return is positive, the same win "
    "definition used for logged long setups over their 1-2 day, 5-15 day, 3M, 6M, "
    "and 12M evaluation windows. Returns are gross, before costs."
)
EMPTY_MESSAGE = "Not enough resolved signals in the bundled history to show a track record."


@dataclass(frozen=True)
class TrackRecordObservation:
    strategy_family: str
    score: float | None
    realized_return_pct: float | None
    created_at: str | None
    holding_period_label: str | None = None


def score_bucket(score: float | None) -> str:
    """Match OutcomeRepository score buckets: 80+, 70-79, 60-69, 50-59, <50."""
    if score is None:
        return "<50"
    if score >= 80:
        return "80+"
    if score >= 70:
        return "70-79"
    if score >= 60:
        return "60-69"
    if score >= 50:
        return "50-59"
    return "<50"


def compute_track_record(observations: Sequence[TrackRecordObservation]) -> dict[str, Any]:
    resolved = _resolved_observations(observations)
    if not resolved:
        return _empty_payload()

    returns = [value for _, value in resolved]
    dates = [date for date in (_calendar_date(row.created_at) for row, _ in resolved) if date]
    payload = _empty_payload()
    payload.update(_cohort(returns))
    payload["sufficient"] = True
    payload["sample_size"] = payload["resolved_signals"]
    payload["period_start"] = min(dates) if dates else None
    payload["period_end"] = max(dates) if dates else None
    payload["message"] = None
    payload["by_score_bucket"] = _grouped(
        resolved,
        key_fn=lambda row: score_bucket(row.score),
        field="score_bucket",
        order=BUCKET_ORDER,
    )
    payload["by_horizon"] = _grouped(
        resolved,
        key_fn=_horizon_label,
        field="horizon",
        order=HORIZON_ORDER,
    )
    return payload


def _resolved_observations(
    observations: Sequence[TrackRecordObservation],
) -> list[tuple[TrackRecordObservation, float]]:
    resolved: list[tuple[TrackRecordObservation, float]] = []
    for observation in observations:
        if observation.strategy_family not in TRACKED_STRATEGY_FAMILIES:
            continue
        value = _finite_return(observation.realized_return_pct)
        if value is None:
            continue
        resolved.append((observation, value))
    return resolved


def _finite_return(value: float | None) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not isfinite(number):
        return None
    return number


def _cohort(returns: Sequence[float]) -> dict[str, Any]:
    resolved_signals = len(returns)
    hits = sum(1 for value in returns if value > 0)
    hit_rate = (hits / resolved_signals) * 100 if resolved_signals else None
    average = (sum(returns) / resolved_signals) if resolved_signals else None
    midpoint = float(median(returns)) if resolved_signals else None
    return {
        "resolved_signals": resolved_signals,
        "hits": hits,
        "hit_rate": round(hit_rate, 1) if hit_rate is not None else None,
        "average_forward_return_pct": round(average, 2) if average is not None else None,
        "median_forward_return_pct": round(midpoint, 2) if midpoint is not None else None,
    }


def _grouped(
    resolved: Sequence[tuple[TrackRecordObservation, float]],
    *,
    key_fn,
    field: str,
    order: Sequence[str],
) -> list[dict[str, Any]]:
    grouped: dict[str, list[float]] = {}
    for observation, value in resolved:
        grouped.setdefault(key_fn(observation), []).append(value)
    rank = {label: index for index, label in enumerate(order)}
    rows = [
        {field: label, **_cohort(values)}
        for label, values in grouped.items()
    ]
    rows.sort(key=lambda row: (rank.get(str(row[field]), len(order)), str(row[field])))
    return rows


def _horizon_label(observation: TrackRecordObservation) -> str:
    label = (observation.holding_period_label or "").strip()
    if label:
        return label
    return HORIZON_LABELS.get(observation.strategy_family, observation.strategy_family)


def _calendar_date(value: str | None) -> str | None:
    if not value:
        return None
    text = value.strip().replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(text).date().isoformat()
    except ValueError:
        if len(text) >= 10 and text[4] == "-" and text[7] == "-":
            return text[:10]
        return None


def _empty_payload() -> dict[str, Any]:
    return {
        "source": "historical_seed",
        "source_label": SOURCE_LABEL,
        "sufficient": False,
        "resolved_signals": 0,
        "sample_size": 0,
        "hits": 0,
        "hit_rate": None,
        "average_forward_return_pct": None,
        "median_forward_return_pct": None,
        "period_start": None,
        "period_end": None,
        "methodology": METHODOLOGY,
        "message": EMPTY_MESSAGE,
        "by_score_bucket": [],
        "by_horizon": [],
    }
