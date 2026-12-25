import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, webCitation, type BrainFixture } from "./helpers.js";

describe("Suite 18 — Digest, link, and apply receipts", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("returns a digest receipt with id, title, and content", async () => {
    fixture = await createBrainFixture();
    const saved = await fixture.brain.save({
      title: "Digest receipt memory",
      content: "digest receipt original content",
      kind: "concept",
    });
    const digested = await fixture.brain.digest({
      session_id: "digest-receipt",
      memory_id: saved.memory.id,
      summary: "digest receipt takeaway",
      citations: [webCitation("digest-receipt")],
      confidence: "verified",
    });
    expect(digested.receipt).toHaveLength(1);
    expect(digested.receipt[0]).toMatchObject({
      id: saved.memory.id,
      title: "Digest receipt memory",
      content: "digest receipt original content",
      summary: "digest receipt takeaway",
      confidence: "verified",
      authoritative_citation_count: 1,
    });
  });

  it("keeps synthesized link ideas as candidate and unverified", async () => {
    fixture = await createBrainFixture();
    const parentId = await saveMemory(fixture.brain, {
      title: "Link parent",
      content: "link parent content",
      kind: "concept",
    });
    const linked = await fixture.brain.link({
      memory_id: parentId,
      synthesize: {
        title: "Candidate hypothesis",
        content: "candidate hypothesis content",
        parent_ids: [parentId],
      },
    });
    expect(linked.synthesized?.status).toBe("candidate");
    expect(linked.synthesized?.confidence).toBe("unverified");
    expect(linked.receipt.memories.some((memory) => memory.id === parentId)).toBe(true);
    expect(
      linked.receipt.memories.some((memory) => memory.id === linked.synthesized?.id),
    ).toBe(true);
    expect(linked.receipt.memories.every((memory) => memory.content.length > 0)).toBe(true);
    expect(linked.receipt.edges.length).toBeGreaterThan(0);
    expect(linked.receipt.edges[0]).toMatchObject({
      source_id: parentId,
      target_id: linked.synthesized?.id,
    });
  });

  it("warns when apply uses an unverified or uncited memory", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Apply warning memory",
      content: "apply warning content",
      kind: "concept",
    });
    const applied = await fixture.brain.apply({
      session_id: "apply-warn",
      memory_id: id,
      problem: "use the uncited concept",
    });
    expect(applied.memories[0]?.applied_count).toBe(1);
    expect(applied.memories[0]?.content).toBe("apply warning content");
    expect(applied.warnings.length).toBeGreaterThan(0);
    expect(applied.warnings[0]).toContain(id);
  });

  it("does not warn when apply uses a verified cited memory", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Apply cited memory",
      content: "apply cited content",
      kind: "concept",
      confidence: "verified",
      citations: [webCitation("apply-cited")],
    });
    const applied = await fixture.brain.apply({
      session_id: "apply-cited",
      memory_id: id,
    });
    expect(applied.warnings).toEqual([]);
    expect(applied.memories[0]?.authoritative_citation_count).toBe(1);
  });
});
