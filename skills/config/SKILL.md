---
name: config
description: Set up or change PocketBrain configuration. Use for first-time install (choose local SQLite or Turso, keep or customize pocketbrain.config.json, wire the target AI assistant or coding agent, smoke-test) and for later edits (inspect current values versus defaults, switch backends, tune weights or recall, reset to defaults). Keep Turso tokens out of pocketbrain.config.json and git.
---

# PocketBrain config skill

Version: 1.6 (2026-12-27)

Use this skill for the full PocketBrain configuration lifecycle: first-time setup and later edits. Do not invent a second memory store. After configuration, use the `pocketbrain` skill for day-to-day `brain_save`, `brain_recall`, `brain_digest`, `brain_link`, `brain_apply`, and `brain_forget`. Use the `apply` skill when the user asks to apply recalled concepts to a current problem.

Prefer the one-command installer when the user wants Model Context Protocol (MCP) config and skills written automatically:

```bash
npx github:ktlim86/pocketbrain install
# or, from a git clone after npm install && npm run build:
npm run setup
# or:
pocketbrain install
```

The installer supports `--agent`, `--scope`, `--backend`, `--db-url`, `--dry-run`, `--uninstall`, `--yes`, and `--skip-smoke-test`. Use this skill when the user wants a guided walkthrough, a later edit, or a reset.

Locked defaults (keep these unless the user explicitly customizes):

```json
{
  "database": { "url": "file:./pocketbrain.db" },
  "weights": { "w_apply": 4.0, "w_digest": 3.0, "w_visit": 1.0 },
  "recall": { "top_k": 10, "strength_boost": 0.25, "candidate_limit": 100 },
  "save": { "min_content_chars": 200, "max_tags": 5 }
}
```

Secret lookup (process environment wins over the home env file):

1. **Tier 1 — OS environment or agent secret vault.** Read `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` from `process.env` first. Shell profiles, 1Password, keychain, and Grok Bot Vault work automatically.
2. **Tier 2 — private home env file.** If either value is unset, load `~/.pocketbrain/.env`, or `$POCKETBRAIN_ENV_FILE` when that variable is set. The file lives outside every git repo. On POSIX, keep mode `0600`.

Other overrides:

- `POCKETBRAIN_CONFIG_PATH` — alternate config file
- `POCKETBRAIN_HTTP_PORT` — HTTP listen port

Never write `POCKETBRAIN_AUTH_TOKEN` or a Turso URL into `pocketbrain.config.json`, `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, or `opencode.json`. Never commit `.env`, `~/.pocketbrain/.env`, `*.db`, `*.db-wal`, or `*.db-shm`.

## Keeping Turso URL and API key safe

PocketBrain never needs the Turso token in a project file.

- Prefer Tier 1: export `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` in the OS environment or store them in the agent secret vault.
- Otherwise use Tier 2: put both values in `~/.pocketbrain/.env` with `0600` permissions.
- `pocketbrain install --backend turso` writes those values only to that home env file.
- Project MCP JSON stays secret-free. The server inherits the environment and also reads `~/.pocketbrain/.env` at startup.
- Never paste the token into chat logs, README snippets, plugin manifests, or committed files.
- When inspecting config, report the token as `set` or `unset`. Never print the value.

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
| `save.min_content_chars` | `200` | Minimum non-URL `content` length for `brain_save`. Bare `http(s)://` URLs are stripped before measuring. `0` disables the guard. Callers may pass `allow_short: true` only after the user explicitly confirms a short note. |
| `save.max_tags` | `5` | Maximum unique normalized tags on one memory. Tags are trimmed, lowercased, whitespace-collapsed to hyphens, emptied values dropped, and deduplicated before the limit is checked. |

Live strength is computed at query time:

```
strength = w_apply * ln(1 + applied_count) + w_digest * ln(1 + digested_count) + w_visit * ln(1 + visit_count)
```

