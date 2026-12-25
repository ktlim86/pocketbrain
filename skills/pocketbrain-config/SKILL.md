---
name: pocketbrain-config
description: Inspect, edit, validate, or reset pocketbrain.config.json after PocketBrain is already set up. Use when the user wants to view current settings, change ranking weights or recall limits, switch between local SQLite and Turso, or restore the locked defaults.
---

# PocketBrain config skill

Version: 1.0 (2026-12-25)

Use this skill anytime after initial setup to inspect, edit, validate, or reset `pocketbrain.config.json`. For first-time install, run `pocketbrain-init` instead. For daily memory use, run the `pocketbrain` skill.

The committed repository default is locked. Do not change those defaults in git unless the user explicitly asks to change the product defaults:

```json
{
  "database": { "url": "file:./pocketbrain.db" },
  "weights": { "w_apply": 4.0, "w_digest": 3.0, "w_visit": 1.0 },
  "recall": { "top_k": 10, "strength_boost": 0.25, "candidate_limit": 100 }
}
```

Environment overrides (these win over the file):

- `POCKETBRAIN_CONFIG_PATH` — alternate config file
- `POCKETBRAIN_DB_URL` — `file:...` or `libsql://...`
- `POCKETBRAIN_AUTH_TOKEN` — Turso auth token (environment or secret vault only)

## What each key controls

| Key | Default | Plain-English meaning |
|-----|---------|------------------------|
| `database.url` | `file:./pocketbrain.db` | Where memories live. `file:` is a local SQLite file. `libsql://` is a remote Turso database with the same schema. |
| `weights.w_apply` | `4.0` | Weight for `applied_count`. Higher means memories that were used to solve a problem rank stronger. |
| `weights.w_digest` | `3.0` | Weight for `digested_count`. Higher means processed takeaways rank stronger. |
| `weights.w_visit` | `1.0` | Weight for `visit_count`. Higher means frequently recalled memories rank stronger. |
| `recall.top_k` | `10` | Default number of memories `brain_recall` returns when the caller does not pass `top_k`. |
| `recall.strength_boost` | `0.25` | Mild live-strength multiplier on top of text relevance. `0` ranks by relevance only. |
| `recall.candidate_limit` | `100` | Maximum full-text candidates fetched before ranking. Larger values search deeper and can be slower. |

Live strength is computed at query time:

```
strength = w_apply * ln(1 + applied_count) + w_digest * ln(1 + digested_count) + w_visit * ln(1 + visit_count)
```

There is no static decay. Each counter still increments by at most `+1` per `session_id`.

## Inspect current settings

1. Read `pocketbrain.config.json` from the working directory, or from `POCKETBRAIN_CONFIG_PATH` if that variable is set.
2. Show the current values **alongside** the defaults in a two-column comparison.
3. Also report whether `POCKETBRAIN_DB_URL` or `POCKETBRAIN_AUTH_TOKEN` is set. Say "set" or "unset". Never print the token value.
4. Explain any key that differs from the default.

Example comparison:

```
database.url              current=file:./pocketbrain.db     default=file:./pocketbrain.db
weights.w_apply           current=4.0                       default=4.0
weights.w_digest          current=3.0                       default=3.0
weights.w_visit           current=1.0                       default=1.0
recall.top_k              current=10                        default=10
recall.strength_boost     current=0.25                      default=0.25
recall.candidate_limit    current=100                       default=100
POCKETBRAIN_DB_URL        unset
POCKETBRAIN_AUTH_TOKEN    unset
```

## Edit settings

1. Ask which keys to change. Leave unnamed keys untouched.
2. Validate before saving:
   - `database.url` must be a non-empty string starting with `file:` or `libsql://`
   - `weights.w_apply`, `weights.w_digest`, `weights.w_visit` must be finite numbers
   - `recall.top_k` and `recall.candidate_limit` must be positive integers
   - `recall.strength_boost` must be a finite number `>= 0`
3. If any value is invalid, explain the problem and do not write the file.
4. Write clean JSON: 2-space indent, stable key order (`database`, `weights`, `recall`), trailing newline.
5. Never add `authToken` or `POCKETBRAIN_AUTH_TOKEN` to `pocketbrain.config.json`.

## Switch SQLite ↔ Turso

### To local SQLite

1. Set `database.url` to `file:./pocketbrain.db` or the user's custom `file:` path.
2. Unset or stop using `POCKETBRAIN_AUTH_TOKEN`.
3. If the agent's MCP config sets `POCKETBRAIN_DB_URL`, update it to the same `file:` URL or remove the override.
4. Confirm `*.db`, `*.db-wal`, and `*.db-shm` stay gitignored.

### To Turso

1. Use a **dedicated** Turso database. Do not mix PocketBrain tables into an unrelated production or market-data database.
2. Set `database.url` to `libsql://<db>.turso.io` and/or set `POCKETBRAIN_DB_URL` to that URL.
3. Put `POCKETBRAIN_AUTH_TOKEN` only in environment variables, the agent's secret vault, or a gitignored `.env`.
4. Never write the token into `pocketbrain.config.json`, plugin manifests, or committed files.

## Reset to defaults

When the user asks to reset:

1. Write the locked default JSON shown at the top of this skill.
2. Remind them to unset Turso overrides if they want a fully local default.
3. Do not delete the database file unless the user explicitly asks.

## Validate and apply

After any write:

1. Re-read the file and confirm it parses as JSON.
2. Re-check every value against the validation rules above.
3. Verify with a quick read: call `brain_recall` with a known query, or run a tiny `brain_save` + `brain_recall` in a test scope such as `session:pocketbrain-config`.
4. If the MCP server is already running, remind the user to restart it. Config is loaded at process start, so a running server keeps the old values until restart.

If verification fails, restore the previous file contents and report the error without exposing secrets.

## Change log

- 1.0 (2026-12-25): inspect, edit, validate, switch backends, and reset `pocketbrain.config.json`.
