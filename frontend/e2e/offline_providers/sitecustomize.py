"""Replace yfinance for the smoke-test API process.

The smoke run uses bundled seed caches and demo_data.json. Importing this
module via PYTHONPATH makes provider calls return empty frames immediately
instead of dialing Yahoo Finance or other network data sources. Callers then
fall back to the seed cache or demo dataset.
"""

from __future__ import annotations

import sys
import types

import pandas as pd


def _empty_frame(*_args: object, **_kwargs: object) -> pd.DataFrame:
    return pd.DataFrame()


class _Ticker:
    def __init__(self, *_args: object, **_kwargs: object) -> None:
        return None

    @property
    def info(self) -> dict[str, object]:
        return {}

    def history(self, *_args: object, **_kwargs: object) -> pd.DataFrame:
        return pd.DataFrame()

    def __getattr__(self, _name: str):
        return _empty_frame


yfinance = types.ModuleType("yfinance")
yfinance.download = _empty_frame  # type: ignore[attr-defined]
yfinance.Ticker = _Ticker  # type: ignore[attr-defined]
sys.modules["yfinance"] = yfinance
