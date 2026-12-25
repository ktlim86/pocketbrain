import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 4 — Anti-cramming cap", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("caps visit, digest, and apply counters at +1 per session_id", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Anti cram concept",
      content: "anticramtoken should not inflate from repeated same-session calls",
      kind: "concept",
      domain: "learning",
    });

    for (let index = 0; index < 5; index += 1) {
      await fixture.brain.recall({
        query: "anticramtoken",
        session_id: "same-session",
      });
      await fixture.brain.digest({
        mode: "digest",
        session_id: "same-session",
        memory_id: id,
        summary: "anticramtoken processed",
      });
      await fixture.brain.digest({
        mode: "apply",
        session_id: "same-session",
        memory_id: id,
      });
    }

    const afterSame = await fixture.brain.getMemory(id);
    expect(afterSame?.visit_count).toBe(1);
    expect(afterSame?.digested_count).toBe(1);
    expect(afterSame?.applied_count).toBe(1);

    await fixture.brain.recall({
      query: "anticramtoken",
      session_id: "new-session",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "new-session",
      memory_id: id,
    });
    await fixture.brain.digest({
      mode: "apply",
      session_id: "new-session",
      memory_id: id,
    });

    const afterNew = await fixture.brain.getMemory(id);
    expect(afterNew?.visit_count).toBe(2);
    expect(afterNew?.digested_count).toBe(2);
    expect(afterNew?.applied_count).toBe(2);
  });
});
