from __future__ import annotations

from application.ticker_research_views import (
    attach_ticker_research_views,
    build_factor_score_breakdown,
    build_sector_peer_comparison,
    collect_scan_universe_rows,
)


def _ticker_payload(**overrides):
    payload = {
        "ticker": "AAPL",
        "sector": "Technology",
        "fundamentals": {"sector": "Technology", "industry": "Consumer Electronics"},
        "long_term_view": {
            "score": 90,
            "trend_factor": 52,
            "quality_factor": 68,
            "growth_factor": 68,
            "valuation_factor": 50,
            "balance_sheet_factor": 60,
        },
        "short_term_view": {"score": 84},
        "relative_strength_view": {"score": 71, "status": "outperforming"},
        "accounting_quality_view": {"accounting_quality_score": 89},
    }
    payload.update(overrides)
    return payload


def _scan_payload():
    return {
        "long_term": [
            {"ticker": "AAPL", "sector": "Technology", "long_term_score": 90, "accounting_quality_score": 89},
            {"ticker": "MSFT", "sector": "Technology", "long_term_score": 88, "accounting_quality_score": 92},
            {"ticker": "NVDA", "sector": "Technology", "long_term_score": 95, "accounting_quality_score": 80},
            {"ticker": "AVGO", "sector": "Technology", "long_term_score": 86, "accounting_quality_score": 77},
            {"ticker": "AMD", "sector": "Technology", "long_term_score": 81, "accounting_quality_score": 74},
            {"ticker": "ORCL", "sector": "Technology", "long_term_score": 79, "accounting_quality_score": 70},
            {"ticker": "CRM", "sector": "Technology", "long_term_score": 77, "accounting_quality_score": 73},
            {"ticker": "TSM", "sector": "Technology", "long_term_score": 91, "accounting_quality_score": 85},
            {"ticker": "JPM", "sector": "Financial Services", "long_term_score": 72, "accounting_quality_score": 80},
            {"ticker": "XOM", "sector": "Energy", "long_term_score": 68, "accounting_quality_score": 75},
        ],
        "short_term": [
            {"ticker": "AAPL", "sector": "Technology", "short_term_score": 84},
            {"ticker": "MSFT", "sector": "Technology", "short_term_score": 60},
            {"ticker": "NVDA", "sector": "Technology", "short_term_score": 88},
            {"ticker": "AVGO", "sector": "Technology", "short_term_score": 70},
            {"ticker": "AMD", "sector": "Technology", "short_term_score": 66},
            {"ticker": "ORCL", "sector": "Technology", "short_term_score": 58},
            {"ticker": "CRM", "sector": "Technology", "short_term_score": 55},
            {"ticker": "TSM", "sector": "Technology", "short_term_score": 73},
            {"ticker": "JPM", "sector": "Financial Services", "short_term_score": 61},
            {"ticker": "XOM", "sector": "Energy", "short_term_score": 50},
        ],
        "market_rows": [
            {"ticker": "AAPL", "long_term_score": 90, "short_term_score": 84, "relative_strength_score": 71},
            {"ticker": "MSFT", "long_term_score": 88, "short_term_score": 60, "relative_strength_score": 64},
            {"ticker": "NVDA", "long_term_score": 95, "short_term_score": 88, "relative_strength_score": 90},
            {"ticker": "AVGO", "long_term_score": 86, "short_term_score": 70, "relative_strength_score": 77},
            {"ticker": "AMD", "long_term_score": 81, "short_term_score": 66, "relative_strength_score": 69},
            {"ticker": "ORCL", "long_term_score": 79, "short_term_score": 58, "relative_strength_score": 55},
            {"ticker": "CRM", "long_term_score": 77, "short_term_score": 55, "relative_strength_score": 52},
            {"ticker": "TSM", "long_term_score": 91, "short_term_score": 73, "relative_strength_score": 82},
            {"ticker": "JPM", "long_term_score": 72, "short_term_score": 61, "relative_strength_score": 48},
            {"ticker": "XOM", "long_term_score": 68, "short_term_score": 50, "relative_strength_score": 41},
        ],
    }


def test_factor_breakdown_uses_real_ticker_fields():
    breakdown = build_factor_score_breakdown(_ticker_payload())

    assert breakdown["scale_min"] == 0
    assert breakdown["scale_max"] == 100
    by_key = {item["key"]: item for item in breakdown["factors"]}
    assert by_key["long_term_score"]["value"] == 90
    assert by_key["short_term_score"]["value"] == 84
    assert by_key["relative_strength"]["value"] == 71
    assert by_key["accounting_quality"]["value"] == 89
    assert by_key["trend_factor"]["value"] == 52
    assert by_key["quality_factor"]["value"] == 68
    assert by_key["growth_factor"]["value"] == 68
    assert by_key["valuation_factor"]["value"] == 50
    assert by_key["balance_sheet_factor"]["value"] == 60
    assert all(item["available"] is True for item in breakdown["factors"])
    assert by_key["long_term_score"]["label"] == "Long-term score"
    assert by_key["relative_strength"]["label"] == "Relative strength"


