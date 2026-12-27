import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 17 — Expiry and manual forget", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("hides memories whose valid_to is in the past", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Expired memory",
      content: "expiredtoken should hide after valid_to",
      kind: "note",
      valid_to: "2020-01-01T00:00:00.000Z",
    });
    const hidden = await fixture.brain.recall({
      query: "expiredtoken",
      session_id: "expiry-hidden",
    });
    expect(hidden.memories.find((memory) => memory.id === id)).toBeUndefined();
  });

  it("shows expired memories when include_history is true", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Expired history memory",
      content: "expiredhistorytoken visible with history",
      kind: "note",
      valid_to: "2020-01-01T00:00:00.000Z",
    });
    const history = await fixture.brain.recall({
      query: "expiredhistorytoken",
      session_id: "expiry-history",
      include_history: true,
    });
    expect(history.memories.find((memory) => memory.id === id)).toBeDefined();
  });

  it("soft-forgets a memory by archiving it and returning a receipt", async () => {
    fixture = await createBrainFixture();
    const saved = await fixture.brain.save({
      title: "Soft forget target",
      content: "softforgettoken keep the text in the receipt",
      kind: "note",
      metadata_json: { keep: "yes" },
    });
    const result = await fixture.brain.forget({
      memory_id: saved.memory.id,
      reason: "no longer needed",
    });
    expect(result.receipt).toEqual([
      {
        id: saved.memory.id,
        title: "Soft forget target",
        content: "softforgettoken keep the text in the receipt",
        mode: "soft",
        reason: "no longer needed",
        tags: [],
      },
    ]);
    const archived = await fixture.brain.getMemory(saved.memory.id);
    expect(archived?.status).toBe("archived");
    expect(archived?.valid_to).toBeTruthy();
    expect(archived?.metadata_json).toContain("forget_reason");
    expect(archived?.metadata_json).toContain("keep");
  });

  it("hard-deletes a memory, its edges, citations, and FTS row", async () => {
    fixture = await createBrainFixture();
    const otherId = await saveMemory(fixture.brain, {
      title: "Hard forget neighbor",
      content: "hardforget neighbor stays",
      kind: "concept",
    });
    const saved = await fixture.brain.save({
      title: "Hard forget target",
      content: "hardforgettoken unique phrase",
      kind: "concept",
      citations: [
        {
          source_type: "web",
          source_url: "https://example.com/pocketbrain/hard-forget",
        },
      ],
      edges: [{ target_id: otherId, relation: "relates_to" }],
    });

    const result = await fixture.brain.forget({
      memory_id: saved.memory.id,
      hard: true,
      reason: "permanent drop",
    });
    expect(result.receipt[0]).toMatchObject({
      id: saved.memory.id,
      title: "Hard forget target",
      content: "hardforgettoken unique phrase",
      mode: "hard",
      reason: "permanent drop",
    });
    expect(await fixture.brain.getMemory(saved.memory.id)).toBeNull();
    expect(await fixture.brain.getEdgesFor(saved.memory.id)).toHaveLength(0);
    const joins = await fixture.brain.client.execute(
      "SELECT id FROM memory_citations WHERE memory_id = ?",
      [saved.memory.id],
    );
    expect(joins.rows).toHaveLength(0);
    const fts = await fixture.brain.client.execute({
      sql: "SELECT title FROM memories_fts WHERE memories_fts MATCH ?",
      args: ['"hardforgettoken"'],
    });
    expect(fts.rows).toHaveLength(0);
    const citations = await fixture.brain.client.execute(
      "SELECT id FROM citations WHERE source_url = ?",
      ["https://example.com/pocketbrain/hard-forget"],
    );
    expect(citations.rows).toHaveLength(0);
  });

  it("refuses to forget a pinned memory unless force is true", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Pinned forget target",
      content: "pinned forget protection",
      kind: "rule",
      pinned: true,
    });
    await expect(fixture.brain.forget({ memory_id: id })).rejects.toThrow(/pinned/);
    const forced = await fixture.brain.forget({ memory_id: id, force: true });
    expect(forced.receipt[0]?.id).toBe(id);
  });

  it("rejects all:true without confirm_all:true", async () => {
    fixture = await createBrainFixture();
    await saveMemory(fixture.brain, {
      title: "Keep me",
      content: "forget-all safety",
      kind: "note",
    });
    await expect(fixture.brain.forget({ all: true })).rejects.toThrow(/confirm_all/);
  });

  it("soft-forgets every unpinned memory when all and confirm_all are true", async () => {
    fixture = await createBrainFixture();
    const first = await fixture.brain.save({
      title: "All soft one",
      content: "allsoft one content",
      kind: "note",
    });
    const second = await fixture.brain.save({
      title: "All soft two",
      content: "allsoft two content",
      kind: "note",
    });
    const pinned = await fixture.brain.save({
      title: "All soft pinned",
      content: "allsoft pinned content",
      kind: "rule",
      pinned: true,
    });

    const result = await fixture.brain.forget({
      all: true,
      confirm_all: true,
      reason: "reset workspace",
    });
    const receiptIds = result.receipt.map((item) => item.id).sort();
    expect(receiptIds).toEqual([first.memory.id, second.memory.id].sort());
    for (const item of result.receipt) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.content.length).toBeGreaterThan(0);
      expect(item.mode).toBe("soft");
      expect(item.reason).toBe("reset workspace");
    }
    expect(result.skipped_pinned).toEqual([
      {
        id: pinned.memory.id,
        title: "All soft pinned",
        content: "allsoft pinned content",
      },
    ]);
    expect((await fixture.brain.getMemory(first.memory.id))?.status).toBe("archived");
    expect((await fixture.brain.getMemory(pinned.memory.id))?.status).toBe("active");
  });

  it("hard-deletes every memory including pinned rows when force is true", async () => {
    fixture = await createBrainFixture();
    const first = await fixture.brain.save({
      title: "All hard one",
      content: "allhard one content",
      kind: "note",
    });
    const pinned = await fixture.brain.save({
      title: "All hard pinned",
      content: "allhard pinned content",
      kind: "rule",
      pinned: true,
    });
    const result = await fixture.brain.forget({
      all: true,
      confirm_all: true,
      hard: true,
      force: true,
      reason: "wipe",
    });
    expect(result.receipt.map((item) => item.id).sort()).toEqual(
      [first.memory.id, pinned.memory.id].sort(),
    );
    expect(result.receipt.every((item) => item.mode === "hard")).toBe(true);
    expect(result.receipt.every((item) => item.content.length > 0)).toBe(true);
    expect(await fixture.brain.getMemory(first.memory.id)).toBeNull();
    expect(await fixture.brain.getMemory(pinned.memory.id)).toBeNull();
  });
});
