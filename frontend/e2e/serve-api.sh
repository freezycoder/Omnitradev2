#!/usr/bin/env bash
# Boot the FastAPI app for Playwright against bundled seed and demo data.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [[ ! -x .venv/bin/python ]]; then
  echo "Missing .venv. From the repo root, run:" >&2
  echo "  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2
  exit 1
fi

export ENV="${ENV:-development}"
export OMNITRADE_WRITE_MODE="${OMNITRADE_WRITE_MODE:-local}"
export PYTHONPATH="$ROOT/frontend/e2e/offline_providers${PYTHONPATH:+:$PYTHONPATH}"

exec .venv/bin/python -m uvicorn api.main:app --host 127.0.0.1 --port 8788
