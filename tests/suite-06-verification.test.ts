import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, webCitation, type BrainFixture } from "./helpers.js";

describe("Suite 6 — Checking & verifying new information", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("verifies a true unverified claim and still recalls it", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Water boiling point",
      content: "trueclaim water boils at 100C at standard pressure",
      kind: "concept",
      domain: "physics",
      confidence: "unverified",
    });

    const before = await fixture.brain.getMemory(id);
    expect(before?.confidence).toBe("unverified");

    await fixture.brain.digest({
      session_id: "verify-true",
      memory_id: id,
      summary: "Verified: water boils at 100C at 1 atm.",
      citations: [webCitation("boiling-point")],
      confidence: "verified",
    });

    const recalled = await fixture.brain.recall({
      query: "trueclaim",
      session_id: "recall-true",
    });
    const hit = recalled.memories.find((memory) => memory.id === id);
    expect(hit?.confidence).toBe("verified");
    expect(hit?.summary).toContain("Verified");
  });

  it("excludes a high-visit refuted claim from default recall", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "False popularity claim",
      content: "falseclaim the earth is flat and widely repeated",
      kind: "concept",
      domain: "myths",
    });

    for (let index = 0; index < 20; index += 1) {
      await fixture.brain.recall({
        query: "falseclaim",
        session_id: `false-visit-${index}`,
      });
    }
    const popular = await fixture.brain.getMemory(id);
    expect(popular?.visit_count).toBe(20);

    await fixture.brain.digest({
      session_id: "refute-direct",
      memory_id: id,
      summary: "Refuted by measurement.",
      confidence: "refuted",
    });

    const hidden = await fixture.brain.recall({
      query: "falseclaim",
      session_id: "recall-hidden",
    });
    expect(hidden.memories.find((memory) => memory.id === id)).toBeUndefined();

    const audit = await fixture.brain.recall({
      query: "falseclaim",
      session_id: "recall-audit",
      include_refuted: true,
    });
    expect(audit.memories.find((memory) => memory.id === id)?.confidence).toBe("refuted");
  });

  it("refutes a claim through a contradicts edge and hides it by default", async () => {
    fixture = await createBrainFixture();
    const falseId = await saveMemory(fixture.brain, {
      title: "Popular false claim",
      content: "contradictclaim vaccines contain tracking chips",
      kind: "concept",
      domain: "myths",
    });
    const evidenceId = await saveMemory(fixture.brain, {
      title: "Clinical evidence",
      content: "contradictclaim peer reviewed trials found no tracking chips",
      kind: "concept",
      domain: "medicine",
      confidence: "verified",
      citations: [webCitation("clinical-evidence")],
    });

    for (let index = 0; index < 20; index += 1) {
      await fixture.brain.recall({
        query: "contradictclaim vaccines",
        session_id: `chip-visit-${index}`,
      });
    }

    await fixture.brain.link({
      memory_id: evidenceId,
      edges: [
        {
          target_id: falseId,
          relation: "contradicts",
          note: "Evidence refutes the chip claim",
        },
      ],
    });

    const hidden = await fixture.brain.recall({
      query: "contradictclaim",
      session_id: "contradict-hidden",
    });
    expect(hidden.memories.find((memory) => memory.id === falseId)).toBeUndefined();
    expect(hidden.memories.find((memory) => memory.id === evidenceId)).toBeDefined();

    const audit = await fixture.brain.recall({
      query: "contradictclaim",
      session_id: "contradict-audit",
      include_refuted: true,
    });
    expect(audit.memories.find((memory) => memory.id === falseId)?.confidence).toBe(
      "refuted",
    );
  });
});
