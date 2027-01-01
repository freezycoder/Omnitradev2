#!/usr/bin/env python3
"""Check that stale, demo, or untrusted scans cannot emit actionable trade signals.

Runs the real ``apply_scan_freshness_policy`` function. Exhausts the source and
timestamp control plane, then searches generated payloads with Hypothesis.
"""

from __future__ import annotations

import sys
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from config.settings import CACHE_FRESHNESS_HOURS, SOURCE_CONFIG
from domain.signals.freshness import apply_scan_freshness_policy

HYPOTHESIS_VERSION = "6.179.0"
NOW = datetime(2026, 7, 13, 12, 0, tzinfo=UTC)
ACTIONABLE_STATES = {
    "ENTER NOW",
    "CONFIRMED BREAKOUT — BUY",
    "CONFIRMED BREAKDOWN — SELL",
}
PRICE_LEVEL_FIELDS = (
    "entry_price",
    "target_price",
    "stop_loss_price",
    "breakout_level",
    "breakdown_level",
    "entry",
    "target",
    "stop_loss",
)
ALLOWED_SOURCES = {
    key for key, meta in SOURCE_CONFIG.items() if meta.allow_actionable_recommendations
}


class CheckFailure(AssertionError):
    """A property break, reported in scan-payload terms."""


def _parse_timestamp(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str) and value.strip():
        try:
            parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    return parsed.astimezone(UTC) if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def expected_actionable(
    payload: dict[str, Any],
    *,
    source_override: str | None,
    now: datetime,
    max_age_hours: float,
) -> bool:
    source = str(source_override or payload.get("source") or "unavailable").strip().lower()
    captured_at = _parse_timestamp(payload.get("updated_at"))
    age_seconds: float | None = None
    timestamp_valid = captured_at is not None
    if captured_at is not None:
        age_seconds = (now - captured_at).total_seconds()
        if age_seconds < -300:
            timestamp_valid = False
        elif age_seconds < 0:
            age_seconds = 0.0
    temporally_fresh = bool(
        timestamp_valid
        and age_seconds is not None
        and age_seconds <= max(float(max_age_hours), 0.0) * 3600
    )
    return source in ALLOWED_SOURCES and temporally_fresh


def _actionable_state(value: Any) -> bool:
    return str(value or "").strip().upper() in ACTIONABLE_STATES


def _present_price_fields(record: dict[str, Any]) -> list[str]:
    leaked = []
    for field in PRICE_LEVEL_FIELDS:
        if field in record and record[field] is not None:
            leaked.append(f"{field}={record[field]!r}")
    return leaked


def assert_blocked_payload(protected: dict[str, Any], *, context: str) -> None:
    status = protected.get("data_status")
    if not isinstance(status, dict):
        raise CheckFailure(f"{context}: missing data_status")
    if status.get("is_actionable") is not False:
        raise CheckFailure(
            f"{context}: blocked scan still reports is_actionable={status.get('is_actionable')!r}"
        )

    stats = protected.get("market_stats") if isinstance(protected.get("market_stats"), dict) else {}
    if stats.get("actionable_now") not in (0, None):
        raise CheckFailure(
            f"{context}: blocked scan still reports actionable_now={stats.get('actionable_now')!r}"
        )

    for index, row in enumerate(protected.get("short_term") or []):
        if not isinstance(row, dict):
            continue
        prefix = f"{context}: short_term[{index}] {row.get('ticker')!r}"
        if row.get("is_actionable_now") is True:
            raise CheckFailure(f"{prefix} is still is_actionable_now=True")
        if _actionable_state(row.get("trade_state")):
            raise CheckFailure(f"{prefix} still has trade_state={row.get('trade_state')!r}")
        leaked = _present_price_fields(row)
        if leaked:
            raise CheckFailure(f"{prefix} still exposes price levels: {', '.join(leaked)}")
        if row.get("signal_bucket") == "active":
            raise CheckFailure(f"{prefix} is still in the active bucket")
        for horizon_key in ("day_trade", "swing_trade"):
            horizon = row.get(horizon_key)
            if not isinstance(horizon, dict):
                continue
            horizon_prefix = f"{prefix}.{horizon_key}"
            if horizon.get("is_actionable_now") is True:
                raise CheckFailure(f"{horizon_prefix} is still is_actionable_now=True")
            if _actionable_state(horizon.get("trade_state")):
                raise CheckFailure(
                    f"{horizon_prefix} still has trade_state={horizon.get('trade_state')!r}"
                )
            leaked = _present_price_fields(horizon)
            if leaked:
                raise CheckFailure(
                    f"{horizon_prefix} still exposes price levels: {', '.join(leaked)}"
                )

    for index, row in enumerate(protected.get("market_rows") or []):
        if not isinstance(row, dict):
            continue
        if _actionable_state(row.get("trade_state")):
            raise CheckFailure(
                f"{context}: market_rows[{index}] {row.get('ticker')!r} still has "
                f"trade_state={row.get('trade_state')!r}"
            )

    for index, row in enumerate(protected.get("long_term") or []):
        if not isinstance(row, dict):
            continue
        if row.get("is_actionable") is not False:
            raise CheckFailure(
                f"{context}: long_term[{index}] {row.get('ticker')!r} is_actionable="
                f"{row.get('is_actionable')!r}"
            )


