import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, webCitation, type BrainFixture } from "./helpers.js";

describe("Suite 16 — Authoritative citations", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("deduplicates the same URL across memories into one citations row", async () => {
    fixture = await createBrainFixture();
    const citation = webCitation("shared-source");
    const firstId = await saveMemory(fixture.brain, {
      title: "First citing memory",
      content: "cite-dedupe first memory",
      kind: "concept",
      citations: [citation],
    });
    const secondId = await saveMemory(fixture.brain, {
      title: "Second citing memory",
      content: "cite-dedupe second memory",
      kind: "concept",
      citations: [citation],
    });

    const citationRows = await fixture.brain.client.execute(
      "SELECT id FROM citations WHERE source_url = 'https://example.com/pocketbrain/shared-source'",
    );
    expect(citationRows.rows).toHaveLength(1);

    const joinRows = await fixture.brain.client.execute(
      "SELECT memory_id FROM memory_citations WHERE citation_id = ?",
      [String(citationRows.rows[0]?.id)],
    );
    expect(joinRows.rows).toHaveLength(2);
    expect(joinRows.rows.map((row) => String(row.memory_id)).sort()).toEqual(
      [firstId, secondId].sort(),
    );
  });

  it("counts memories per citation and citations per memory with SQL joins", async () => {
    fixture = await createBrainFixture();
    const shared = webCitation("join-count");
    const extra = webCitation("join-count-extra");
    const firstId = await saveMemory(fixture.brain, {
      title: "Join count one",
      content: "joincount memory one",
      kind: "concept",
      citations: [shared, extra],
    });
    await saveMemory(fixture.brain, {
      title: "Join count two",
      content: "joincount memory two",
      kind: "concept",
      citations: [shared],
    });

    const memoriesForCitation = await fixture.brain.client.execute(
      `SELECT COUNT(*) AS n
       FROM memory_citations mc
       JOIN citations c ON c.id = mc.citation_id
       WHERE c.source_url = ?`,
      [shared.source_url ?? ""],
    );
    expect(Number(memoriesForCitation.rows[0]?.n)).toBe(2);

    const citationsForMemory = await fixture.brain.client.execute(
      "SELECT COUNT(*) AS n FROM memory_citations WHERE memory_id = ?",
      [firstId],
    );
    expect(Number(citationsForMemory.rows[0]?.n)).toBe(2);
  });

  it("allows verified confidence when an https citation is attached", async () => {
    fixture = await createBrainFixture();
    const saved = await fixture.brain.save({
      title: "Verified web fact",
      content: "verified-https fact with a source",
      kind: "concept",
      confidence: "verified",
      citations: [webCitation("verified-https")],
    });
    expect(saved.memory.confidence).toBe("verified");
    expect(saved.citations).toHaveLength(1);
    expect(saved.citations[0]?.authoritative).toBe(true);
  });

  it("rejects verified confidence for conversation citations without a web URL", async () => {
    fixture = await createBrainFixture();
    await expect(
      fixture.brain.save({
        title: "Conversation claim",
        content: "someone said this in chat",
        kind: "note",
        confidence: "verified",
        citations: [{ source_type: "conversation", quote: "trust me" }],
      }),
    ).rejects.toThrow(/authoritative citation/);
  });

  it("rejects verified confidence for image_paste citations without a web URL", async () => {
    fixture = await createBrainFixture();
    await expect(
      fixture.brain.save({
        title: "Pasted screenshot claim",
        content: "image paste claim",
        kind: "note",
        confidence: "verified",
        citations: [{ source_type: "image_paste" }],
      }),
    ).rejects.toThrow(/authoritative citation/);
  });

  it("rejects verified confidence for user_stated citations without a web URL", async () => {
    fixture = await createBrainFixture();
    await expect(
      fixture.brain.save({
        title: "User stated claim",
        content: "user stated claim",
        kind: "note",
        confidence: "verified",
        citations: [{ source_type: "user_stated" }],
      }),
    ).rejects.toThrow(/authoritative citation/);
  });

  it("rejects digest verified updates when no authoritative citation is linked", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Uncited digest",
      content: "uncited digest memory",
      kind: "concept",
    });
    await expect(
      fixture.brain.digest({
        session_id: "digest-uncited",
        memory_id: id,
        confidence: "verified",
      }),
    ).rejects.toThrow(/authoritative citation/);
  });

  it("returns citations and authoritative_citation_count on recall", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Cited recall",
      content: "citedrecalltoken memory",
      kind: "concept",
      citations: [webCitation("cited-recall")],
    });
    const recalled = await fixture.brain.recall({
      query: "citedrecalltoken",
      session_id: "cited-recall",
    });
    const hit = recalled.memories.find((memory) => memory.id === id);
    expect(hit?.citations).toHaveLength(1);
    expect(hit?.authoritative_citation_count).toBe(1);
  });

  it("filters recall to verified memories when verified_only is true", async () => {
    fixture = await createBrainFixture();
    const verifiedId = await saveMemory(fixture.brain, {
      title: "Verified only hit",
      content: "verifiedonlytoken verified memory",
      kind: "concept",
      confidence: "verified",
      citations: [webCitation("verified-only")],
    });
    await saveMemory(fixture.brain, {
      title: "Unverified miss",
      content: "verifiedonlytoken unverified memory",
      kind: "concept",
    });
    const recalled = await fixture.brain.recall({
      query: "verifiedonlytoken",
      session_id: "verified-only",
      verified_only: true,
    });
    expect(recalled.memories.map((memory) => memory.id)).toEqual([verifiedId]);
  });
});
