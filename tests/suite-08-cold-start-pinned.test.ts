import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 8 — Cold-start & pinned rules", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("does not hide a brand-new memory or a pinned rule behind median strength", async () => {
    fixture = await createBrainFixture();

    for (let index = 0; index < 12; index += 1) {
      const id = await saveMemory(fixture.brain, {
        title: `Hot memory ${index}`,
        content: `protecttoken heavily used memory ${index}`,
        kind: "concept",
        domain: "hot",
      });
      for (let visit = 0; visit < 4; visit += 1) {
        await fixture.brain.recall({
          query: `Hot memory ${index}`,
          session_id: `hot-${index}-${visit}`,
        });
      }
      await fixture.brain.digest({
        mode: "apply",
        session_id: `hot-apply-${index}`,
        memory_id: id,
      });
    }

    const freshId = await saveMemory(fixture.brain, {
      title: "Brand new protecttoken",
      content: "protecttoken brand new cold start memory",
      kind: "concept",
      domain: "fresh",
    });
    await fixture.brain.recall({
      query: "Brand new protecttoken",
      session_id: "fresh-once",
    });
    const fresh = await fixture.brain.getMemory(freshId);
    expect(fresh?.visit_count).toBe(1);

    const pinnedId = await saveMemory(fixture.brain, {
      title: "Pinned durable rule",
      content: "protecttoken pinned durable user rule",
      kind: "rule",
      domain: "rules",
      pinned: true,
    });

    const recalled = await fixture.brain.recall({
      query: "protecttoken",
      session_id: "protect-recall",
    });
    const ids = recalled.memories.map((memory) => memory.id);
    expect(ids).toContain(freshId);
    expect(ids).toContain(pinnedId);
    expect(recalled.median_strength).toBeGreaterThan(0);
  });
});