def canonical_payload(
    *,
    source: str = "live",
    updated_at: Any = None,
    trade_state: str = "ENTER NOW",
) -> dict[str, Any]:
    return {
        "source": source,
        "updated_at": updated_at,
        "market_stats": {"short_candidates": 1},
        "long_term": [{"ticker": "AAPL", "recommendation_label": "BUY"}],
        "short_term": [
            {
                "ticker": "AAPL",
                "current_price": 100.0,
                "trade_state": trade_state,
                "recommendation_label": "BUY",
                "is_actionable_now": True,
                "entry": "Enter near $100",
                "target": "Target near $110",
                "stop_loss": "Stop near $95",
                "entry_price": 100.0,
                "target_price": 110.0,
                "stop_loss_price": 95.0,
                "breakout_level": 101.0,
                "breakdown_level": 90.0,
                "day_trade": {
                    "trade_state": "ENTER NOW",
                    "entry_price": 100.0,
                    "target_price": 102.0,
                    "stop_loss_price": 99.0,
                },
                "swing_trade": {
                    "trade_state": "CONFIRMED BREAKOUT — BUY",
                    "entry_price": 100.0,
                    "target_price": 120.0,
                    "stop_loss_price": 90.0,
                },
            }
        ],
        "market_rows": [{"ticker": "AAPL", "trade_state": trade_state}],
    }


def run_one(
    payload: dict[str, Any],
    *,
    source_override: str | None = None,
    now: datetime = NOW,
    max_age_hours: float = CACHE_FRESHNESS_HOURS,
    context: str,
) -> dict[str, Any]:
    original = deepcopy(payload)
    protected = apply_scan_freshness_policy(
        payload,
        source_override=source_override,
        now=now,
        max_age_hours=max_age_hours,
    )
    if payload != original:
        raise CheckFailure(f"{context}: apply_scan_freshness_policy mutated its input payload")

    should_allow = expected_actionable(
        payload,
        source_override=source_override,
        now=now,
        max_age_hours=max_age_hours,
    )
    status = protected.get("data_status") if isinstance(protected.get("data_status"), dict) else {}
    reported = bool(status.get("is_actionable"))
    if reported != should_allow:
        raise CheckFailure(
            f"{context}: policy reported is_actionable={reported}, "
            f"but source/timestamp rules require {should_allow}. "
            f"source={protected.get('source')!r} updated_at={payload.get('updated_at')!r} "
            f"status={status.get('status')!r}"
        )
    if not should_allow:
        assert_blocked_payload(protected, context=context)
    return protected


def exhaustive_control_plane() -> int:
    sources = [
        "live",
        "cached_real",
        "demo",
        "unavailable",
        "unknown",
        "LIVE",
        "",
    ]
    overrides: list[str | None] = [None, "cached_real", "demo", "live"]
    timestamps: list[Any] = [
        None,
        "",
        "not-a-timestamp",
        NOW.isoformat(),
        (NOW + timedelta(seconds=100)).isoformat(),
        (NOW + timedelta(seconds=301)).isoformat(),
        (NOW - timedelta(hours=2)).isoformat(),
        (NOW - timedelta(hours=CACHE_FRESHNESS_HOURS)).isoformat(),
        (NOW - timedelta(hours=CACHE_FRESHNESS_HOURS, seconds=1)).isoformat(),
        (NOW - timedelta(days=3)).isoformat(),
        NOW.replace(tzinfo=None).isoformat(),
    ]
    states = ["ENTER NOW", "CONFIRMED BREAKOUT — BUY", "CONFIRMED BREAKDOWN — SELL"]
    checked = 0
    for source in sources:
        for override in overrides:
            for updated_at in timestamps:
                for trade_state in states:
                    payload = canonical_payload(
                        source=source,
                        updated_at=updated_at,
                        trade_state=trade_state,
                    )
                    context = (
                        f"exhaustive source={source!r} override={override!r} "
                        f"updated_at={updated_at!r} trade_state={trade_state!r}"
                    )
                    run_one(payload, source_override=override, context=context)
                    checked += 1
    return checked


