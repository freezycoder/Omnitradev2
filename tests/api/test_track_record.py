from __future__ import annotations

from api import main
from application.track_record_service import TrackRecordService


def test_track_record_is_public_and_does_not_touch_the_runtime_database(monkeypatch):
    monkeypatch.delenv("OMNITRADE_WRITE_MODE", raising=False)
    monkeypatch.delenv("OMNITRADE_ADMIN", raising=False)

    def fail_bootstrap() -> None:
        raise AssertionError("track record must not bootstrap or seed a database")

    monkeypatch.setattr(main, "_bootstrap_database", fail_bootstrap)
    monkeypatch.setattr(main, "_require_admin_access", fail_bootstrap)

    payload = main.track_record()
    expected = TrackRecordService().build()

    assert payload["source"] == "historical_seed"
    assert payload["sufficient"] is True
    assert payload["resolved_signals"] == expected["resolved_signals"]
    assert payload["resolved_signals"] > 0
    assert payload["hit_rate"] == expected["hit_rate"]
    assert payload["average_forward_return_pct"] == expected["average_forward_return_pct"]
    assert payload["median_forward_return_pct"] == expected["median_forward_return_pct"]
    assert payload["by_score_bucket"] == expected["by_score_bucket"]