There is no static decay. Each counter still increments by at most `+1` per `session_id`.

## Validation rules

Validate every edited value before saving. If any value is invalid, explain the problem and do not write the file.

- `database.url` must be a non-empty string starting with `file:` or `libsql://`
- `weights.w_apply`, `weights.w_digest`, `weights.w_visit` must be finite numbers
- `recall.top_k` and `recall.candidate_limit` must be positive integers
- `recall.strength_boost` must be a finite number `>= 0`
- `save.min_content_chars` must be an integer `>= 0`. Omit the key to keep the default `200`. Set `0` to disable the thin-content guard.
- `save.max_tags` must be a positive integer. Omit the key to keep the default `5`.

Write clean JSON: 2-space indent, stable key order (`database`, `weights`, `recall`, `save`), trailing newline.

---

# Part 1 — First-time setup

Run this part when PocketBrain is being set up for the first time.

## Step 1 — Ask/confirm storage backend

Ask the user to pick one backend. Explain both choices in plain English and wait for an answer.

1. **Local SQLite** (`file:./pocketbrain.db` or a custom local path)
   - Zero accounts, works offline, starts instantly, lives in a single file.
   - Best for one machine and one developer.
2. **Turso** (`libsql://<db>.turso.io` plus `POCKETBRAIN_AUTH_TOKEN`)
   - Cloud-synced across machines and multiple agents.
   - Uses the exact same SQLite schema as local mode.

If the user does not choose, default to local SQLite.

## Step 2 — Ask/confirm ranking and recall settings

After the backend is chosen, ask whether to keep the locked defaults or customize any of them.

**Default setup (recommended):** keep every value in the defaults table unchanged.

**Custom setup:** if the user wants to change any key, collect only the keys they name and validate them with the rules above.

If the user wants the default setup, or skips this question, write the locked defaults. Do not invent other numbers.

## Step 3 — Configure storage safely

### Local SQLite

1. Set `database.url` in `pocketbrain.config.json` to `file:./pocketbrain.db`, or to the custom `file:` path the user chose.
2. Optionally set `POCKETBRAIN_DB_URL` in the agent's MCP config to the same `file:` URL.
3. Confirm `.gitignore` still ignores `*.db`, `*.db-wal`, `*.db-shm`, and `pocketbrain.db*`.
4. Leave `POCKETBRAIN_AUTH_TOKEN` unset.

### Turso

1. Create or select a **dedicated** Turso database for PocketBrain. Do not mix PocketBrain tables into an unrelated production or market-data database.
2. Put `POCKETBRAIN_DB_URL=libsql://<db>.turso.io` and `POCKETBRAIN_AUTH_TOKEN` in the OS environment, the agent secret vault, or `~/.pocketbrain/.env`.
3. Leave `pocketbrain.config.json` on the locked local default URL, or another non-secret `file:` path. Do not put the Turso URL or token in that file.
4. Leave project MCP JSON free of Turso credentials. PocketBrain loads Tier 1, then Tier 2, at process start.
5. Never commit `.env` or paste the token into chat logs, README snippets, or plugin manifests.

Write `weights` and `recall` from Step 2 into `pocketbrain.config.json`.

## Step 4 — Configure the target agent(s)

Ask which agent(s) to configure: Cursor, Claude Code, Grok Bot / Grok Build, OpenCode, GitHub Copilot, Antigravity, and/or Databricks Genie Code. Ask whether they want local `stdio` or HTTP `/mcp`. Then apply the matching template.

From a git clone, build first:

```bash
npm install
npm run build
```

Prefer `node /absolute/path/to/pocketbrain/dist/cli.js` for `stdio` until the package is installed from npm. `npx -y pocketbrain-mcp` is equivalent once the package is available. HTTP mode: `npx pocketbrain-http` or `node dist/http.js`, endpoint `http://127.0.0.1:8787/mcp`.

