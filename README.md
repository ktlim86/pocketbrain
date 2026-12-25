# PocketBrain

Your pocket-size second brain that you carry with you.

PocketBrain is a lightweight, SQLite-first (Turso-compatible) second-brain MCP server and agent plugin. It stores concepts, preferences, mechanisms, and ideas in three lean tables, ranks them with live memory strength, and recalls across domains the way a human brain links unrelated knowledge.

## How to Use

Install dependencies and build:

```bash
npm install
npm run build
```

Start the stdio MCP server (Cursor, Claude Code, Grok Build, Antigravity, Genie Code CLI):

```bash
npx pocketbrain-mcp
```

Start the stateless HTTP MCP server (Databricks Genie Code Workspace UI and remote clients):

```bash
npx pocketbrain-http
```

The HTTP endpoint is `http://127.0.0.1:8787/mcp`. Override the port with `POCKETBRAIN_HTTP_PORT`.

### MCP tools

| Tool | Purpose |
|------|---------|
| `brain_save` | Store a concept, preference, mechanism, idea, task, note, or rule |
| `brain_recall` | Full-text recall with live strength ranking and optional cross-domain hops |
| `brain_digest` | Process (`mode=digest`) or apply (`mode=apply`) memories |

### Configuration

`pocketbrain.config.json` ships with local SQLite defaults:

```json
{
  "database": { "url": "file:./pocketbrain.db" },
  "weights": { "w_apply": 4.0, "w_digest": 3.0, "w_visit": 1.0 },
  "recall": { "top_k": 10, "strength_boost": 0.25, "candidate_limit": 100 }
}
```

Environment overrides:

- `POCKETBRAIN_CONFIG_PATH` — alternate config file
- `POCKETBRAIN_DB_URL` — `file:./pocketbrain.db` or `libsql://...`
- `POCKETBRAIN_AUTH_TOKEN` — Turso auth token
- `POCKETBRAIN_HTTP_PORT` — HTTP listen port

Live strength is computed at query time:

```
strength = w_apply * ln(1 + applied_count) + w_digest * ln(1 + digested_count) + w_visit * ln(1 + visit_count)
```

Each counter increments by at most +1 per `session_id` (anti-cramming). Refuted and superseded memories stay out of default recall.

### Agent skill

Read `SKILL.md` for when to call each tool, how to verify claims, and how to run cross-domain synthesis.

## How to Develop

Runtime: Node.js 20+ and npm. See `ENV.MD`.

```bash
npm install
npm run typecheck
npm test
npm run eval
npm run build
```

Tests use Vitest and real SQLite files. Suite 10 starts the real stdio and HTTP MCP servers. `npm run eval` runs the 12-domain real-corpus benchmark (Recall@5, MRR, cross-domain precision, leakage, and 1,000-row latency). `npm run bench:external` is an opt-in runner for SCAR, SciFact (including nDCG@10), LongMemEval-S, and LoCoMo pure retrieval (`--dataset locomo`); see `tests/external-benchmarks/README.md`.

## Release Version

Current version: **1.0.0**

- **1.0.0** — PocketBrain v1: SQLite/Turso schema, three MCP tools, dual stdio/HTTP transport, live strength ranking, anti-cramming, verification, preference evolution, and cross-domain synthesis.
