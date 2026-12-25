# PocketBrain skill

Use PocketBrain as the agent's durable second brain. Call the MCP tools; do not invent a parallel memory store.

The packaged skills live in `skills/pocketbrain/SKILL.md` (daily tool use) and `skills/config/SKILL.md` (first-time setup, later edits, and reset). If PocketBrain is not configured yet, run the `config` skill or `pocketbrain install`.

## When to call `brain_save`

- A new concept, mechanism, rule, task, note, or idea should survive the current session.
- The user states a preference (`kind="preference"`) with the correct `scope` (`user:<id>`, `agent:<id>`, `session:<id>`, `project:<id>`, or `global`).
- A preference or fact changes: save the new row with `supersedes_id` set to the old memory.
- You discovered a shared mechanism that can bridge two domains: save it as `kind="mechanism"` and link it with `mechanism_bridge` edges.

Always pass a stable `session_id` on later recall/digest calls.

## When to call `brain_recall`

- Before answering from memory, recall first.
- Pass `session_id` so visit counts follow the anti-cramming cap.
- Filter by `scope`, `kind`, or `domain` when the question is scoped.
- Set `cross_domain: true` when the problem may be solved by an analogy from another field.
- Set `include_history: true` only when the user asks what used to be true.
- Set `include_refuted: true` only for audit.

Cold-start memories and pinned rules stay visible. Refuted claims do not.

## When to call `brain_digest`

### `mode: "digest"`

- After learning raw material, write a processed `summary` / takeaway.
- Link related memories with edges.
- Verify claims: set `confidence` to `verified` or `refuted`.
- To refute with evidence, add a `contradicts` edge from the verified memory to the false claim.

### `mode: "apply"`

- After using a concept or mechanism to solve a problem, record the application.
- Pass `applied_to_id` to create an `applied_to` edge.
- To keep a fresh synthesis, pass `synthesize` with `parent_ids`. PocketBrain stores a `kind="idea"` / `status="candidate"` memory linked by `inspires` or `mechanism_bridge`.

## Cross-domain synthesis

1. Recall the problem with `cross_domain: true`.
2. Read the returned bridges: shared mechanisms, analogies, and inspiring concepts.
3. Apply the unrelated pattern (`brain_digest` `mode="apply"`).
4. If the combination is new, synthesize a candidate idea and recall it to confirm lineage.

Examples of useful bridges: Game Boy (calculator + handheld games), the 2007 iPhone (phone + multi-touch + mobile internet), smart glasses (eyewear + HUD + voice AI), Azure policy-as-code applied to data-governance guardrails.

## Verification

Treat new information as `unverified` until checked. Popularity (`visit_count`) is not truth. A refuted memory stays out of default recall even if it was visited many times.
