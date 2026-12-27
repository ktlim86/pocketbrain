---
name: apply
description: Manually apply PocketBrain concepts to the user's current problem. Recall processed or linked memories, surface citations, warn if anything is unverified or uncited, solve the problem, and log the outcome with brain_apply. Use only when the user asks to apply PocketBrain knowledge.
---

# PocketBrain apply skill

Version: 1.1 (2026-12-27)

Use this skill only when the user asks to apply PocketBrain knowledge to a current problem. Do not run it on a schedule. Digest may be scheduled; Apply is manual.

## Steps

1. Restate the user's problem in one or two sentences.
2. Call `brain_recall` with a focused query, a stable `session_id`, and `cross_domain: true` when an analogy from another field may help.
3. Prefer processed memories (`summary` present, `digested_count` > 0) and linked concepts. Read every recalled memory's `citations[]` and `authoritative_citation_count`.
4. Surface the citations to the user. If any recalled concept is `unverified`, `refuted`, or has zero authoritative http(s) citations, warn clearly before using it as fact.
5. Apply the concepts to solve the problem. Keep hypotheses labeled as candidate ideas.
6. Call `brain_apply` with `session_id`, the memory ids that were used, optional `applied_to_id` and `problem`, and optional `synthesize` for a new idea. Synthesized ideas default to `status: "candidate"` and `confidence: "unverified"`. Optional `synthesize.tags` labels the new idea.
7. Show the user the affected memories (`id`, `title`, `content`, `confidence`, citations, `authoritative_citation_count`) and every `warnings` entry returned by `brain_apply`.

## Do not

- Do not mark a memory `verified` without an authoritative web-link citation.
- Do not treat conversation, image paste, or user-stated notes without an http(s) URL as authoritative.
- Do not forget memories from this skill. Forgetting uses `brain_forget` after the user chooses specific records or all records.

## Change log

- 1.1 (2026-12-27): document optional `synthesize.tags` on `brain_apply`.
- 1.0 (2026-12-25): first apply skill for manual problem-solving with citation warnings and `brain_apply`.
