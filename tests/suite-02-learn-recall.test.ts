import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 2 — Learning new concepts & visit_count recall", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("stores distinct concepts across domains and recalls each one", async () => {
    fixture = await createBrainFixture();
    const concepts = [
      {
        title: "Spaced repetition",
        content: "Spaced repetition strengthens memory by reviewing at expanding intervals.",
        domain: "learning",
        query: "spaced repetition",
      },
      {
        title: "Database indexing",
        content: "A B-tree index speeds lookup by keeping keys ordered on disk.",
        domain: "databases",
        query: "database indexing",
      },
      {
        title: "Compound interest",
        content: "Compound interest grows principal by reinvesting earned interest.",
        domain: "finance",
        query: "compound interest",
      },
      {
        title: "Zero-trust networking",
        content: "Zero-trust networking authenticates every request and never trusts the LAN.",
        domain: "security",
        query: "zero-trust networking",
      },
    ];

    const ids: Record<string, string> = {};
    for (const concept of concepts) {
      ids[concept.title] = await saveMemory(fixture.brain, {
        title: concept.title,
        content: concept.content,
        kind: "concept",
        domain: concept.domain,
      });
    }

    for (const concept of concepts) {
      const recalled = await fixture.brain.recall({
        query: concept.query,
        session_id: `learn-${concept.domain}`,
      });
      const hit = recalled.memories.find((memory) => memory.id === ids[concept.title]);
      expect(hit, `expected to remember ${concept.title}`).toBeDefined();
      expect(hit?.domain).toBe(concept.domain);
      expect(hit?.visit_count).toBe(1);
      expect(hit?.last_visited_at).toBeTruthy();
    }
  });

  it("increments visit_count across sessions and updates last_visited_at", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Working memory",
      content: "Working memory holds a few items while a person thinks.",
      kind: "concept",
      domain: "cognition",
    });

    const first = await fixture.brain.recall({
      query: "working memory",
      session_id: "session-a",
    });
    const firstHit = first.memories.find((memory) => memory.id === id);
    expect(firstHit?.visit_count).toBe(1);
    const firstVisitedAt = firstHit?.last_visited_at;
    expect(firstVisitedAt).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await fixture.brain.recall({
      query: "working memory",
      session_id: "session-b",
    });
    const secondHit = second.memories.find((memory) => memory.id === id);
    expect(secondHit?.visit_count).toBe(2);
    expect(secondHit?.last_visited_at).toBeTruthy();
    expect(secondHit?.last_visited_at).not.toBe(firstVisitedAt);
  });

  it("respects top_k=10 when more than 10 memories match", async () => {
    fixture = await createBrainFixture();
    for (let index = 0; index < 12; index += 1) {
      await saveMemory(fixture.brain, {
        title: `Catalog concept ${index}`,
        content: `Shared catalog token describes catalog concept number ${index}.`,
        kind: "concept",
        domain: "catalog",
      });
    }

    // Raise visit_count above the cold-start band so top_k is the limiter.
    await fixture.brain.recall({ query: "catalog token", session_id: "warm-1" });
    await fixture.brain.recall({ query: "catalog token", session_id: "warm-2" });

    const recalled = await fixture.brain.recall({
      query: "catalog token",
      session_id: "topk-session",
    });
    expect(recalled.top_k).toBe(10);
    expect(recalled.memories).toHaveLength(10);
  });
});