def positive_witness() -> None:
    payload = canonical_payload(updated_at=(NOW - timedelta(hours=2)).isoformat())
    protected = run_one(payload, context="fresh live witness")
    row = protected["short_term"][0]
    if protected["data_status"]["is_actionable"] is not True:
        raise CheckFailure("fresh live witness was blocked")
    if row["trade_state"] != "ENTER NOW" or row["is_actionable_now"] is not True:
        raise CheckFailure("fresh live witness lost its actionable ENTER NOW state")
    if row["entry_price"] != 100.0:
        raise CheckFailure("fresh live witness lost entry_price")
    if row.get("signal_bucket") != "active":
        raise CheckFailure("fresh live witness was not classified active")


def generated_payloads() -> int:
    try:
        import hypothesis
        from hypothesis import HealthCheck, given, settings, strategies as st
    except ImportError as exc:
        raise SystemExit(
            "Hypothesis is required. Install the pinned verifier with:\n"
            f"  python3 -m pip install hypothesis=={HYPOTHESIS_VERSION}"
        ) from exc

    if hypothesis.__version__ != HYPOTHESIS_VERSION:
        print(
            f"warning: Hypothesis {hypothesis.__version__} is installed; "
            f"this check was pinned to {HYPOTHESIS_VERSION}",
            file=sys.stderr,
        )

    price = st.one_of(
        st.none(),
        st.floats(min_value=0.01, max_value=500.0, allow_nan=False, allow_infinity=False),
        st.just(0.0),
        st.just(-1.0),
    )
    trade_state = st.sampled_from(
        [
            "ENTER NOW",
            "CONFIRMED BREAKOUT — BUY",
            "CONFIRMED BREAKDOWN — SELL",
            "BREAKOUT WATCH",
            "NO TRADE — RANGE",
            "enter now",
            "",
        ]
    )
    horizon = st.fixed_dictionaries(
        {
            "trade_state": trade_state,
            "entry_price": price,
            "target_price": price,
            "stop_loss_price": price,
            "is_actionable_now": st.booleans(),
        }
    )
    short_row = st.fixed_dictionaries(
        {
            "ticker": st.sampled_from(["AAPL", "MSFT", "NVDA"]),
            "current_price": price,
            "trade_state": trade_state,
            "recommendation_label": st.sampled_from(["BUY", "WATCHLIST", ""]),
            "is_actionable_now": st.one_of(st.booleans(), st.just(1), st.just("yes")),
            "entry": st.one_of(st.none(), st.just("Enter near $100")),
            "target": st.one_of(st.none(), st.just("Target near $110")),
            "stop_loss": st.one_of(st.none(), st.just("Stop near $95")),
            "entry_price": price,
            "target_price": price,
            "stop_loss_price": price,
            "breakout_level": price,
            "breakdown_level": price,
            "day_trade": st.one_of(st.none(), horizon),
            "swing_trade": st.one_of(st.none(), horizon),
        }
    )
    payload_strategy = st.fixed_dictionaries(
        {
            "source": st.sampled_from(
                ["live", "cached_real", "demo", "unavailable", "unknown", "LIVE", ""]
            ),
            "updated_at": st.one_of(
                st.none(),
                st.just("bogus"),
                st.datetimes(
                    min_value=datetime(2026, 7, 10),
                    max_value=datetime(2026, 7, 14),
                    timezones=st.just(UTC),
                ).map(lambda value: value.isoformat()),
            ),
            "short_term": st.lists(short_row, min_size=0, max_size=3),
            "long_term": st.lists(
                st.fixed_dictionaries(
                    {
                        "ticker": st.sampled_from(["AAPL", "MSFT"]),
                        "recommendation_label": st.just("BUY"),
                    }
                ),
                min_size=0,
                max_size=2,
            ),
            "market_rows": st.lists(
                st.fixed_dictionaries(
                    {
                        "ticker": st.sampled_from(["AAPL", "MSFT"]),
                        "trade_state": trade_state,
                    }
                ),
                min_size=0,
                max_size=3,
            ),
        }
    )
    override_strategy = st.sampled_from([None, "cached_real", "demo", "live", "unavailable"])

    checked = {"count": 0}

    @settings(
        max_examples=250,
        derandomize=True,
        deadline=None,
        suppress_health_check=[HealthCheck.too_slow],
    )
    @given(payload=payload_strategy, source_override=override_strategy)
    def _search(payload: dict[str, Any], source_override: str | None) -> None:
        run_one(
            payload,
            source_override=source_override,
            context=f"generated source={payload.get('source')!r} override={source_override!r}",
        )
        checked["count"] += 1

    _search()
    return checked["count"]


def main() -> int:
    try:
        exhaustive = exhaustive_control_plane()
        positive_witness()
        generated = generated_payloads()
    except CheckFailure as exc:
        print(f"FAIL: {exc}")
        return 1
    print(
        "PASS: blocked scans cannot emit actionable states or short-term price levels. "
        f"exhaustive={exhaustive} generated={generated} freshness_hours={CACHE_FRESHNESS_HOURS}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