def test_factor_breakdown_marks_missing_relative_strength_unavailable():
    payload = _ticker_payload(
        relative_strength_view={"score": None, "status": "unavailable"},
    )
    breakdown = build_factor_score_breakdown(payload)
    relative_strength = next(item for item in breakdown["factors"] if item["key"] == "relative_strength")

    assert relative_strength["available"] is False
    assert relative_strength["value"] is None
    assert "unavailable" in relative_strength["unavailable_reason"].lower()


def test_factor_breakdown_does_not_invent_missing_model_factors():
    payload = _ticker_payload()
    payload["long_term_view"] = {"score": 90}
    breakdown = build_factor_score_breakdown(payload)
    trend = next(item for item in breakdown["factors"] if item["key"] == "trend_factor")

    assert trend["available"] is False
    assert trend["value"] is None


def test_sector_peers_include_selected_ticker_and_same_sector_names_sorted_by_score():
    comparison = build_sector_peer_comparison(_ticker_payload(), collect_scan_universe_rows(_scan_payload()))

    tickers = [row["ticker"] for row in comparison["rows"]]
    assert comparison["group_by"] == "sector"
    assert comparison["group_label"] == "Technology"
    assert comparison["empty_reason"] is None
    assert "AAPL" in tickers
    assert "JPM" not in tickers
    assert "XOM" not in tickers
    assert tickers[0] == "NVDA"
    assert comparison["rows"][0]["score"] >= comparison["rows"][1]["score"]
    selected = next(row for row in comparison["rows"] if row["ticker"] == "AAPL")
    assert selected["is_selected"] is True
    assert selected["long_term_score"] == 90
    assert selected["short_term_score"] == 84
    assert selected["relative_strength_score"] == 71
    assert len([row for row in comparison["rows"] if not row["is_selected"]]) <= 6
    assert selected["sector_rank"] == 3
    assert selected["delta_vs_peer_median"] == 4.0


def test_selected_rank_uses_current_ticker_score_when_it_differs_from_scan():
    payload = _ticker_payload()
    payload["long_term_view"]["score"] = 100
    comparison = build_sector_peer_comparison(payload, collect_scan_universe_rows(_scan_payload()))
    selected = next(row for row in comparison["rows"] if row["ticker"] == "AAPL")

    assert selected["score"] == 100
    assert selected["sector_rank"] == 1
    assert comparison["rows"][0]["ticker"] == "AAPL"


def test_sector_peers_fall_back_to_industry_when_sector_missing():
    payload = _ticker_payload(sector="N/A", fundamentals={"industry": "Consumer Electronics"})
    rows = [
        {"ticker": "AAPL", "industry": "Consumer Electronics", "long_term_score": 90, "short_term_score": 84},
        {"ticker": "SONY", "industry": "Consumer Electronics", "long_term_score": 70, "short_term_score": 60},
        {"ticker": "MSFT", "industry": "Software", "long_term_score": 88, "short_term_score": 60},
    ]
    comparison = build_sector_peer_comparison(payload, rows)

    assert comparison["group_by"] == "industry"
    assert comparison["group_label"] == "Consumer Electronics"
    assert [row["ticker"] for row in comparison["rows"]] == ["AAPL", "SONY"]


def test_sector_peers_recover_sector_from_scan_row_when_ticker_sector_missing():
    payload = _ticker_payload(sector="N/A", fundamentals={})
    comparison = build_sector_peer_comparison(payload, collect_scan_universe_rows(_scan_payload()))

    assert comparison["group_by"] == "sector"
    assert comparison["group_label"] == "Technology"
    assert any(row["ticker"] == "MSFT" for row in comparison["rows"])


def test_sector_peers_empty_when_sector_and_industry_missing():
    payload = _ticker_payload(sector="N/A", fundamentals={})
    rows = [
        {"ticker": "AAPL", "long_term_score": 90, "short_term_score": 84},
        {"ticker": "MSFT", "long_term_score": 88, "short_term_score": 60},
    ]
    comparison = build_sector_peer_comparison(payload, rows)

    assert comparison["rows"] == []
    assert comparison["empty_reason"]
    assert "peer" in comparison["empty_reason"].lower()


def test_sector_peers_empty_when_no_matching_universe_rows():
    payload = _ticker_payload(sector="Utilities")
    comparison = build_sector_peer_comparison(payload, collect_scan_universe_rows(_scan_payload()))

    assert comparison["rows"] == []
    assert comparison["empty_reason"]


def test_attach_ticker_research_views_preserves_existing_payload_fields():
    payload = _ticker_payload()
    payload["company_name"] = "Apple Inc."
    attached = attach_ticker_research_views(payload, scan_payload=_scan_payload())

    assert attached["company_name"] == "Apple Inc."
    assert attached["long_term_view"]["score"] == 90
    assert attached["factor_score_breakdown"]["factors"]
    assert attached["sector_peers"]["rows"]
