# OmniTrade

[![Quality checks](https://github.com/freezycoder/Omnitradev2/actions/workflows/quality.yml/badge.svg)](https://github.com/freezycoder/Omnitradev2/actions/workflows/quality.yml)

**A local-first equity & ETF research terminal with multi-horizon scoring, fail-closed freshness guards, SQLite outcome tracking, and shadow-mode signal calibration.**

OmniTrade ships with a bundled SQLite signal history, cached real market scans, and a deterministic offline demo dataset—so you can boot the full FastAPI + Next.js stack locally in under two minutes with zero API keys.

---

## Interface Walkthrough

### Scanner Overview
Multi-horizon screening across US liquid leaders, international large caps, and emerging names, with score distribution charts and fail-closed stale-data guards that block actionable trade levels whenever a scan is older than 24 hours.

![OmniTrade Scanner Overview](docs/screenshots/overview.png)

### Ticker Analysis
Single-symbol research terminal combining 120-session price history (`Close`, `SMA50`, `SMA200`), long- and short-term factor scores, accounting quality / shenanigan-risk metrics, ETF overlap, news, and SEC filings.

![OmniTrade Ticker Analysis](docs/screenshots/ticker.png)

### Watchlist
Persistent local watchlist joined against the latest scan snapshot, displaying daily change, long/short model scores, recommendation badges, and one-click symbol management.

![OmniTrade Watchlist](docs/screenshots/watchlist.png)

---

## Key Capabilities

- **Multi-horizon equity scanning** (`/overview`, `/long-term`, `/short-term`, `/international`): Scores global and international liquid universes (`config/universe.py`) with separate fundamental/trend long-term models and day/swing technical setups (`domain/scoring/`, `domain/technical/`).
- **Deep ticker & accounting analysis** (`/ticker`): Renders price history with moving averages, valuation snapshots, accounting quality and completeness scoring, recent news, SEC EDGAR filings, and ETF exposure.
- **ETF screener & comparison** (`/etf`, `/etf/[symbol]`, `/etf/compare`): Filterable ETF universe (expense ratio, AUM, volume, dividend yield, sector, geography), single-fund drilldowns, multi-ETF comparison, and underlying stock overlap (`domain/etf/`).
- **Watchlist & Strategy Portfolio book** (`/watchlist`, `/portfolio`): Local persistent watchlist plus simulated `Strategy_v1` weighted execution, realized/unrealized P&L tracking, and conservative pullback benchmark comparison (`application/portfolio_*`).
- **Outcome validation & research lab** (`/performance`, `/long-term-performance`, `/calibration`): Admin-gated SQLite-backed analytics tracking hit rates, MFE/MAE, trigger sensitivity, and pre-registered promotion gates (`docs/research_promotion_gates.md`) for shadow signals.
- **Fail-closed safety defaults**: Stale or demo scans keep research visible while blocking actionable trade states and price levels; hosted APIs default to `read_only` write mode and gate validation views behind administrator access.
- **Dual UI surfaces**: Modern dark-mode Next.js terminal (`frontend/`) backed by FastAPI (`api/main.py`), alongside a Streamlit dashboard (`app.py`, `stock_dashboard/`) sharing the same `application/` and `domain/` Python layers.

---

## Architecture & Stack

```mermaid
flowchart LR
    subgraph Clients["UI Surfaces"]
        Next["Next.js 16 + React 19<br/>Tailwind CSS 4 · Recharts · TanStack Table<br/>(frontend/)"]
        Streamlit["Streamlit Dashboard<br/>Altair<br/>(app.py · stock_dashboard/)"]
    end

    subgraph Backend["Python Core"]
        API["FastAPI + Uvicorn<br/>Response cache · Write/Admin guards<br/>(api/main.py)"]
        App["Application Services<br/>Scan · Ticker · ETF · Portfolio · Calibration<br/>(application/)"]
        Domain["Pure Domain Logic<br/>Scoring · Indicators · Freshness · Promotion gates<br/>(domain/)"]
    end

    subgraph Storage["Persistence & Seed"]
        SQLite["SQLite + JSON Caches<br/>signals · outcomes · portfolio history<br/>(storage/ · data_store/)"]
        Seed["Bundled Seed & Demo Data<br/>seed_data/omnitrade.db.gz<br/>seed_data/scan_cache/ · demo_data.json"]
    end

    subgraph Providers["Market & Research Providers (providers/)"]
        YF["yfinance<br/>Prices · Fundamentals · ETFs"]
        FH["Finnhub (optional)<br/>News · EPS Surprises · ETFs"]
        SEC["SEC EDGAR (free)<br/>Filings · Form 4"]
        FRED["FRED (optional)<br/>Macro Regime"]
    end

    Next -- HTTP / JSON --> API
    API --> App
    Streamlit --> App
    App --> Domain
    App --> SQLite
    App --> Providers
    Seed -. hydrates empty runtime .-> SQLite
```

| Layer | Technology | Location |
| --- | --- | --- |
| Web Terminal | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Recharts, TanStack Table | `frontend/` |
| Alternative UI | Streamlit, Altair | `app.py`, `stock_dashboard/` |
| API Server | FastAPI, Uvicorn | `api/` |
| Services & Domain | Python 3.12, pandas, numpy (layered `application/` + pure `domain/`) | `application/`, `domain/`, `config/` |
| Storage & Seed | SQLite (`omnitrade.db`), JSON scan caches, bundled `.db.gz` + offline demo JSON | `storage/`, `seed_data/`, `data_store/` |
| Data Providers | `yfinance`, Finnhub, SEC EDGAR, FRED | `providers/` |
| Quality & CI | `pytest` (285 tests), ESLint, Next.js build, public-repo safety scanner | `tests/`, `.github/workflows/quality.yml` |

---

## Quickstart (3 Steps)

Requires **Python 3.12+** and **Node.js 20+**. No API keys are needed to run against the bundled seed and demo datasets.

**1. Install Python and frontend dependencies**

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cd frontend && npm install && cd ..
```

**2. Start the FastAPI backend** (auto-hydrates `data_store/omnitrade.db` and scan caches from `seed_data/` and enables local writes)

```bash
./run_api.sh --no-reload
```

**3. Start the Next.js frontend** (in a second terminal) and open `http://127.0.0.1:3000`. The landing page links into the terminal at `/overview`.

```bash
cd frontend && npm run dev
```

> **Optional — Streamlit UI:** Run `./run.sh --demo` to open the companion Streamlit dashboard at `http://127.0.0.1:8501`.

### Running Tests & Checks

```bash
python3 scripts/check_public_repo.py        # Secret, binary, and seed safety check
.venv/bin/pytest -q                         # Backend unit & API tests
cd frontend && npm run lint && npm run build # Frontend lint, typecheck & production build
```

### Smoke tests

Playwright opens each main navigation route against the bundled seed and demo data. No API keys. The quickstart virtualenv has to exist first.

```bash
cd frontend && npm install && npx playwright install chromium
cd frontend && npm run test:e2e
```

`npm run test:e2e` builds the frontend, starts the API and Next.js server, and writes one full-page screenshot per route to `frontend/test-results/screenshots/`. A second Playwright project repeats the public routes at 375×812, checks that the page does not overflow horizontally, and writes those shots under `frontend/test-results/screenshots/mobile/`.

---

## Operational & Safety Notes

- **Optional live data keys:** For live Finnhub headlines/EPS surprises and FRED macro context, add `FINNHUB_API_KEY` and `FRED_API_KEY` to `~/.config/omnitrade/secrets.env` (see `.env.example`). SEC EDGAR uses the SEC's free public API and requires setting `SEC_EDGAR_USER_AGENT` with a reachable contact before automated live scans. Never commit `.env` or local runtime data.
- **Shadow-mode research signals:** SEC EDGAR events, classified news, FRED macro regime, relative strength (vs. SPY and sector ETF), and earnings/PEAD drift are recorded in **shadow mode** (`UNVERIFIED`) with zero applied impact on live recommendations. Promotion is fail-closed and cannot auto-promote; see `docs/research_promotion_gates.md`.
- **Write-mode & admin controls:** API processes fail closed to `OMNITRADE_WRITE_MODE=read_only` unless `OMNITRADE_WRITE_MODE=local` is set (handled automatically by `./run_api.sh`). Validation routes (`/performance`, `/long-term-performance`, `/calibration`) require administrator access in read-only deployments.
- **macOS desktop & LAN launchers:** macOS users can double-click `run_omnitrade_web.command` for one-click local launch or `run_omnitrade_lan.command` to serve the app on their local Wi-Fi network.
- **Deployment & security:** See `DEPLOYMENT.md` for the Render (FastAPI) + Vercel (Next.js) deployment guide and `SECURITY.md` for vulnerability reporting and public-release checks (`python3 scripts/check_public_repo.py`).
- **Attributions & disclaimer:** This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis. OmniTrade is research and decision-support software, not financial advice; market data may be delayed, incomplete, or inaccurate.
