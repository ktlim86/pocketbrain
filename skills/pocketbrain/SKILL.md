---
name: pocketbrain
description: Use PocketBrain as a practical second brain. Recall first, save only durable signal, then digest and link memories. Use when answering preference-sensitive questions, continuing a project, making architecture or research decisions, or recording verified lessons.
---

# PocketBrain skill

Version: 1.1 (2026-12-25)

Use PocketBrain as the agent's durable second brain. Call the Model Context Protocol (MCP) tools `brain_recall`, `brain_save`, and `brain_digest`. Do not invent a parallel memory store.

If PocketBrain is not configured yet, or if ranking and database settings need to change later, run the `config` skill or `pocketbrain install`.

PocketBrain has no `tags` parameter. Put a short topic in `domain`, and put extra structured labels in `metadata_json` when needed.

## Recall first

Before answering a preference-sensitive question, continuing a project, or making an architecture or research decision, call `brain_recall`.

1. Choose the narrowest honest `scope`: `user:<id>`, `project:<id>`, `agent:<id>`, or `session:<id>`. Use `global` only when the memory is truly shared.
2. Pass a stable `session_id` so visit counts follow the anti-cramming cap.
3. Filter with `kind` or `domain` when the question is scoped.
4. Set `cross_domain: true` when an analogy from another field may help.
5. Set `include_history: true` only when the user asks what used to be true.
6. Set `include_refuted: true` only for audit.

Cold-start memories and pinned rules stay visible. Refuted claims stay out of default recall.

Example:

```json
{
  "query": "preferred TypeScript strictness and test runner",
  "session_id": "session-2026-12-25",
  "scope": "project:pocketbrain",
  "kind": "preference"
}
```

## Save selectively

Save signal, not noise. Call `brain_save` for:

- durable preferences (`kind: "preference"`)
- verified facts
- architecture or strategy decisions
- lessons learned
- reusable concepts and mechanisms

Use honest `confidence`:

- `unverified` until checked
- `verified` once confirmed
- `refuted` if proven wrong

Never save secrets, passwords, API keys, Turso tokens, or raw noisy chat dumps.

When a preference or fact changes, save the new row with `supersedes_id` set to the old memory id.

Example preference:

```json
{
  "title": "Prefer Vitest over Jest",
  "content": "This project runs unit tests with Vitest and real SQLite files.",
  "kind": "preference",
  "scope": "project:pocketbrain",
  "domain": "testing",
  "confidence": "verified",
  "metadata_json": "{\"labels\":[\"testing\",\"tooling\"]}"
}
```

Example decision:

```json
{
  "title": "Keep Turso tokens out of git",
  "content": "POCKETBRAIN_AUTH_TOKEN lives in the OS environment, agent vault, or ~/.pocketbrain/.env. It never goes in pocketbrain.config.json or MCP JSON.",
  "kind": "rule",
  "scope": "global",
  "domain": "security",
  "confidence": "verified",
  "pinned": true
}
```

## Digest and link across domains

Use `brain_digest` after raw material has been saved and you can write a takeaway, verify a claim, or connect concepts.

### `mode: "digest"`

- Write a processed `summary` or `takeaways`.
- Link related memories with `edges`.
- Set `confidence` to `verified` or `refuted`.
- To refute with evidence, add a `contradicts` edge from the verified memory to the false claim.

```json
{
  "mode": "digest",
  "session_id": "session-2026-12-25",
  "memory_id": "<id from brain_save>",
  "summary": "Vitest is the project test runner.",
  "confidence": "verified",
  "edges": [
    {
      "target_id": "<related memory id>",
      "relation": "supports"
    }
  ]
}
```

### `mode: "apply"`

- After using a concept to solve a problem, record the application.
- Pass `applied_to_id` to create an `applied_to` edge.
- To keep a fresh synthesis, pass `synthesize` with `parent_ids`. PocketBrain stores a `kind="idea"` / `status="candidate"` memory.

```json
{
  "mode": "apply",
  "session_id": "session-2026-12-25",
  "memory_id": "<mechanism id>",
  "applied_to_id": "<problem memory id>",
  "problem": "Need a cross-domain analogy for layered defenses",
  "synthesize": {
    "title": "Swiss cheese checks for agent guardrails",
    "content": "Stack independent review gates so one missed check does not ship a defect.",
    "parent_ids": ["<mechanism id>", "<problem memory id>"]
  }
}
```

Digesting raises `digested_count`. Applying raises `applied_count`. Those counters feed live strength, so useful memories compound.

## Cross-domain synthesis

1. Recall the problem with `cross_domain: true`.
2. Read the returned bridges: shared mechanisms, analogies, and inspiring concepts.
3. Apply the unrelated pattern with `brain_digest` `mode: "apply"`.
4. If the combination is new, synthesize a candidate idea and recall it to confirm lineage.

Useful bridges include Game Boy (calculator + handheld games), the 2007 iPhone (phone + multi-touch + mobile internet), and Azure policy-as-code applied to data-governance guardrails.

## Tool parameters

These are the actual MCP inputs from `src/mcp-server.ts`.

`brain_save`: `title`, `content`, `kind` required. Optional: `summary`, `domain`, `scope`, `status`, `confidence`, `pinned`, `supersedes_id`, `metadata_json`, `edges`, `id`.

`brain_recall`: `session_id` required. Optional: `query`, `scope`, `kind`, `domain`, `top_k`, `include_history`, `include_refuted`, `cross_domain`.

`brain_digest`: `mode` and `session_id` required. Optional: `memory_id`, `memory_ids`, `summary`, `takeaways`, `confidence`, `edges`, `applied_to_id`, `problem`, `synthesize`.

Allowed `kind` values: `concept`, `note`, `preference`, `task`, `idea`, `mechanism`, `rule`.

Allowed `confidence` values: `unverified`, `verified`, `refuted`.

Allowed edge `relation` values: `relates_to`, `mechanism_bridge`, `analogous_to`, `inspires`, `supports`, `contradicts`, `supersedes`, `applied_to`.

## Verification

Treat new information as `unverified` until checked. Popularity (`visit_count`) is not truth. A refuted memory stays out of default recall even if it was visited many times.

## Change log

- 1.1 (2026-12-25): rewrite as a practical agent playbook for recall-first, selective save, and digest/link workflows.
- 1.0 (2026-12-25): plugin copy of the core PocketBrain usage skill, with frontmatter for agent skill discovery.
