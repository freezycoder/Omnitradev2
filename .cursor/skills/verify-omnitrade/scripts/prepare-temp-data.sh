#!/usr/bin/env bash
# Create an isolated OMNITRADE_DATA_DIR with bundled SQLite seed + scan caches.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT"

if [[ ! -x .venv/bin/python ]]; then
  echo "Missing .venv. From repo root: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2
  exit 1
fi

if [[ -n "${VERIFY_DATA_DIR:-}" ]]; then
  DATA_DIR="$VERIFY_DATA_DIR"
else
  DATA_DIR="$(mktemp -d "${TMPDIR:-/tmp}/omnitrade-verify.XXXXXX")"
fi
mkdir -p "$DATA_DIR"

export OMNITRADE_DATA_DIR="$DATA_DIR"
.venv/bin/python -c "from storage.seed import seed_runtime_data; db, caches = seed_runtime_data(); print(f'seeded db={db} caches={caches} data_dir={__import__(\"os\").environ[\"OMNITRADE_DATA_DIR\"]}', file=__import__('sys').stderr)" >&2

# Ticker analysis offline fallback reads DATA_DIR/demo_data.json (not in omnitrade.db.gz).
BUNDLED_DEMO="$ROOT/data_store/demo_data.json"
if [[ -f "$BUNDLED_DEMO" && ! -f "$DATA_DIR/demo_data.json" ]]; then
  cp "$BUNDLED_DEMO" "$DATA_DIR/demo_data.json"
fi

ETF_TARGET="$DATA_DIR/scan_cache/etf.json"
if [[ ! -f "$ETF_TARGET" ]]; then
  mkdir -p "$(dirname "$ETF_TARGET")"
  cp "$ROOT/frontend/e2e/fixtures/etf-screener.json" "$ETF_TARGET"
fi

printf '%s\n' "$DATA_DIR"