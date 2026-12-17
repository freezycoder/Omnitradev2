from __future__ import annotations

import gzip
import shutil
import sqlite3
from pathlib import Path
from statistics import median

from application.track_record_service import TrackRecordService
from domain.evaluation.track_record import TrackRecordObservation, compute_track_record
from storage.seed import DATABASE_SEED_FILE
from storage.sqlite import initialize_database


def _observation(
    *,
    strategy_family: str,
    score: float | None,
    realized_return_pct: float | None,
    created_at: str | None,
    holding_period_label: str | None = None,
) -> TrackRecordObservation:
    return TrackRecordObservation(
        strategy_family=strategy_family,
        score=score,
        realized_return_pct=realized_return_pct,
        created_at=created_at,
        holding_period_label=holding_period_label,
    )


def _fixture_rows() -> list[TrackRecordObservation]:
    return [
        _observation(
            strategy_family="short_term_day",
            score=85,
            realized_return_pct=2.0,
            created_at="2026-04-01T14:00:00+00:00",
            holding_period_label="1-2 Days",
        ),
        _observation(
            strategy_family="short_term_day",
            score=82,
            realized_return_pct=-1.0,
            created_at="2026-04-02T14:00:00+00:00",
            holding_period_label="1-2 Days",
        ),
        _observation(
            strategy_family="short_term_swing",
            score=72,
            realized_return_pct=4.0,
            created_at="2026-04-03T14:00:00+00:00",
            holding_period_label="5-15 Days",
        ),
        _observation(
            strategy_family="short_term_swing",
            score=65,
            realized_return_pct=0.0,
            created_at="2026-04-04T14:00:00+00:00",
            holding_period_label="5-15 Days",
        ),
        _observation(
            strategy_family="short_term_day",
            score=90,
            realized_return_pct=None,
            created_at="2026-04-05T14:00:00+00:00",
            holding_period_label="1-2 Days",
        ),
        _observation(
            strategy_family="long_term_3m",
            score=88,
            realized_return_pct=float("nan"),
            created_at="2026-04-06T14:00:00+00:00",
            holding_period_label="3M",
        ),
    ]


def test_hit_rate_counts_only_positive_forward_returns() -> None:
    payload = compute_track_record(_fixture_rows())

    assert payload["sufficient"] is True
    assert payload["resolved_signals"] == 4
    assert payload["sample_size"] == 4
    assert payload["hits"] == 2
    assert payload["hit_rate"] == 50.0


def test_average_and_median_forward_return() -> None:
    payload = compute_track_record(_fixture_rows())

    assert payload["average_forward_return_pct"] == 1.25
    assert payload["median_forward_return_pct"] == 1.0


def test_score_buckets_follow_existing_thresholds() -> None:
    payload = compute_track_record(_fixture_rows())
    buckets = {row["score_bucket"]: row for row in payload["by_score_bucket"]}

    assert list(buckets) == ["80+", "70-79", "60-69"]
    assert buckets["80+"]["resolved_signals"] == 2
    assert buckets["80+"]["hits"] == 1
    assert buckets["80+"]["hit_rate"] == 50.0
    assert buckets["80+"]["average_forward_return_pct"] == 0.5
    assert buckets["70-79"]["hit_rate"] == 100.0
    assert buckets["70-79"]["resolved_signals"] == 1
    assert buckets["60-69"]["hits"] == 0
    assert buckets["60-69"]["hit_rate"] == 0.0


def test_horizon_breakdown_uses_logged_windows() -> None:
    payload = compute_track_record(_fixture_rows())
    horizons = {row["horizon"]: row for row in payload["by_horizon"]}

    assert list(horizons) == ["1-2 Days", "5-15 Days"]
    assert horizons["1-2 Days"]["resolved_signals"] == 2
    assert horizons["1-2 Days"]["hit_rate"] == 50.0
    assert horizons["1-2 Days"]["average_forward_return_pct"] == 0.5
    assert horizons["5-15 Days"]["resolved_signals"] == 2
    assert horizons["5-15 Days"]["hits"] == 1
    assert horizons["5-15 Days"]["average_forward_return_pct"] == 2.0
    assert payload["period_start"] == "2026-04-01"
    assert payload["period_end"] == "2026-04-04"


def test_odd_sample_median_is_the_middle_return() -> None:
    payload = compute_track_record(
        [
            _observation(
                strategy_family="short_term_day",
                score=55,
                realized_return_pct=value,
                created_at="2026-05-01T00:00:00+00:00",
                holding_period_label="1-2 Days",
            )
            for value in (3.0, -2.0, 9.0)
        ]
    )

    assert payload["resolved_signals"] == 3
    assert payload["hits"] == 2
    assert payload["hit_rate"] == 66.7
    assert payload["median_forward_return_pct"] == 3.0
    assert payload["by_score_bucket"][0]["score_bucket"] == "50-59"


def test_empty_fixture_is_insufficient() -> None:
    payload = compute_track_record([])

    assert payload["sufficient"] is False
    assert payload["resolved_signals"] == 0
    assert payload["sample_size"] == 0
    assert payload["hit_rate"] is None
    assert payload["average_forward_return_pct"] is None
    assert payload["median_forward_return_pct"] is None
    assert payload["by_score_bucket"] == []
    assert payload["by_horizon"] == []
    assert payload["period_start"] is None
    assert payload["period_end"] is None
    assert payload["source_label"] == "Historical seed data"
    assert "positive" in payload["methodology"]


