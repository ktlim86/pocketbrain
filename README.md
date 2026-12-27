# PocketBrain

Your pocket-size second brain that you carry with you.

> **Prototype disclaimer:** PocketBrain is a prototype. Results generated are for testing purposes only. Full verification has not been completed yet.

## What is PocketBrain?

PocketBrain is a lightweight, SQLite-first and Turso-compatible Second Brain Model Context Protocol (MCP) server and agent plugin. It stores concepts, preferences, mechanisms, and ideas, then recalls them with live memory strength. It needs no external search server and no AI embedding model.

Agents talk to PocketBrain through six MCP tools: `brain_save`, `brain_recall`, `brain_digest`, `brain_link`, `brain_apply`, and `brain_forget`. The same codebase runs against a local SQLite file or a remote Turso database.

## How PocketBrain Works

Core learning loop:

`Save` (raw info + citations) → `Digest` (extract the meat) → `Link` (connect concepts + candidate ideas) → `Apply` (use on real problems)

- **Recall** pulls relevant memories and citations at any step.
- **Forget** is the manual cleanup step. Soft-archive or hard-delete outdated, wrong, or unneeded records, either as specific records or as a confirmed forget-all.

## Architecture

```
  AI assistant / coding agent
            |
            |  MCP tools: brain_save, brain_recall, brain_digest, brain_link, brain_apply, brain_forget
            v
   +------------------+     +------------------+
   | stdio transport  |     | HTTP POST /mcp   |
   | local agents     |     | remote / shared  |
   +------------------+     +------------------+
            \                     /
             \                   /
              v                 v
           PocketBrain MCP server
                      |
                      v
              @libsql/client
               /            \
              v              v
     file:./pocketbrain.db   libsql://<db>.turso.io
              \              /
               v            v
        memories | memories_fts | edges | citations | memory_citations | tags | memory_tags | schema_versions
```

```mermaid
flowchart TB
  Agent["AI assistant / coding agent"]
  Stdio["stdio transport"]
  Http["HTTP POST /mcp"]
  Server["PocketBrain MCP server"]
  Client["@libsql/client"]
  SQLite["Local SQLite file:./pocketbrain.db"]
  Turso["Turso libsql://..."]
  Tables["memories + memories_fts + edges + citations + memory_citations + tags + memory_tags + schema_versions"]

  Agent --> Stdio
  Agent --> Http
  Stdio --> Server
  Http --> Server
  Server --> Client
  Client --> SQLite
  Client --> Turso
  SQLite --> Tables
  Turso --> Tables
```

### Storage layer

PocketBrain keeps the core memory tables plus citation, tag, and version tables. Older databases stay compatible: existing rows are left intact, and new tables are created with `CREATE TABLE IF NOT EXISTS`.

| Table | Role |
|-------|------|
| `memories` | Concepts, notes, preferences, tasks, ideas, mechanisms, and rules, plus visit / digest / apply counters, `confidence`, and optional `valid_to` expiry. `domain` remains the single primary home discipline |
| `memories_fts` | SQLite Full-Text Search 5 (FTS5) index with Porter stemming (`porter unicode61`) |
| `edges` | Cross-domain concept links such as `mechanism_bridge`, `analogous_to`, and `inspires` |
| `citations` | Deduplicated sources. Authoritative web links are unique on `source_url` |
| `memory_citations` | Join table from memories to citations, unique on `(memory_id, citation_id)` |
| `tags` | Deduplicated normalized labels, unique on `name` |
| `memory_tags` | Join table from memories to tags, unique on `(memory_id, tag_id)` |
| `schema_versions` | In-database release history: `version`, `applied_at`, `summary`, and `changes` |

`@libsql/client` talks to both backends, so local SQLite (`file:./pocketbrain.db`) and remote Turso (`libsql://...`) share the exact same schema and TypeScript code.

### Memory and live strength

Strength is computed live from raw counters:

