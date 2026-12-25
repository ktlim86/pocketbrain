import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 3 — Digesting new concepts & weight priority", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("digests raw concepts into takeaways that later recall can remember", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Photosynthesis",
      content: "Plants take sunlight water and carbon dioxide and make glucose.",
      kind: "concept",
      domain: "biology",
    });

    await fixture.brain.digest({
      mode: "digest",
      session_id: "digest-photo-1",
      memory_id: id,
      summary:
        "Takeaway: chloroplasts convert light energy into chemical energy stored as glucose.",
      confidence: "verified",
    });

    const recalled = await fixture.brain.recall({
      query: "chloroplasts glucose",
      session_id: "recall-photo-1",
    });
    const hit = recalled.memories.find((memory) => memory.id === id);
    expect(hit).toBeDefined();
    expect(hit?.summary).toContain("chloroplasts convert light energy");
    expect(hit?.digested_count).toBe(1);
    expect(hit?.confidence).toBe("verified");
  });

  it("ranks applied memories above digested memories above visited memories", async () => {
    fixture = await createBrainFixture();
    const visitedId = await saveMemory(fixture.brain, {
      title: "Ranking probe visited",
      content: "rankingprobe equally relevant concept used only for visits",
      kind: "concept",
      domain: "ranking",
    });
    const digestedId = await saveMemory(fixture.brain, {
      title: "Ranking probe digested",
      content: "rankingprobe equally relevant concept used only for digests",
      kind: "concept",
      domain: "ranking",
    });
    const appliedId = await saveMemory(fixture.brain, {
      title: "Ranking probe applied",
      content: "rankingprobe equally relevant concept used only for applies",
      kind: "concept",
      domain: "ranking",
    });

    for (let index = 0; index < 3; index += 1) {
      await fixture.brain.recall({
        query: "Ranking probe visited",
        session_id: `visit-rank-${index}`,
      });
      await fixture.brain.digest({
        mode: "digest",
        session_id: `digest-rank-${index}`,
        memory_id: digestedId,
        summary: "rankingprobe digested takeaway",
      });
      await fixture.brain.digest({
        mode: "apply",
        session_id: `apply-rank-${index}`,
        memory_id: appliedId,
      });
    }

    const visited = await fixture.brain.getMemory(visitedId);
    const digested = await fixture.brain.getMemory(digestedId);
    const applied = await fixture.brain.getMemory(appliedId);
    expect(visited?.visit_count).toBe(3);
    expect(digested?.digested_count).toBe(3);
    expect(applied?.applied_count).toBe(3);

    const recalled = await fixture.brain.recall({
      query: "rankingprobe",
      session_id: "rank-final",
    });
    const order = recalled.memories.map((memory) => memory.id);
    expect(order.indexOf(appliedId)).toBeLessThan(order.indexOf(digestedId));
    expect(order.indexOf(digestedId)).toBeLessThan(order.indexOf(visitedId));
  });

  it("updates live median strength as memories accumulate", async () => {
    fixture = await createBrainFixture();
    const emptyMedian = await fixture.brain.liveMedianStrength();
    expect(emptyMedian).toBe(0);

    const firstId = await saveMemory(fixture.brain, {
      title: "Median seed",
      content: "medianseed first memory",
      kind: "concept",
      domain: "stats",
    });
    const afterOne = await fixture.brain.liveMedianStrength();

    const secondId = await saveMemory(fixture.brain, {
      title: "Median second",
      content: "medianseed second memory",
      kind: "concept",
      domain: "stats",
    });
    await fixture.brain.digest({
      mode: "apply",
      session_id: "median-apply-1",
      memory_id: secondId,
    });
    await fixture.brain.digest({
      mode: "apply",
      session_id: "median-apply-2",
      memory_id: secondId,
    });
    const afterApply = await fixture.brain.liveMedianStrength();
    expect(afterApply).toBeGreaterThan(afterOne);

    const recalled = await fixture.brain.recall({
      query: "medianseed",
      session_id: "median-recall",
    });
    expect(recalled.median_strength).toBeGreaterThan(0);
    expect(recalled.memories.some((memory) => memory.id === firstId)).toBe(true);
  });
});
