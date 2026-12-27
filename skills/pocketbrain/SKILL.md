---
name: pocketbrain
description: Use PocketBrain as a practical second brain. Recall first, save raw captures with citations, digest the meat, link concepts, apply them to problems, and forget only after the user chooses specific records or all records. Use when answering preference-sensitive questions, continuing a project, making architecture or research decisions, or recording verified lessons.
---

# PocketBrain skill

Version: 1.3.0 (2026-12-27)

Use PocketBrain as the agent's durable second brain. Call the six Model Context Protocol (MCP) tools: `brain_save`, `brain_recall`, `brain_digest`, `brain_link`, `brain_apply`, and `brain_forget`. Do not invent a parallel memory store.

If PocketBrain is not configured yet, or if ranking and database settings need to change later, run the `config` skill or `pocketbrain install`. For a focused apply-to-this-problem flow, use the `apply` skill.

Keep `domain` as the single primary home discipline. Put extra labels in optional `tags: string[]`. Tags are normalized on write (trim, lowercase, whitespace to hyphens, drop empties, deduplicate) and limited by `save.max_tags` (default `5`).

## Five-verb model

| Verb | Tool | When |
|------|------|------|
| **Save** | `brain_save` | Manual, on user request. Raw capture plus optional citations. |
| **Digest** | `brain_digest` | Extract the meat from raw saves. Suitable for a scheduled cron job. |
| **Link** | `brain_link` | Manual, on user request. Connect concepts and propose candidate ideas for user review. |
| **Apply** | `brain_apply` | Manual, on user request. Use concepts on a problem and warn if unverified. |
| **Forget** | `brain_forget` | Manual, on user request. Soft archive or hard delete. Never automatic. |

**Save, Link, Apply, and Forget are manual on user request.** Digest is the only verb designed to also run as a scheduled cron job.

## Recall first

Before answering a preference-sensitive question, continuing a project, or making an architecture or research decision, call `brain_recall`.

1. Choose the narrowest honest `scope`: `user:<id>`, `project:<id>`, `agent:<id>`, or `session:<id>`. Use `global` only when the memory is truly shared.
2. Pass a stable `session_id` so visit counts follow the anti-cramming cap.
3. Filter with `kind`, `domain`, or `tags` when the question is scoped. `tags` uses AND matching: a memory must have every requested normalized tag.
4. Set `cross_domain: true` when an analogy from another field may help.
5. Set `include_history: true` only when the user asks what used to be true, including expired `valid_to` rows.
6. Set `include_refuted: true` only for audit.
7. Set `verified_only: true` when the user wants only verified memories.
8. Read `citations[]` and `authoritative_citation_count` on every recalled memory. Surface the sources. Warn when a concept is unverified or has zero authoritative citations.

Expired memories (`valid_to` in the past) stay hidden unless `include_history: true`. Cold-start memories and pinned rules stay visible. Refuted claims stay out of default recall.

## Save selectively

Save signal, not noise. Call `brain_save` for durable preferences, facts, architecture decisions, lessons, and reusable concepts. Attach `citations[]` whenever a source exists.

When the user shares a link, fetch/read the link first and extract detailed raw content into `content`: key facts, definitions, mechanisms, data, and takeaways. Put the link in `citations`. Never save just the user's short message or a bare URL without reading the link.

`brain_save` measures non-URL content length against `save.min_content_chars` (default `200`; `0` disables the guard). Bare `http(s)://` URLs do not count toward that length. If the save is blocked, or the link cannot be read, prompt the user for more description and explain that PocketBrain is more useful when storing richer raw content so `brain_digest` can work better. Pass `allow_short: true` only when the user explicitly asks to store a short note as-is.

Only citations with a valid `http://` or `https://` `source_url` are **authoritative**. `conversation`, `image_paste`, and `user_stated` sources without an http(s) URL are never authoritative.

Use honest `confidence`:

- `unverified` until checked
- `verified` only when at least one authoritative web-link citation is attached
- `refuted` if proven wrong

Never save secrets, passwords, API keys, Turso tokens, or raw noisy chat dumps.

When a preference or fact changes, save the new row with `supersedes_id` set to the old memory id. Optional `valid_to` is an ISO-8601 expiry.

## Digest the meat

Use `brain_digest` after raw material has been saved and you can write a takeaway. Digest does **not** create edges or apply memories.

- Write a processed `summary` or `takeaways`.
- Optionally update `content`.
- Attach additional `citations[]`. Existing citations stay linked.
- Optionally pass `tags` to replace the memory's tag set. Omit `tags` to leave existing tags unchanged.
- Set `confidence` to `verified` only when an authoritative citation is already linked or supplied in the same call.