```
strength = w_apply * ln(1 + applied_count) + w_digest * ln(1 + digested_count) + w_visit * ln(1 + visit_count)
```

Locked defaults: `w_apply = 4.0`, `w_digest = 3.0`, `w_visit = 1.0`.

Anti-cramming: each counter increments by at most `+1` per `session_id`. Repeating the same recall in one session does not inflate strength.

`confidence` states:

- `unverified` — stored, not yet checked
- `verified` — checked and kept. Requires at least one authoritative citation with an `http://` or `https://` `source_url`
- `refuted` — hidden from default recall

`conversation`, `image_paste`, and `user_stated` sources without an http(s) URL are never authoritative.

### Retrieval ranking

1. FTS5 candidate retrieval, capped by `recall.candidate_limit = 100`.
2. Relevance-first ordering from BM25 (Best Matching 25) text scores.
3. Mild live-strength tie-breaker: `recall.strength_boost = 0.25`.
4. Optional 1–2 hop cross-domain edge traversal when `cross_domain: true`.

Default result count is `recall.top_k = 10`.

### Dual transport

- **stdio** — local coding and assistant agents spawn PocketBrain as a child process.
- **HTTP `/mcp`** — stateless Streamable HTTP for remote or shared agents. Default URL: `http://127.0.0.1:8787/mcp`. Health check: `GET /health`.

## What PocketBrain can do

### MCP tools

| Tool | Purpose |
|------|---------|
| `brain_save` | Store raw information, optional citations, optional `tags`, and optional `valid_to`. Fetch/read any shared link into `content` first. Thin saves are blocked unless `allow_short: true`. |
| `brain_recall` | Full-text recall with live strength ranking, citations, tags, expiry hiding, and optional `verified_only` / `tags` / cross-domain hops |
| `brain_digest` | Distill raw saves into takeaways and citations. Suitable for a scheduled cron job |
| `brain_link` | Connect existing memories and optionally propose a candidate idea |
| `brain_apply` | Apply concepts to a problem and warn when a memory is unverified or uncited |
| `brain_forget` | Manually soft-archive or hard-delete specific memories, or all memories after `confirm_all: true` |

`brain_save` example:

```json
{
  "title": "Prefer TypeScript strict mode",
  "content": "This project uses TypeScript strict mode and Node 20+. The raw note records the compiler rule, the Node runtime floor, and why later digest should keep those constraints when recalling project tooling decisions.",
  "kind": "preference",
  "scope": "project:pocketbrain",
  "domain": "tooling",
  "tags": ["typescript", "strict-mode"]
}
```

`brain_recall` example:

```json
{
  "query": "TypeScript strict mode",
  "session_id": "session-2026-12-25",
  "scope": "project:pocketbrain",
  "tags": ["typescript"]
}
```

`brain_digest` example:

```json
{
  "session_id": "session-2026-12-25",
  "memory_id": "<id from brain_save>",
  "summary": "Strict TypeScript is a project rule.",
  "citations": [
    {
      "source_type": "official_docs",
      "source_url": "https://www.typescriptlang.org/tsconfig/#strict",
      "source_title": "strict"
    }
  ],
  "confidence": "verified"
}
```

### Tags

`domain` stays a single primary home discipline so `cross_domain` traversal stays sharp. Extra labels go in optional `tags: string[]` on `brain_save`, `brain_digest`, and `synthesize` payloads for `brain_link` / `brain_apply`. Existing callers that omit `tags` stay compatible.

On write, tags are normalized: trim, lowercase, collapse whitespace to hyphens, drop empty strings, and deduplicate. If the unique normalized count exceeds `save.max_tags` (default `5`), the call fails with a validation error that states the limit and the received count.

`brain_recall` accepts optional `tags?: string[]`. Matching is **AND**: after the same normalization, a memory is kept only when it has **every** requested tag. `tags: ["sqlite"]` matches a memory tagged `sqlite` and `mcp`. `tags: ["sqlite", "mcp"]` does not match a memory tagged only `sqlite`. Recalled memories and receipts include `tags: string[]`.

