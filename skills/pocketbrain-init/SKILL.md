---
name: pocketbrain-init
description: First-time PocketBrain setup or backend switch. Ask whether to use local SQLite or Turso, keep or customize pocketbrain.config.json defaults, configure the target AI assistant or coding agent, then smoke-test brain_save and brain_recall.
---

# PocketBrain init skill

Version: 1.0 (2026-12-25)

Run this skill when PocketBrain is being set up for the first time, or when the user wants to switch storage backends (local SQLite ↔ Turso). Do not invent a second memory store. After setup, use the `pocketbrain` skill for day-to-day save/recall/digest, and the `pocketbrain-config` skill to inspect or edit settings later.

Locked defaults (keep these unless the user explicitly customizes):

```json
{
  "database": { "url": "file:./pocketbrain.db" },
  "weights": { "w_apply": 4.0, "w_digest": 3.0, "w_visit": 1.0 },
  "recall": { "top_k": 10, "strength_boost": 0.25, "candidate_limit": 100 }
}
```

Never write a Turso auth token into `pocketbrain.config.json`. Never commit `.env`, `*.db`, `*.db-wal`, or `*.db-shm`.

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

**Default setup (recommended):** keep every value below unchanged.

| Key | Default | What it controls |
|-----|---------|------------------|
| `weights.w_apply` | `4.0` | How strongly applied (used-to-solve) memories rank |
| `weights.w_digest` | `3.0` | How strongly digested (processed) memories rank |
| `weights.w_visit` | `1.0` | How strongly visited (recalled) memories rank |
| `recall.top_k` | `10` | Default number of memories returned |
| `recall.strength_boost` | `0.25` | Mild live-strength tie-breaker on top of text relevance |
| `recall.candidate_limit` | `100` | Full-text search candidate cap before ranking |

**Custom setup:** if the user wants to change any key, collect only the keys they name. Validate each value before writing:

- `w_apply`, `w_digest`, `w_visit`: finite numbers
- `top_k`, `candidate_limit`: positive integers
- `strength_boost`: finite number `>= 0`

If the user wants the default setup, or skips this question, write the locked defaults. Do not invent other numbers.

## Step 3 — Configure storage safely

### Local SQLite

1. Set `database.url` in `pocketbrain.config.json` to `file:./pocketbrain.db`, or to the custom `file:` path the user chose.
2. Optionally set `POCKETBRAIN_DB_URL` in the agent's MCP config to the same `file:` URL.
3. Confirm `.gitignore` still ignores `*.db`, `*.db-wal`, `*.db-shm`, and `pocketbrain.db*`.
4. Leave `POCKETBRAIN_AUTH_TOKEN` unset.

### Turso

1. Create or select a **dedicated** Turso database for PocketBrain. Do not mix PocketBrain tables into an unrelated production or market-data database.
2. Set `POCKETBRAIN_DB_URL` to `libsql://<db>.turso.io`.
3. Set `POCKETBRAIN_AUTH_TOKEN` from the environment, the agent's secret vault, or a gitignored `.env` file.
4. You may set `database.url` in `pocketbrain.config.json` to the `libsql://` URL, but **never** put the auth token in that file.
5. Never commit `.env` or paste the token into chat logs, README snippets, or plugin manifests.

Write `weights` and `recall` from Step 2 into `pocketbrain.config.json` with clean JSON (2-space indent, trailing newline). Keep `database.url` consistent with the chosen backend.

## Step 4 — Configure the target agent(s)

Ask which agent(s) to configure: Cursor, Claude Code, Grok Bot / Grok Build, OpenCode, GitHub Copilot, Antigravity, and/or Databricks Genie Code. Ask whether they want local `stdio` or HTTP `/mcp`. Then apply the matching template.

From a git clone, build first:

```bash
npm install
npm run build
```

Prefer `node /absolute/path/to/pocketbrain/dist/cli.js` for `stdio` until the package is installed from npm. `npx -y pocketbrain-mcp` is equivalent once the package is available. HTTP mode: `npx pocketbrain-http` or `node dist/http.js`, endpoint `http://127.0.0.1:8787/mcp`.

When the backend is Turso, add `POCKETBRAIN_DB_URL` and `POCKETBRAIN_AUTH_TOKEN` to the agent's environment. When the backend is local SQLite and those variables are unset, PocketBrain uses `file:./pocketbrain.db`.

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

Turso `stdio`: set `POCKETBRAIN_DB_URL` to the `libsql://` URL and `POCKETBRAIN_AUTH_TOKEN` from the secret vault, not from committed JSON.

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

For Turso on any agent, replace the `file:` URL with `libsql://<db>.turso.io` and supply `POCKETBRAIN_AUTH_TOKEN` through the environment or secret vault.

## Step 5 — Smoke test and verify

1. Restart the agent or MCP server so it picks up the new config.
2. Call `brain_save` with a test scope such as `session:pocketbrain-init`:

```json
{
  "title": "PocketBrain init smoke test",
  "content": "pocketbrain-init-smoke-token confirms the backend can write.",
  "kind": "note",
  "scope": "session:pocketbrain-init"
}
```

3. Call `brain_recall`:

```json
{
  "query": "pocketbrain-init-smoke-token",
  "session_id": "pocketbrain-init-smoke",
  "scope": "session:pocketbrain-init"
}
```

4. Confirm the saved title comes back and the backend did not error.
5. If Turso was chosen, confirm the process used `libsql://` and that the token was read from the environment.
6. Tell the user the backend, config path, and agent configs that were written. Point them at `skills/pocketbrain/SKILL.md` for daily use and `skills/pocketbrain-config/SKILL.md` for later setting changes.

If the smoke test fails, check Node 20+, `npm run build`, the database URL, and (for Turso) that `POCKETBRAIN_AUTH_TOKEN` is set. Do not print the token.

## Change log

- 1.0 (2026-12-25): first-time setup and backend switch, including default-versus-custom `pocketbrain.config.json` choices.