def _insert_signal(
    connection: sqlite3.Connection,
    *,
    signal_id: str,
    strategy_family: str,
    score: float,
    created_at: str,
    holding_period_label: str,
) -> None:
    connection.execute(
        """
        INSERT INTO signals (
            signal_id,
            dedupe_key,
            created_at,
            ticker,
            strategy_family,
            signal_origin,
            source_quality,
            model_version,
            recommendation_label,
            recommendation_confidence,
            score,
            holding_period_label,
            feature_snapshot_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            signal_id,
            signal_id,
            created_at,
            "AAPL",
            strategy_family,
            "test",
            "live",
            "test",
            "Strong Setup",
            "High",
            score,
            holding_period_label,
            "{}",
        ),
    )


def _insert_outcome(
    connection: sqlite3.Connection,
    *,
    signal_id: str,
    realized_return_pct: float | None,
    evaluated_at: str = "2026-04-10T00:00:00+00:00",
) -> None:
    connection.execute(
        """
        INSERT INTO signal_outcomes (
            outcome_id,
            signal_id,
            evaluated_at,
            status,
            resolution_reason,
            realized_return_pct
        ) VALUES (?, ?, ?, ?, ?, ?)
        """,
        (
            f"outcome-{signal_id}",
            signal_id,
            evaluated_at,
            "expired",
            "holding_window_expired_without_target_or_stop",
            realized_return_pct,
        ),
    )


def test_service_reads_small_sqlite_fixture_without_writing(tmp_path: Path) -> None:
    db_path = tmp_path / "track-record.db"
    initialize_database(db_path)
    with sqlite3.connect(db_path) as connection:
        _insert_signal(
            connection,
            signal_id="hit",
            strategy_family="short_term_day",
            score=81,
            created_at="2026-04-09T14:45:00+00:00",
            holding_period_label="1-2 Days",
        )
        _insert_outcome(connection, signal_id="hit", realized_return_pct=1.5)
        _insert_signal(
            connection,
            signal_id="miss",
            strategy_family="short_term_swing",
            score=64,
            created_at="2026-04-11T14:45:00+00:00",
            holding_period_label="5-15 Days",
        )
        _insert_outcome(connection, signal_id="miss", realized_return_pct=-0.5)
        _insert_signal(
            connection,
            signal_id="open",
            strategy_family="short_term_day",
            score=77,
            created_at="2026-04-12T14:45:00+00:00",
            holding_period_label="1-2 Days",
        )
        connection.commit()

    before = db_path.read_bytes()
    payload = TrackRecordService(db_path=db_path).build()
    after = db_path.read_bytes()

    assert after == before
    assert payload["sufficient"] is True
    assert payload["resolved_signals"] == 2
    assert payload["hits"] == 1
    assert payload["hit_rate"] == 50.0
    assert payload["average_forward_return_pct"] == 0.5
    assert payload["median_forward_return_pct"] == 0.5
    assert payload["period_start"] == "2026-04-09"
    assert payload["period_end"] == "2026-04-11"
    assert [row["horizon"] for row in payload["by_horizon"]] == ["1-2 Days", "5-15 Days"]


def test_bundled_seed_matches_an_independent_count(tmp_path: Path) -> None:
    before = DATABASE_SEED_FILE.read_bytes()
    payload = TrackRecordService().build()
    after = DATABASE_SEED_FILE.read_bytes()

    db_path = tmp_path / "seed.db"
    with gzip.open(DATABASE_SEED_FILE, "rb") as source, db_path.open("wb") as destination:
        shutil.copyfileobj(source, destination)
    connection = sqlite3.connect(f"{db_path.resolve().as_uri()}?mode=ro", uri=True)
    connection.row_factory = sqlite3.Row
    rows = connection.execute(
        """
        SELECT o.realized_return_pct
        FROM signals s
        JOIN signal_outcomes o ON o.signal_id = s.signal_id
        WHERE s.strategy_family IN (
            'short_term_day',
            'short_term_swing',
            'long_term_3m',
            'long_term_6m',
            'long_term_12m'
        )
          AND o.realized_return_pct IS NOT NULL
        """
    ).fetchall()
    connection.close()

    returns = [float(row["realized_return_pct"]) for row in rows]
    hits = sum(1 for value in returns if value > 0)

    assert after == before
    assert payload["sufficient"] is True
    assert payload["resolved_signals"] == len(returns)
    assert payload["hits"] == hits
    assert payload["hit_rate"] == round(hits / len(returns) * 100, 1)
    assert payload["average_forward_return_pct"] == round(sum(returns) / len(returns), 2)
    assert payload["median_forward_return_pct"] == round(float(median(returns)), 2)
    assert payload["by_score_bucket"]
    assert payload["period_start"] <= payload["period_end"]


def test_missing_seed_is_an_empty_track_record(tmp_path: Path) -> None:
    payload = TrackRecordService(seed_gzip=tmp_path / "missing.db.gz").build()

    assert payload["sufficient"] is False
    assert payload["resolved_signals"] == 0
    assert payload["by_score_bucket"] == []