Digest replaces a memory's tag set when `tags` is provided, and leaves existing tags unchanged when `tags` is omitted.

Digest, Link, and Forget return a transparency receipt with every affected memory's `id`, `title`, `content`, and `tags`.

When the user asks to forget memories, the agent must present a multiple-choice question first: forget specific records, or forget all records (and confirm soft archive versus permanent hard delete). `brain_forget({ all: true })` is rejected unless `confirm_all: true`. After forget runs, show every dropped record's `id`, `title`, `content`, `mode`, and `reason`.

### Scoped memory and preferences

Scopes keep memories from colliding across people and agents:

- `user:<id>` — a person's preferences
- `agent:<id>` — one agent's working notes
- `session:<id>` — one conversation
- `project:<id>` — one codebase or workspace
- `global` — shared default

Save a preference with `kind: "preference"`. When a preference changes, save the new row with `supersedes_id` pointing at the old memory. The old row becomes `superseded` and stays available with `include_history: true`.

### Cross-domain linking and synthesis

Save a shared mechanism, link domains with `brain_link` using `mechanism_bridge` or `analogous_to` edges, then recall with `cross_domain: true`. After applying a foreign pattern, `brain_apply` can synthesize a candidate idea from `parent_ids`. Synthesized ideas default to `status: "candidate"` and `confidence: "unverified"`.

### Verified benchmarks

Numbers below are the verified results on `main` after the ranking and external-benchmark work.

**Suite 11 — 95-memory, 12-domain corpus** (`npm run eval`):

| Metric | Value |
|--------|------:|
| Recall@5 | 1.000 |
| MRR (Mean Reciprocal Rank) | 1.000 |
| 1,000-row p50 recall latency | under 50 ms (suite 11 gate) |

**Full BEIR SciFact** (5,183 abstracts, 300 claims):

| Metric | Value |
|--------|------:|
| Recall@5 | 0.717 |
| Recall@10 | 0.780 |
| nDCG@10 (normalized Discounted Cumulative Gain at 10) | 0.627 |
| Median query latency | 75.91 ms |

**Full LoCoMo pure retrieval** (1,536 non-adversarial questions). These LoCoMo numbers measure retrieval only. They do **not** use a Large Language Model (LLM) judge and are not comparable to end-to-end QA scores.

| Metric | Value |
|--------|------:|
| Recall@10 | 0.589 |
| Any-Evidence Hit@10 | 0.658 |
| Hit@20 | 0.737 |
| Median query latency | 30.33 ms |

External datasets download on demand; see `tests/external-benchmarks/README.md`. `npm test` stays offline.

## Installation and setup

Runtime: Node.js 20+ and npm.

### Quick install

The installer writes Model Context Protocol (MCP) config and copies the `pocketbrain`, `apply`, and `config` skills. It merges only the `pocketbrain` server entry and leaves every other server untouched.

```bash
npx github:ktlim86/pocketbrain install
```

From a git clone:

```bash
git clone https://github.com/ktlim86/pocketbrain.git
cd pocketbrain
npm install
npm run setup
```

`npm run setup` builds the package, then runs `pocketbrain install`. Non-interactive example:

```bash
npx github:ktlim86/pocketbrain install --agent all --scope project --backend sqlite --yes
```

Useful flags: `--agent <cursor|claude|opencode|copilot|antigravity|all>`, `--scope <project|global>`, `--backend <sqlite|turso>`, `--db-url <url>`, `--dry-run`, `--uninstall`, `--yes` / `-y`, `--skip-smoke-test`.

Installer targets:

| Agent | Project MCP config | Global MCP config | Skills |
|-------|--------------------|-------------------|--------|
| Cursor | `.cursor/mcp.json` | `~/.cursor/mcp.json` | `.cursor/skills/` or `~/.cursor/skills/` |
| Claude Code | `.mcp.json` | `~/.claude.json` | `.claude/skills/` or `~/.claude/skills/` |
| OpenCode | `opencode.json` | `~/.config/opencode/opencode.json` | `.opencode/skills/` or `~/.config/opencode/skills/` |
| GitHub Copilot | `.vscode/mcp.json` | VS Code user `mcp.json` | `.github/skills/` (project) |
| Antigravity | `.agents/mcp_config.json` | `~/.gemini/antigravity/mcp_config.json` (also updates `~/.gemini/config/mcp_config.json` when that directory exists) | matching `skills/` folder |

Turso installs write the database URL and optional auth token only to `~/.pocketbrain/.env`. Project MCP JSON and `pocketbrain.config.json` stay secret-free.

### Guided setup with the `config` skill

The `config` skill lives at `skills/config/SKILL.md` (`name: config`). Use it for a walkthrough, later edits, or a reset:

1. Choose local SQLite (`file:./pocketbrain.db`) or Turso (`libsql://...`).
2. Keep the locked `pocketbrain.config.json` defaults, or customize weights / recall / save values.
3. Wire the target agent, then smoke-test `brain_save` + `brain_recall`.
4. Keep secrets out of `pocketbrain.config.json` and git.

Day-to-day tool use: `skills/pocketbrain/SKILL.md`. All packaged skills live under `skills/`.

### Build from a git clone

```bash
git clone https://github.com/ktlim86/pocketbrain.git
cd pocketbrain
npm install
npm run build
```

stdio server:

```bash
node dist/cli.js
# or, after the package is installed:
npx pocketbrain-mcp
npx pocketbrain
```

`pocketbrain install` is the installer. With no subcommand, `pocketbrain` and `pocketbrain-mcp` start the stdio MCP server.

HTTP server:

```bash
npx pocketbrain-http
# endpoint: http://127.0.0.1:8787/mcp
```

Override the port with `POCKETBRAIN_HTTP_PORT`.

### Configuration

`pocketbrain.config.json` ships with locked defaults:

```json
{
  "database": { "url": "file:./pocketbrain.db" },
  "weights": { "w_apply": 4.0, "w_digest": 3.0, "w_visit": 1.0 },
  "recall": { "top_k": 10, "strength_boost": 0.25, "candidate_limit": 100 },
  "save": { "min_content_chars": 200, "max_tags": 5 }
}
```

`save.min_content_chars` is the minimum non-URL `content` length for `brain_save` (default `200`). Bare `http(s)://` URLs are stripped before measuring, so a long link plus a tiny stub cannot bypass the guard. Omit the key to keep `200`. Set `0` to disable the guard. `brain_save` accepts `allow_short: true` only when the user explicitly confirms they want to store a short note as-is. If a save is blocked, fetch/read any shared link into `content`, or prompt the user for more description so `brain_digest` can work better.

`save.max_tags` is the maximum number of unique normalized tags on one memory (default `5`). Omit the key to keep `5`.

Query `schema_versions` in SQLite or Turso to see which PocketBrain release the database is on and what each release changed, without relying on GitHub:

```sql
SELECT version, applied_at, summary, changes FROM schema_versions ORDER BY version;
```

### Keeping Turso URL and API key safe

PocketBrain looks up Turso credentials in two tiers:

1. **Tier 1 (recommended):** `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` from the process or operating-system environment, including a shell profile, 1Password, keychain, or Grok Bot Vault.
2. **Tier 2:** if either value is unset, PocketBrain loads `~/.pocketbrain/.env`, or `$POCKETBRAIN_ENV_FILE` when set. That file lives in the user home directory, outside every git repo. On POSIX systems, keep mode `0600`.