After every Digest, display the full transparency receipt to the user: every processed memory's `id`, `title`, and `content`, plus `summary`, `confidence`, and `authoritative_citation_count`.

Digesting raises `digested_count` with the existing anti-cramming session cap.

## Link concepts

Use `brain_link` on user request to connect existing memories with `edges`. Optionally pass `synthesize` to propose a new idea.

Any AI-proposed synthesized idea defaults to `status: "candidate"` and `confidence: "unverified"` unless it is backed by authoritative web-link citations **and** `approved: true`. Hypotheses never pollute verified facts.

After every Link, display the full transparency receipt: every linked or created memory's `id`, `title`, and `content`, plus `status`/`confidence`, and every created edge (`id`, `source_id`, `target_id`, `relation`, `weight`, `note`).

## Apply to a problem

Use `brain_apply` on user request after recalling relevant processed or linked concepts. Pass `session_id`, the memory ids, optional `applied_to_id` and `problem`, and optional `synthesize` (defaults to candidate + unverified).

Applying raises `applied_count` with the anti-cramming session cap. Read the returned `warnings` and tell the user clearly when an applied memory is unverified or has zero authoritative citations. For a dedicated apply playbook, follow `skills/apply/SKILL.md`.

## Forget only after the user chooses

When the user asks to forget memories, the agent MUST present a multiple-choice question first so the user explicitly chooses:

1. **Forget specific records** — pick which memories to drop.
2. **Forget all records** — drop all memories, and confirm **soft archive** versus **permanent hard delete**.

Do not call `brain_forget` until the user answers.

- Specific records: pass `memory_id` or `memory_ids[]`.
- All records: pass `all: true` **and** `confirm_all: true`. Optionally pass `scope` to narrow the wipe. Never pass `all: true` without `confirm_all: true`.
- Default `hard: false` is a soft forget: `status = archived` and `valid_to = now`.
- `hard: true` permanently deletes the memory, its edges, its citation links, its tag links, and FTS rows.
- Pinned memories are protected unless `force: true`. For `all: true` without `force`, pinned rows are skipped and reported in `skipped_pinned`.

After `brain_forget` executes, always output the list of every dropped record: `id`, `title`, `content`, plus soft/hard `mode` and `reason`.

There is no automatic background pruning.

## Tool parameters

These are the actual MCP inputs from `src/mcp-server.ts`.

`brain_save`: `title`, `content`, `kind` required. Optional: `summary`, `domain`, `scope`, `status`, `confidence`, `pinned`, `supersedes_id`, `metadata_json`, `edges`, `citations`, `tags`, `valid_to`, `id`, `allow_short`.

`brain_recall`: `session_id` required. Optional: `query`, `scope`, `kind`, `domain`, `tags`, `top_k`, `include_history`, `include_refuted`, `verified_only`, `cross_domain`. When `tags` is set, keep memories that have every requested tag after normalization (AND).

`brain_digest`: `session_id` required. Optional: `memory_id`, `memory_ids`, `summary`, `takeaways`, `content`, `citations`, `tags`, `confidence`.

`brain_link`: Optional: `memory_id`, `memory_ids`, `edges`, `synthesize`.

`brain_apply`: `session_id` required. Optional: `memory_id`, `memory_ids`, `applied_to_id`, `problem`, `synthesize`.

`brain_forget`: Optional: `memory_id`, `memory_ids`, `all`, `confirm_all`, `scope`, `hard`, `reason`, `force`.

Allowed `kind` values: `concept`, `note`, `preference`, `task`, `idea`, `mechanism`, `rule`.

Allowed `confidence` values: `unverified`, `verified`, `refuted`.

Allowed citation `source_type` values: `web`, `paper`, `official_docs`, `repo_code`, `conversation`, `image_paste`, `user_stated`.

Allowed edge `relation` values: `relates_to`, `mechanism_bridge`, `analogous_to`, `inspires`, `supports`, `contradicts`, `supersedes`, `applied_to`.

## Verification

Treat new information as `unverified` until checked. Popularity (`visit_count`) is not truth. A refuted memory stays out of default recall even if it was visited many times. `verified` requires an authoritative http(s) citation.

## Change log

- 1.3.0 (2026-12-27): optional multi-tag save/digest/synthesize, AND tag recall, and `save.max_tags`.
- 1.2.0 (2026-12-26): require fetched raw content on save, block thin stubs by default, and document `allow_short`.
- 1.1.0 (2026-12-25): five-verb model, six MCP tools, authoritative citations, transparency receipts, and user-chosen forget (specific vs all).
- 1.1 (2026-12-25): rewrite as a practical agent playbook for recall-first, selective save, and digest/link workflows.
- 1.0 (2026-12-25): plugin copy of the core PocketBrain usage skill, with frontmatter for agent skill discovery.