When the backend is Turso, keep credentials in Tier 1 or `~/.pocketbrain/.env`. Do not add `POCKETBRAIN_AUTH_TOKEN` to project MCP JSON. When the backend is local SQLite and those variables are unset, PocketBrain uses `file:./pocketbrain.db`.

### Cursor

`stdio` in `.cursor/mcp.json` (project) or `~/.cursor/mcp.json` (global):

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

Plugin install: this repo ships `.cursor-plugin/plugin.json` and `.cursor-plugin/marketplace.json`. Copy skills from `skills/` if the user wants them without the full plugin.

Turso `stdio`: keep the `libsql://` URL and token in the OS environment, agent vault, or `~/.pocketbrain/.env`. Do not put them in `.cursor/mcp.json`.

### Claude Code

Project `.mcp.json` or plugin `.mcp.json`:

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

Plugin install: `.claude-plugin/plugin.json` plus `skills/` and `.mcp.json`. CLI: `claude mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js`.

### Grok Bot / Grok Build

Agents Window / editor `mcp.json` (same shape as Cursor):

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

Grok Build Terminal UI (`~/.grok/config.toml`):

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

Plugin install: root `plugin.json` (Agent Plugins) or `.cursor-plugin/plugin.json`. Skills live in `skills/`.

### OpenCode

Project `opencode.json`:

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

CLI: `opencode mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js`.

### GitHub Copilot

Workspace-root `.mcp.json` or `~/.copilot/mcp-config.json`:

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

Older VS Code MCP files use `.vscode/mcp.json` with a top-level `servers` object instead of `mcpServers`.

### Antigravity

Workspace `.agents/mcp_config.json` or global `~/.gemini/config/mcp_config.json`:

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

HTTP uses `serverUrl` (or `url`):

```json
{
  "mcpServers": {
    "pocketbrain": {
      "serverUrl": "http://127.0.0.1:8787/mcp"
    }
  }
}
```

### Databricks Genie Code

CLI `stdio`:

```bash
genie mcp add pocketbrain -- node /absolute/path/to/pocketbrain/dist/cli.js
```

CLI HTTP (after `npx pocketbrain-http` is running):

```bash
genie mcp add pocketbrain --url http://127.0.0.1:8787/mcp
```

Workspace UI supports Streamable HTTP only, and the server must be reachable from the workspace (typically a Databricks App at `https://<server-url>/mcp`). Local `stdio` is CLI-only. Start HTTP with `npx pocketbrain-http` and confirm `GET /health`.

For Turso on any agent, keep `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` in Tier 1 or `~/.pocketbrain/.env`. Do not write them into project MCP JSON.

## Step 5 — Smoke test and verify

1. Restart the agent or MCP server so it picks up the new config.
2. Call `brain_save` with a test scope such as `session:pocketbrain-config`:

```json
{
  "title": "PocketBrain config smoke test",
  "content": "pocketbrain-config-smoke-token confirms the backend can write. This smoke test stores a longer raw note so the default save.min_content_chars guard accepts the capture. The note records that config loaded, the backend wrote the row, and recall can find the smoke token.",
  "kind": "note",
  "scope": "session:pocketbrain-config"
}
```

3. Call `brain_recall`:

```json
{
  "query": "pocketbrain-config-smoke-token",
  "session_id": "pocketbrain-config-smoke",
  "scope": "session:pocketbrain-config"
}
```

4. Confirm the saved title comes back and the backend did not error.
5. If Turso was chosen, confirm the process used `libsql://` and that the token was read from the environment.
6. Tell the user the backend, config path, and agent configs that were written. Point them at `skills/pocketbrain/SKILL.md` for daily use. Later setting changes stay in this `config` skill.

If the smoke test fails, check Node 20+, `npm run build`, the database URL, and (for Turso) that `POCKETBRAIN_AUTH_TOKEN` is set. Do not print the token.

---

# Part 2 — Later edits

Run this part anytime after setup to inspect, edit, validate, switch backends, or reset `pocketbrain.config.json`.

