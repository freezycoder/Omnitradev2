from __future__ import annotations

import asyncio

from api import main


def test_ticker_endpoint_includes_factor_breakdown_and_sector_peers(monkeypatch):
    analysis = {
        "ticker": "AAPL",
        "company_name": "Apple Inc.",
        "sector": "Technology",
        "data_source": "cached_real",
        "fundamentals": {"sector": "Technology"},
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
        "snapshot": {"current_price": 190.0},
    }

    monkeypatch.setattr(
        "application.ticker_service.build_ticker_analysis",
        lambda ticker, data_mode="auto": analysis,
    )
    monkeypatch.setattr(
        "application.ticker_service.enrich_relative_strength_with_latest_scan",
        lambda payload: payload,
    )
    monkeypatch.setattr(
        "application.ticker_research_views.load_scan_payloads_for_peers",
        lambda: [
            {
                "long_term": [
                    {"ticker": "AAPL", "sector": "Technology", "long_term_score": 90},
                    {"ticker": "MSFT", "sector": "Technology", "long_term_score": 88},
                    {"ticker": "NVDA", "sector": "Technology", "long_term_score": 95},
                ],
                "short_term": [
                    {"ticker": "AAPL", "sector": "Technology", "short_term_score": 84},
                    {"ticker": "MSFT", "sector": "Technology", "short_term_score": 60},
                    {"ticker": "NVDA", "sector": "Technology", "short_term_score": 88},
                ],
                "market_rows": [],
            }
        ],
    )
    monkeypatch.setattr(
        "application.etf_service.EtfService.stock_exposure",
        lambda self, ticker: {"etfs": []},
    )

    payload = asyncio.run(main.ticker_analysis("aapl", data_mode="auto"))

    assert payload["ticker"] == "AAPL"
    assert payload["company_name"] == "Apple Inc."
    assert payload["asset_type"] == "STOCK"
    assert payload["factor_score_breakdown"]["factors"]
    assert payload["sector_peers"]["group_label"] == "Technology"
    assert any(row["ticker"] == "MSFT" for row in payload["sector_peers"]["rows"])
