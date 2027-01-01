---
name: verify-omnitrade
description: Drive the real OmniTrade FastAPI + Next.js stack offline and capture proof artifacts. Use after non-trivial Python or frontend changes, before opening a PR, or when the user asks to verify the app works.
---

# Verify OmniTrade

Prove changes against the **real** stack: bundled seed data, offline providers (no Yahoo/Finnhub/FRED keys), and isolated scratch storage. A green CI badge alone is **not** proof—save command output, HTTP bodies, and screenshots.

**Surfaces:** Primary = Next.js terminal (`frontend/`). Secondary = Streamlit dashboard (`app.py` / `stock_dashboard/`)—smoke manually only when you touched Streamlit pages; not part of the default harness.

## Prerequisites

From the repo root:

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
cd frontend && npm ci
```

Requires: `.venv/bin/python`, `frontend/node_modules`, and Playwright browsers (`cd frontend && npx playwright install chromium`).

## Evidence layout

Default directory: `/opt/cursor/artifacts/verify-omnitrade/` (override with `VERIFY_ARTIFACTS_DIR`).

| Artifact | What it proves |
| --- | --- |
| `pytest-focused.log` | Targeted unit/API tests passed |
| `pytest-full.log` | Full `pytest -q` summary |
| `data-dir.txt` | Temp `OMNITRADE_DATA_DIR` path used |
| `api.log` | API process stdout/stderr |
| `health.json` | Live `GET /api/health` body |
| `track-record.json` | Live `GET /api/track-record` body |
| `playwright.log` | Playwright list reporter output |
| `ticker-aapl-375px.png` | Mobile screenshot of `/ticker?ticker=AAPL` |

Copy Playwright screenshots from `frontend/test-results/screenshots/verify/` when needed.

## Doctor (quick sanity)

```bash
test -x .venv/bin/python && test -d frontend/node_modules && echo ok
curl -sf http://127.0.0.1:8788/api/health && echo "api already up" || echo "api down (expected before launch)"
```

If port `8788` is owned by another process, stop **that PID** (never `pkill -f uvicorn`).

## Workflow

### 1. Pytest — focused first

Run tests closest to your edit under `tests/`:

```bash
.venv/bin/python -m pytest tests/api/test_track_record.py tests/application/test_track_record.py -q --tb=short
```

Examples by area:

- API routes: `tests/api/test_<feature>.py`
- Application services: `tests/application/test_<feature>.py`
- Domain/scoring: `tests/domain/...`
- Storage/seed: `tests/storage/...`

Save output:

```bash
.venv/bin/python -m pytest <paths> -q --tb=short 2>&1 | tee /opt/cursor/artifacts/verify-omnitrade/pytest-focused.log
```

### 2. Launch API — temp SQLite + offline providers

Use a **throwaway** data directory so verification does not mutate `data_store/`:

```bash
export VERIFY_DATA_DIR="$(mktemp -d)"
bash .cursor/skills/verify-omnitrade/scripts/prepare-temp-data.sh
export OMNITRADE_DATA_DIR="$VERIFY_DATA_DIR"

# Same as frontend/e2e/serve-api.sh
export ENV=development
export OMNITRADE_WRITE_MODE=local
export PYTHONPATH="$PWD/frontend/e2e/offline_providers${PYTHONPATH:+:$PYTHONPATH}"
.venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8788
```

Wait until ready, then capture health (in another shell):

```bash
curl -sf http://127.0.0.1:8788/api/health | tee /opt/cursor/artifacts/verify-omnitrade/health.json
curl -sf http://127.0.0.1:8788/api/track-record | tee /opt/cursor/artifacts/verify-omnitrade/track-record.json
```

`prepare-temp-data.sh` hydrates `omnitrade.db` from `seed_data/omnitrade.db.gz`, copies bundled scan caches into the temp dir, copies `data_store/demo_data.json` (offline ticker fallback), and seeds `scan_cache/etf.json` from the Playwright fixture (same as `e2e/global-setup.ts`).

### 3. Playwright — user-critical routes (desktop + 375px)

Playwright config (`frontend/playwright.config.ts`) starts the API via `e2e/serve-api.sh` and production Next on port `3000`. For a manual run with your API already up, still prefer the full config so the frontend boots consistently:

```bash
cd frontend
npm run build
CI=1 NEXT_PUBLIC_OMNITRADE_API_URL=http://127.0.0.1:8788 npx playwright test e2e/verify-omnitrade.spec.ts
```

**Routes exercised:**

| Route | Proof |
| --- | --- |
| `/overview` | Scanner + **Track record** panel (historical seed cohorts) |
| `/ticker?ticker=AAPL` | Ticker analysis with query param |
| Mobile 375px | Same overview + ticker paths, overflow checks |

Desktop viewport: 1440×900. Mobile: 375×812 (see spec `test.use` blocks).

Existing broader smokes (optional): `e2e/smoke.spec.ts`, `e2e/smoke.mobile.spec.ts`.

### 4. Pytest — broad sweep

After UI/API proof:

```bash
.venv/bin/python -m pytest -q --tb=line 2>&1 | tee /opt/cursor/artifacts/verify-omnitrade/pytest-full.log
```

### 5. One-shot harness

Runs steps 1–4 and collects artifacts:

```bash
bash .cursor/skills/verify-omnitrade/scripts/run-verify.sh
```

Set `VERIFY_KEEP_DATA_DIR=1` to inspect the temp DB after a failed run.

### 6. Cleanup

Kill the API (and any manual Next dev server) by **PID**. Remove temp data unless `VERIFY_KEEP_DATA_DIR=1`. **Do not** delete `/opt/cursor/artifacts/verify-omnitrade/`—that is the proof bundle.

## Streamlit (secondary)

When `app.py` or `stock_dashboard/` changes:

```bash
.venv/bin/streamlit run app.py --server.headless true --server.port 8501
```

Manually open the affected page; no API keys required with bundled data. No automated proof in this skill.

## Proof standards

- Exercise paths a user would hit; do not call test-only endpoints unless an existing test already does.
- Capture **stdout/stderr and HTTP JSON** alongside UI screenshots.
- Offline providers must stay on for verification (`PYTHONPATH` includes `frontend/e2e/offline_providers`).
- If a step cannot run (missing deps, port conflict), mark it **unverified** in your PR and say why—do not claim green CI as proof.