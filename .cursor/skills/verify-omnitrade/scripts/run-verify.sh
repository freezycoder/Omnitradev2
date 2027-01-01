#!/usr/bin/env bash
# End-to-end verification harness for OmniTrade (pytest, API health, Playwright).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT"

ARTIFACTS="${VERIFY_ARTIFACTS_DIR:-/opt/cursor/artifacts/verify-omnitrade}"
mkdir -p "$ARTIFACTS"

PYTEST_ARGS=()
if [[ -n "${VERIFY_PYTEST_FOCUS:-}" ]]; then
  # shellcheck disable=SC2206
  PYTEST_ARGS=($VERIFY_PYTEST_FOCUS)
fi

API_PID=""
FRONTEND_PID=""
DATA_DIR=""

cleanup() {
  local code=$?
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
    wait "$API_PID" 2>/dev/null || true
  fi
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
    wait "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [[ "${VERIFY_KEEP_DATA_DIR:-0}" != "1" ]] && [[ -n "$DATA_DIR" ]] && [[ -d "$DATA_DIR" ]]; then
    rm -rf "$DATA_DIR"
  fi
  exit "$code"
}
trap cleanup EXIT INT TERM

if [[ ! -x .venv/bin/python ]]; then
  echo "Missing .venv" >&2
  exit 1
fi

if ! .venv/bin/python -m pytest --version >/dev/null 2>&1; then
  .venv/bin/pip install -q pytest
fi

echo "==> artifacts: $ARTIFACTS"

echo "==> pytest (focused)"
if ((${#PYTEST_ARGS[@]} > 0)); then
  .venv/bin/python -m pytest "${PYTEST_ARGS[@]}" -q --tb=short 2>&1 | tee "$ARTIFACTS/pytest-focused.log"
else
  .venv/bin/python -m pytest tests/api/test_overview.py tests/api/test_track_record.py tests/application/test_track_record.py -q --tb=short 2>&1 | tee "$ARTIFACTS/pytest-focused.log"
fi

echo "==> prepare temp SQLite data dir"
DATA_DIR="$(VERIFY_DATA_DIR="${VERIFY_DATA_DIR:-}" bash .cursor/skills/verify-omnitrade/scripts/prepare-temp-data.sh)"
export OMNITRADE_DATA_DIR="$DATA_DIR"
echo "$DATA_DIR" >"$ARTIFACTS/data-dir.txt"

echo "==> start API (offline providers, port 8788)"
export ENV="${ENV:-development}"
export OMNITRADE_WRITE_MODE="${OMNITRADE_WRITE_MODE:-local}"
export PYTHONPATH="$ROOT/frontend/e2e/offline_providers${PYTHONPATH:+:$PYTHONPATH}"
.venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8788 >"$ARTIFACTS/api.log" 2>&1 &
API_PID=$!

for _ in $(seq 1 60); do
  if curl -sf "http://127.0.0.1:8788/api/health" -o "$ARTIFACTS/health.json" 2>/dev/null; then
    break
  fi
  sleep 1
done
if [[ ! -f "$ARTIFACTS/health.json" ]]; then
  echo "API health check failed; see $ARTIFACTS/api.log" >&2
  exit 1
fi
curl -sf "http://127.0.0.1:8788/api/track-record" -o "$ARTIFACTS/track-record.json"

echo "==> Playwright (overview, ticker AAPL, track record)"
cd "$ROOT/frontend"
if [[ ! -d node_modules ]]; then
  npm ci
fi
npm run build
# Reuse the API we already started (playwright.config reuseExistingServer when CI is unset).
npx playwright test e2e/verify-omnitrade.spec.ts 2>&1 | tee "$ARTIFACTS/playwright.log"

if [[ -f test-results/screenshots/mobile/ticker-aapl.png ]]; then
  cp test-results/screenshots/mobile/ticker-aapl.png "$ARTIFACTS/ticker-aapl-375px.png"
elif [[ -f test-results/screenshots/mobile/ticker-aapl-375.png ]]; then
  cp test-results/screenshots/mobile/ticker-aapl-375.png "$ARTIFACTS/ticker-aapl-375px.png"
fi

echo "==> pytest (broad)"
cd "$ROOT"
.venv/bin/python -m pytest -q --tb=line 2>&1 | tee "$ARTIFACTS/pytest-full.log"

echo "==> verify complete; proof in $ARTIFACTS"