Never store `POCKETBRAIN_AUTH_TOKEN` or a Turso URL in `pocketbrain.config.json`, `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, or `opencode.json`. Never commit `.env` or `~/.pocketbrain/.env`.

Other overrides:

- `POCKETBRAIN_CONFIG_PATH` — alternate config file
- `POCKETBRAIN_HTTP_PORT` — HTTP listen port

When both Turso variables are unset in Tier 1 and Tier 2, PocketBrain uses local SQLite from `pocketbrain.config.json`.

Turso example:

```bash
export POCKETBRAIN_DB_URL="libsql://your-db.turso.io"
export POCKETBRAIN_AUTH_TOKEN="..."   # OS env, agent vault, or ~/.pocketbrain/.env
```

Use a dedicated Turso database. Do not mix PocketBrain tables into an unrelated production or market-data database.

### Plugin packaging

This repository is an installable plugin for multiple agents:

| File | Purpose |
|------|---------|
| `plugin.json` | Agent Plugins open-standard manifest |
| `.cursor-plugin/plugin.json` | Cursor / Grok Bot plugin manifest |
| `.cursor-plugin/marketplace.json` | Cursor / Grok Bot marketplace entry |
| `.claude-plugin/plugin.json` | Claude Code plugin manifest |
| `.claude-plugin/marketplace.json` | Claude Code marketplace entry |
| `.mcp.json` and `mcp.json` | stdio MCP server config |
| `skills/pocketbrain/` | Core usage skill for Save, Digest, Link, Apply, and Forget |
| `skills/apply/` | Manual apply-to-this-problem skill |
| `skills/config/` | First-time setup and later config edits |

### Manual agent snippets

Use these only when you cannot run the installer. Replace `/absolute/path/to/pocketbrain` with your clone path. For Turso, keep `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` in the OS environment, agent vault, or `~/.pocketbrain/.env`. Do not put them in project MCP JSON. Start HTTP first when using `/mcp`: `npx pocketbrain-http`.

#### Cursor

stdio, local SQLite — `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "command": "node",
      "args": ["/absolute/path/to/pocketbrain/dist/cli.js"],
      "env": {
        "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
      }
    }
  }
}
```

stdio, Turso: use the same secret-free stdio snippet. PocketBrain reads the Turso URL and token from Tier 1 or `~/.pocketbrain/.env`.

HTTP `/mcp`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "url": "http://127.0.0.1:8787/mcp"
    }
  }
}
```

Plugin: install from this repository using `.cursor-plugin/marketplace.json`.

#### Claude Code

stdio — project `.mcp.json`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "command": "node",
      "args": ["/absolute/path/to/pocketbrain/dist/cli.js"],
      "env": {
        "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
      }
    }
  }
}
```

HTTP:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "type": "http",
      "url": "http://127.0.0.1:8787/mcp"
    }
  }
}
```

CLI: `claude mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js`

Plugin: `.claude-plugin/plugin.json` loads `.mcp.json` and `skills/`.

Turso: keep the URL and token out of `.mcp.json`. Use Tier 1 or `~/.pocketbrain/.env`.

#### Grok Bot / Grok Build

stdio — Agents Window / editor `mcp.json`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "command": "node",
      "args": ["/absolute/path/to/pocketbrain/dist/cli.js"],
      "env": {
        "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
      }
    }
  }
}
```

HTTP: `"url": "http://127.0.0.1:8787/mcp"`.

Terminal UI — `~/.grok/config.toml`:

```toml
[mcp_servers.pocketbrain]
command = "node"
args = ["/absolute/path/to/pocketbrain/dist/cli.js"]
enabled = true

