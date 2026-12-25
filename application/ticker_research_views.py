from __future__ import annotations

import json
from pathlib import Path
from statistics import median
from typing import Any

from config.settings import BASE_DIR
from storage.repositories.scan_repository import load_latest_view_scan, load_named_scan_cache


SCALE_MIN = 0
SCALE_MAX = 100
MAX_PEERS = 6
MISSING_GROUP_VALUES = {"", "n/a", "na", "none", "unknown", "null"}

HEADLINE_FACTORS = (
    ("long_term_score", "Long-term score", "headline"),
    ("short_term_score", "Short-term score", "headline"),
    ("relative_strength", "Relative strength", "headline"),
    ("accounting_quality", "Accounting quality", "headline"),
)
LONG_TERM_MODEL_FACTORS = (
    ("trend_factor", "Trend", "long_term_model"),
    ("quality_factor", "Quality", "long_term_model"),
    ("growth_factor", "Growth", "long_term_model"),
    ("valuation_factor", "Valuation", "long_term_model"),
    ("balance_sheet_factor", "Balance sheet", "long_term_model"),
)


def _as_record(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _as_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        return number if number == number else None
    if isinstance(value, str) and value.strip():
        try:
            number = float(value)
        except ValueError:
            return None
        return number if number == number else None
    return None


def _normalize_ticker(value: Any) -> str:
    return str(value or "").upper().strip()


def _normalize_group(value: Any) -> str | None:
    text = str(value or "").strip()
    if not text or text.lower() in MISSING_GROUP_VALUES:
        return None
    return text


def _factor_item(
    key: str,
    label: str,
    group: str,
    value: float | None,
    unavailable_reason: str | None = None,
) -> dict[str, Any]:
    available = value is not None
    return {
        "key": key,
        "label": label,
        "group": group,
        "value": None if value is None else (int(value) if float(value).is_integer() else value),
        "available": available,
        "unavailable_reason": None if available else (unavailable_reason or f"{label} is unavailable for this ticker."),
        "scale_min": SCALE_MIN,
        "scale_max": SCALE_MAX,
    }


def build_factor_score_breakdown(ticker_payload: dict[str, Any]) -> dict[str, Any]:
    long_view = _as_record(ticker_payload.get("long_term_view"))
    short_view = _as_record(ticker_payload.get("short_term_view"))
    relative_strength = _as_record(ticker_payload.get("relative_strength_view"))
    accounting = _as_record(ticker_payload.get("accounting_quality_view"))

    relative_status = str(relative_strength.get("status") or "").strip().lower()
    relative_score = None if relative_status == "unavailable" else _as_number(relative_strength.get("score"))

    values = {
        "long_term_score": _as_number(long_view.get("score")),
        "short_term_score": _as_number(short_view.get("score")),
        "relative_strength": relative_score,
        "accounting_quality": _as_number(accounting.get("accounting_quality_score")),
        "trend_factor": _as_number(long_view.get("trend_factor")),
        "quality_factor": _as_number(long_view.get("quality_factor")),
        "growth_factor": _as_number(long_view.get("growth_factor")),
        "valuation_factor": _as_number(long_view.get("valuation_factor")),
        "balance_sheet_factor": _as_number(long_view.get("balance_sheet_factor")),
    }
    reasons = {
        "relative_strength": "Relative strength is unavailable for this ticker.",
        "accounting_quality": "Accounting quality is unavailable for this ticker.",
        "long_term_score": "Long-term score is unavailable for this ticker.",
        "short_term_score": "Short-term score is unavailable for this ticker.",
    }

    factors = [
        _factor_item(key, label, group, values[key], reasons.get(key))
        for key, label, group in (*HEADLINE_FACTORS, *LONG_TERM_MODEL_FACTORS)
    ]
    return {
        "scale_min": SCALE_MIN,
        "scale_max": SCALE_MAX,
        "factors": factors,
    }


def _merge_row(existing: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    merged = dict(existing)
    for key, value in incoming.items():
        if value is None or value == "":
            continue
        if key not in merged or merged[key] in (None, ""):
            merged[key] = value
    return merged


def collect_scan_universe_rows(scan_payload: dict[str, Any] | None) -> list[dict[str, Any]]:
    if not isinstance(scan_payload, dict):
        return []

    by_ticker: dict[str, dict[str, Any]] = {}
    for collection_name in ("long_term", "short_term", "market_rows"):
        rows = scan_payload.get(collection_name)
        if not isinstance(rows, list):
            continue
        for row in rows:
            if not isinstance(row, dict):
                continue
            ticker = _normalize_ticker(row.get("ticker"))
            if not ticker:
                continue
            current = by_ticker.get(ticker, {"ticker": ticker})
            by_ticker[ticker] = _merge_row(current, row)
            by_ticker[ticker]["ticker"] = ticker
    return list(by_ticker.values())


def _load_json_file(path: Path) -> dict[str, Any] | None:
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def load_scan_payloads_for_peers() -> list[dict[str, Any]]:
    payloads: list[dict[str, Any]] = []
    for loader in (
        load_latest_view_scan,
        lambda: load_named_scan_cache("global"),
        lambda: load_named_scan_cache("international"),
    ):
        payload = loader()
        if isinstance(payload, dict):
            payloads.append(payload)

    if payloads:
        return payloads

    seed_dir = BASE_DIR / "seed_data"
    for relative in (
        Path("latest_scan_results.json"),
        Path("scan_cache") / "global.json",
        Path("scan_cache") / "international.json",
    ):
        payload = _load_json_file(seed_dir / relative)
        if payload is not None:
            payloads.append(payload)
    return payloads


def _universe_rows_from_payloads(scan_payloads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_ticker: dict[str, dict[str, Any]] = {}
    for payload in scan_payloads:
        for row in collect_scan_universe_rows(payload):
            ticker = row["ticker"]
            by_ticker[ticker] = _merge_row(by_ticker.get(ticker, {"ticker": ticker}), row)
    return list(by_ticker.values())


def _row_group_value(row: dict[str, Any], group_by: str) -> str | None:
    return _normalize_group(row.get(group_by))


def _score_from_row(row: dict[str, Any]) -> float | None:
    return _as_number(row.get("long_term_score") if row.get("long_term_score") is not None else row.get("score"))


def _selected_scores(ticker_payload: dict[str, Any], universe_row: dict[str, Any] | None) -> dict[str, Any]:
    long_view = _as_record(ticker_payload.get("long_term_view"))
    short_view = _as_record(ticker_payload.get("short_term_view"))
    relative_strength = _as_record(ticker_payload.get("relative_strength_view"))
    universe_row = universe_row or {}
    relative_status = str(relative_strength.get("status") or "").strip().lower()
    relative_score = None if relative_status == "unavailable" else _as_number(relative_strength.get("score"))
    if relative_score is None:
        relative_score = _as_number(universe_row.get("relative_strength_score"))
    return {
        "long_term_score": _as_number(long_view.get("score"))
        if long_view.get("score") is not None
        else _as_number(universe_row.get("long_term_score")),
        "short_term_score": _as_number(short_view.get("score"))
        if short_view.get("score") is not None
        else _as_number(universe_row.get("short_term_score")),
        "relative_strength_score": relative_score,
    }


def _peer_row(
    ticker: str,
    scores: dict[str, Any],
    *,
    is_selected: bool,
    sector_rank: int | None,
    peer_median: float | None,
) -> dict[str, Any]:
    score = scores.get("long_term_score")
    delta = None if score is None or peer_median is None else round(float(score) - float(peer_median), 1)
    return {
        "ticker": ticker,
        "score": None if score is None else (int(score) if float(score).is_integer() else score),
        "long_term_score": scores.get("long_term_score"),
        "short_term_score": scores.get("short_term_score"),
        "relative_strength_score": scores.get("relative_strength_score"),
        "sector_rank": sector_rank,
        "delta_vs_peer_median": delta,
        "is_selected": is_selected,
    }


def _empty_comparison(reason: str, group_by: str | None = None, group_label: str | None = None) -> dict[str, Any]:
    return {
        "group_by": group_by,
        "group_label": group_label,
        "peer_median_score": None,
        "selected_rank": None,
        "peer_count": 0,
        "rows": [],
        "empty_reason": reason,
    }


def build_sector_peer_comparison(
    ticker_payload: dict[str, Any],
    universe_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    selected_ticker = _normalize_ticker(ticker_payload.get("ticker"))
    fundamentals = _as_record(ticker_payload.get("fundamentals"))
    selected_universe = next((row for row in universe_rows if row.get("ticker") == selected_ticker), None)

    sector = (
        _normalize_group(ticker_payload.get("sector"))
        or _normalize_group(fundamentals.get("sector"))
        or _row_group_value(selected_universe or {}, "sector")
    )
    industry = (
        _normalize_group(ticker_payload.get("industry"))
        or _normalize_group(fundamentals.get("industry"))
        or _row_group_value(selected_universe or {}, "industry")
    )

    group_by = "sector" if sector else "industry" if industry else None
    group_label = sector or industry
    if not group_by or not group_label:
        return _empty_comparison("Sector and industry are unavailable, so sector peers cannot be loaded.")

    matched = [
        row
        for row in universe_rows
        if _row_group_value(row, group_by) == group_label and _normalize_ticker(row.get("ticker"))
    ]
    peer_rows = [row for row in matched if _normalize_ticker(row.get("ticker")) != selected_ticker]
    if not peer_rows:
        return _empty_comparison(
            f"No {group_by} peers are available in the loaded scan universe.",
            group_by=group_by,
            group_label=group_label,
        )

    selected_scores = _selected_scores(ticker_payload, selected_universe)
    selected_score = selected_scores.get("long_term_score")
    scored_universe = []
    for row in matched:
        ticker = _normalize_ticker(row.get("ticker"))
        score = float(selected_score) if ticker == selected_ticker and selected_score is not None else _score_from_row(row)
        if score is None:
            continue
        scored_universe.append((score, ticker, row))

    if selected_score is not None and not any(ticker == selected_ticker for _, ticker, _ in scored_universe):
        scored_universe.append((float(selected_score), selected_ticker, {"ticker": selected_ticker, **selected_scores}))

    scored_universe.sort(key=lambda item: (-item[0], item[1]))
    rank_by_ticker = {ticker: index + 1 for index, (_, ticker, _) in enumerate(scored_universe)}

    peer_scores = [
        float(score)
        for score, ticker, _ in scored_universe
        if ticker != selected_ticker
    ]
    peer_median = float(median(peer_scores)) if peer_scores else None

    ranked_peers = sorted(
        peer_rows,
        key=lambda row: (
            -(_score_from_row(row) if _score_from_row(row) is not None else float("-inf")),
            _normalize_ticker(row.get("ticker")),
        ),
    )[:MAX_PEERS]

    display_rows = []
    if selected_ticker:
        display_rows.append(
            _peer_row(
                selected_ticker,
                selected_scores,
                is_selected=True,
                sector_rank=rank_by_ticker.get(selected_ticker),
                peer_median=peer_median,
            )
        )
    for row in ranked_peers:
        ticker = _normalize_ticker(row.get("ticker"))
        display_rows.append(
            _peer_row(
                ticker,
                {
                    "long_term_score": _as_number(row.get("long_term_score")),
                    "short_term_score": _as_number(row.get("short_term_score")),
                    "relative_strength_score": _as_number(row.get("relative_strength_score")),
                },
                is_selected=False,
                sector_rank=rank_by_ticker.get(ticker),
                peer_median=peer_median,
            )
        )

    display_rows.sort(
        key=lambda row: (
            -(row["score"] if isinstance(row["score"], (int, float)) else float("-inf")),
            row["ticker"],
        )
    )
    return {
        "group_by": group_by,
        "group_label": group_label,
        "peer_median_score": None if peer_median is None else round(peer_median, 1),
        "selected_rank": rank_by_ticker.get(selected_ticker),
        "peer_count": len(peer_rows),
        "rows": display_rows,
        "empty_reason": None,
    }


def attach_ticker_research_views(
    ticker_payload: dict[str, Any],
    scan_payload: dict[str, Any] | None = None,
    scan_payloads: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    attached = dict(ticker_payload)
    payloads = scan_payloads if scan_payloads is not None else ([scan_payload] if scan_payload is not None else load_scan_payloads_for_peers())
    universe_rows = _universe_rows_from_payloads([payload for payload in payloads if isinstance(payload, dict)])
    attached["factor_score_breakdown"] = build_factor_score_breakdown(attached)
    attached["sector_peers"] = build_sector_peer_comparison(attached, universe_rows)
    return attached