## Inspect current settings

1. Read `pocketbrain.config.json` from the working directory, or from `POCKETBRAIN_CONFIG_PATH` if that variable is set.
2. Show the current values **alongside** the defaults in a two-column comparison.
3. Also report whether `POCKETBRAIN_DB_URL` or `POCKETBRAIN_AUTH_TOKEN` is set. Say "set" or "unset". Never print the token value.
4. Explain any key that differs from the default, using the plain-English table above.

Example comparison:

```
database.url              current=file:./pocketbrain.db     default=file:./pocketbrain.db
weights.w_apply           current=4.0                       default=4.0
weights.w_digest          current=3.0                       default=3.0
weights.w_visit           current=1.0                       default=1.0
recall.top_k              current=10                        default=10
recall.strength_boost     current=0.25                      default=0.25
recall.candidate_limit    current=100                       default=100
save.min_content_chars    current=200                       default=200
save.max_tags             current=5                         default=5
POCKETBRAIN_DB_URL        unset
POCKETBRAIN_AUTH_TOKEN    unset
```

## Edit settings

1. Ask which keys to change. Leave unnamed keys untouched.
2. Validate before saving with the validation rules above.
3. Write clean JSON.
4. Never add `authToken` or `POCKETBRAIN_AUTH_TOKEN` to `pocketbrain.config.json`.

## Switch SQLite ↔ Turso

### To local SQLite

1. Set `database.url` to `file:./pocketbrain.db` or the user's custom `file:` path.
2. Unset or stop using `POCKETBRAIN_AUTH_TOKEN`.
3. If the agent's MCP config sets `POCKETBRAIN_DB_URL`, update it to the same `file:` URL or remove the override.
4. Confirm `*.db`, `*.db-wal`, and `*.db-shm` stay gitignored.

### To Turso

1. Use a **dedicated** Turso database. Do not mix PocketBrain tables into an unrelated production or market-data database.
2. Set `POCKETBRAIN_DB_URL` to `libsql://<db>.turso.io` in Tier 1 or `~/.pocketbrain/.env`. Leave `pocketbrain.config.json` on a non-secret `file:` URL.
3. Put `POCKETBRAIN_AUTH_TOKEN` only in the OS environment, the agent's secret vault, or `~/.pocketbrain/.env`.
4. Never write the token or Turso URL into `pocketbrain.config.json`, MCP JSON, plugin manifests, or committed files.

If the agent MCP snippets need updating, reuse the templates in Part 1, Step 4.

## Reset to defaults

When the user asks to reset:

1. Write the locked default JSON shown at the top of this skill.
2. Remind them to unset Turso overrides if they want a fully local default.
3. Do not delete the database file unless the user explicitly asks.

## Validate and apply

After any write:

1. Re-read the file and confirm it parses as JSON.
2. Re-check every value against the validation rules above.
3. Verify with a quick read: call `brain_recall` with a known query, or run the Part 1 smoke test in `session:pocketbrain-config`.
4. If the MCP server is already running, remind the user to restart it. Config is loaded at process start, so a running server keeps the old values until restart.

If verification fails, restore the previous file contents and report the error without exposing secrets.

## Change log

- 1.6 (2026-12-27): document `save.max_tags` and the default tag limit of 5.
- 1.5 (2026-12-26): document `save.min_content_chars` and the default thin-content guard.
- 1.4 (2026-12-25): point daily use at the six 1.1.0 MCP tools and the `apply` skill.
- 1.3 (2026-12-25): document two-tier Turso secret lookup and keep MCP JSON plus `pocketbrain.config.json` secret-free.
- 1.2 (2026-12-25): point first-time setup at the `pocketbrain install` one-command installer.
- 1.1 (2026-12-25): combined first-time setup and later config edits into this single `config` skill.
- 1.0 (2026-12-25): first-time setup, backend switch, inspect/edit/validate/reset of `pocketbrain.config.json`.
