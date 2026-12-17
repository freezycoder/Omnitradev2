from __future__ import annotations

import gzip
import shutil
import sqlite3
import tempfile
from pathlib import Path
from typing import Any

from domain.evaluation.track_record import (
    TRACKED_STRATEGY_FAMILIES,
    TrackRecordObservation,
    compute_track_record,
)
from storage.seed import DATABASE_SEED_FILE


class TrackRecordService:
    """Read resolved signal outcomes and summarize the historical track record.

    The bundled gzip is expanded to a temporary file and opened with SQLite's
    read-only URI mode. A caller-supplied database uses that same read-only
    mode. Neither path commits, migrates, or opens the runtime database.
    """

    def __init__(self, db_path: Path | None = None, seed_gzip: Path | None = None) -> None:
        self._db_path = db_path
        self._seed_gzip = DATABASE_SEED_FILE if seed_gzip is None else seed_gzip

    def build(self) -> dict[str, Any]:
        try:
            observations = self._load_observations()
        except (OSError, sqlite3.DatabaseError):
            return compute_track_record([])
        return compute_track_record(observations)

    def _load_observations(self) -> list[TrackRecordObservation]:
        connection, temporary_path = self._connect()
        try:
            connection.execute("PRAGMA query_only = ON")
            placeholders = ", ".join("?" for _ in TRACKED_STRATEGY_FAMILIES)
            query = f"""
                SELECT
                    s.strategy_family,
                    s.score,
                    s.created_at,
                    s.holding_period_label,
                    o.realized_return_pct
                FROM signals s
                JOIN signal_outcomes o ON o.signal_id = s.signal_id
                WHERE s.strategy_family IN ({placeholders})
            """
            rows = connection.execute(query, TRACKED_STRATEGY_FAMILIES).fetchall()
        finally:
            connection.close()
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)
                Path(f"{temporary_path}-wal").unlink(missing_ok=True)
                Path(f"{temporary_path}-shm").unlink(missing_ok=True)
        return [
            TrackRecordObservation(
                strategy_family=str(row["strategy_family"]),
                score=float(row["score"]) if row["score"] is not None else None,
                realized_return_pct=(
                    float(row["realized_return_pct"])
                    if row["realized_return_pct"] is not None
                    else None
                ),
                created_at=str(row["created_at"]) if row["created_at"] is not None else None,
                holding_period_label=(
                    str(row["holding_period_label"])
                    if row["holding_period_label"] is not None
                    else None
                ),
            )
            for row in rows
        ]

    def _connect(self) -> tuple[sqlite3.Connection, Path | None]:
        if self._db_path is not None:
            return _open_readonly(Path(self._db_path)), None
        temporary = tempfile.NamedTemporaryFile(prefix="omnitrade-track-record-", suffix=".db", delete=False)
        temporary_path = Path(temporary.name)
        try:
            with gzip.open(self._seed_gzip, "rb") as source:
                shutil.copyfileobj(source, temporary)
            temporary.close()
            return _open_readonly(temporary_path), temporary_path
        except Exception:
            temporary.close()
            temporary_path.unlink(missing_ok=True)
            raise


def _open_readonly(path: Path) -> sqlite3.Connection:
    uri = f"{path.resolve().as_uri()}?mode=ro"
    connection = sqlite3.connect(uri, uri=True)
    connection.row_factory = sqlite3.Row
    return connection