[mcp_servers.pocketbrain.env]
POCKETBRAIN_DB_URL = "file:./pocketbrain.db"
```

HTTP TUI:

```toml
[mcp_servers.pocketbrain]
url = "http://127.0.0.1:8787/mcp"
enabled = true
```

Plugin: root `plugin.json` or `.cursor-plugin/plugin.json`. Turso credentials stay in Tier 1 or `~/.pocketbrain/.env`, same as Cursor.

#### OpenCode

stdio, local SQLite — `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "pocketbrain": {
        "type": "local",
        "command": ["node", "/absolute/path/to/pocketbrain/dist/cli.js"],
        "environment": {
          "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
        }
      }
    }
  }
}
```

stdio, Turso: keep the URL and token out of `opencode.json`. Use Tier 1 or `~/.pocketbrain/.env`.

HTTP:

```json
{
  "mcp": {
    "servers": {
      "pocketbrain": {
        "type": "remote",
        "url": "http://127.0.0.1:8787/mcp",
        "oauth": false
      }
    }
  }
}
```

CLI: `opencode mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js`

#### GitHub Copilot

stdio — installer writes `.vscode/mcp.json` (project) or the VS Code user `mcp.json` (global). Portable Copilot files also accept workspace-root `.mcp.json` or `~/.copilot/mcp-config.json`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/pocketbrain/dist/cli.js"],
      "env": {
        "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
      }
    }
  }
}
```

HTTP:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "type": "http",
      "url": "http://127.0.0.1:8787/mcp"
    }
  }
}
```

VS Code MCP config uses `.vscode/mcp.json` with a top-level `servers` object. Turso: keep the URL and token out of that file. Use Tier 1 or `~/.pocketbrain/.env`.

#### Antigravity

stdio — installer writes `.agents/mcp_config.json` (project) or `~/.gemini/antigravity/mcp_config.json` (global). Current Antigravity builds also read `~/.gemini/config/mcp_config.json`:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "command": "node",
      "args": ["/absolute/path/to/pocketbrain/dist/cli.js"],
      "env": {
        "POCKETBRAIN_DB_URL": "file:./pocketbrain.db"
      }
    }
  }
}
```

HTTP:

```json
{
  "mcpServers": {
    "pocketbrain": {
      "serverUrl": "http://127.0.0.1:8787/mcp"
    }
  }
}
```

Turso: keep the URL and token out of Antigravity MCP JSON. Use Tier 1 or `~/.pocketbrain/.env`.

#### Databricks Genie Code

CLI stdio, local SQLite or Turso (export Turso variables in the same shell first):

```bash
genie mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js
```

CLI HTTP:

```bash
npx pocketbrain-http
genie mcp add pocketbrain --url http://127.0.0.1:8787/mcp
```

Workspace UI accepts Streamable HTTP only. The MCP server must be reachable from the workspace, typically as a Databricks App at `https://<server-url>/mcp`. Local stdio is for Genie Code CLI.

## How to Develop

See `ENV.MD`.

```bash
npm install
npm run typecheck
npm test
npm run eval
npm run build
```

Tests use Vitest and real SQLite files. Suite 9 checks config loading, including `~/.pocketbrain/.env` fallback and `process.env` precedence. Suite 10 starts the real stdio and HTTP MCP servers. Suite 14 checks plugin manifests and the `pocketbrain` / `apply` / `config` skills. Suite 15 checks the CLI installer in isolated temp directories, including secret-free Turso installs. Suites 16–19 cover citations, expiry, forget receipts, and v1 database migration. `npm run eval` runs the 12-domain real-corpus benchmark. `npm run bench:external` is the opt-in SCAR / SciFact / LongMemEval-S / LoCoMo runner. `npm run setup` builds and starts the installer.

## Release Version

Current version: **1.2.0**

| Version | Summary |
|---------|---------|
| **1.2.0** | Multi-tag support via `tags` and `memory_tags`, `save.max_tags` default `5`, and an in-database `schema_versions` history table |
| **1.1.0** | Authoritative citations, six 1-to-1 MCP tools, transparency receipts, `valid_to` expiry, and manual `brain_forget` (specific records or confirmed forget-all). Ranking stays BM25 plus the existing `strength_boost` |
| **1.0.0** | PocketBrain v1: SQLite/Turso schema, three MCP tools, dual stdio/HTTP transport, live strength ranking, anti-cramming, verification, preference evolution, cross-domain synthesis, multi-agent plugin packaging, the `config` skill for setup and later edits, and the `pocketbrain install` one-command installer |
