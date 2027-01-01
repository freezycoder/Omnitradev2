---
name: verify-scan-freshness
description: Formally check OmniTrade's fail-closed scan freshness policy. Use when a change touches scan delivery, stale-data guards, trade states, price levels, or source labels, and whenever you need to prove a blocked scan cannot emit an actionable signal.
---

# Verify scan freshness

A blocked scan must not hand a user an executable trade. If `apply_scan_freshness_policy` lets a stale, demo, unavailable, or untrusted scan keep `ENTER NOW`, `CONFIRMED BREAKOUT — BUY`, `CONFIRMED BREAKDOWN — SELL`, `is_actionable_now=True`, or short-term price levels, a user can act on data the terminal promised was read-only.

This skill checks that promise on the real Python policy. It does not model a substitute function.

## When a change touches the verified code

Rerun the check after any edit to:

- `domain/signals/freshness.py` — `apply_scan_freshness_policy`, `_sanitize_short_row`, `_sanitize_trade_horizon`, `_sanitize_market_row`, `_parse_timestamp`
- `domain/signals/trade_levels.py` — `apply_scan_trade_level_policy`, which `apply_scan_freshness_policy` runs first
- `domain/signals/signal_buckets.py` — `apply_short_term_signal_buckets`, which rewrites `market_stats.actionable_now`
- `config/settings.py` — `CACHE_FRESHNESS_HOURS` and `SOURCE_CONFIG[*].allow_actionable_recommendations`
- Call sites that deliver scans: `application/scan_service.py`, `api/main.py`

Sync commit for the covered product code: `65df13a7649b5d32e7bcb96ee6f020d68ea8008a`.

If any covered file changed after that commit, treat the check as possibly stale. Rerun it. Move the sync commit forward only after you confirm this skill and `check.py` still describe the code at the new commit.

## Property

When the scan source is not allowed to emit actions, or the timestamp is missing, invalid, more than 300 seconds in the future, or older than `CACHE_FRESHNESS_HOURS` (24), the delivered payload must have:

- `data_status.is_actionable` false
- no short-term row with `is_actionable_now=True`, an actionable `trade_state`, a non-null price-level field, or `signal_bucket="active"`
- the same sanitization on nested `day_trade` and `swing_trade` objects
- no `market_rows` entry whose `trade_state` is still actionable
- every `long_term` row marked `is_actionable=False`
- `market_stats.actionable_now` equal to 0

A fresh `live` or `cached_real` scan with a valid timestamp inside the window may stay actionable. The check includes one such witness so a policy that blocks everything cannot pass.

Harm if the property breaks: the scanner can show an executable entry, target, and stop on demo or expired data.

## How to run

From the repository root:

```sh
python3 -m pip install hypothesis==6.179.0
python3 .cursor/skills/verify-scan-freshness/check.py
```

The script exits 0 on pass and 1 on a property break. It prints `PASS:` or `FAIL:` plus the scan fields that leaked.

`pytest -q` does not run this check. CI installs only `requirements.txt` and pytest.

## What the check covers

1. Exhaustive control plane: sources `live`, `cached_real`, `demo`, `unavailable`, `unknown`, `LIVE`, and empty; overrides `None`, `cached_real`, `demo`, `live`; timestamps missing, blank, invalid, now, +100s, +301s, −2h, exactly 24h, 24h+1s, −3d, and a naive ISO timestamp; actionable states `ENTER NOW`, `CONFIRMED BREAKOUT — BUY`, `CONFIRMED BREAKDOWN — SELL`.
2. Hypothesis search, 250 derandomized examples, over generated short-term rows, horizons, sources, and timestamps.
3. Input immutability: the policy must not mutate the caller's payload.
4. Independent oracle: `check.py` recomputes whether the scan may be actionable from `SOURCE_CONFIG` and the timestamp rules, then compares that to `data_status.is_actionable`.

Bounds and assumptions:

- Python `apply_scan_freshness_policy` is the function under check.
- Clock skew of up to 300 seconds in the future is treated as age 0, matching the code.
- Price-level clearing is required on `short_term` rows and nested horizons. Production `market_rows` do not carry price-level fields; leftover prices stuffed onto a market row are outside this property.
- The Next.js copy in `frontend/lib/api.ts` (`applyScanFreshnessPolicy`) is a second gate and is not executed by this check.
- Hypothesis searches a bounded generator. A pass is not a proof over every Python value.

## Bug or modeling error

A `FAIL` is a product bug when the printed payload came from the real `apply_scan_freshness_policy` and the leaked field is one this skill names. Example: a 25-hour-old `live` scan still has `short_term[0].trade_state='ENTER NOW'` or `entry_price=100.0`.

A `FAIL` is a modeling error when the oracle in `check.py` no longer matches an intentional policy change, for example a new source whose `allow_actionable_recommendations` flag is true, or a new freshness window. Update the oracle, the exhaustive lists, and this skill, then rerun. Do not weaken the property to hide a leak.

If the current code breaks the property, report the counterexample. Do not change product code unless the user asks.

## After a relevant change

1. Read the covered functions and confirm this skill still names them correctly.
2. Run the command above.
3. If the check fails, decide bug versus modeling error using the section above.
4. If the policy change was intended and the check passes against the new code, set the sync commit to the new HEAD.
