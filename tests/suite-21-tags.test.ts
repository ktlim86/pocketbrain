import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, parseConfig } from "../src/config.js";
import { normalizeTag, normalizeTags, normalizeTagsWithinLimit } from "../src/tags.js";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 21 — Multi-tag support", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("normalizes tags by trimming, lowercasing, and collapsing whitespace to hyphens", () => {
    expect(normalizeTag("  Machine Learning  ")).toBe("machine-learning");
    expect(normalizeTag("SQLite")).toBe("sqlite");
    expect(normalizeTag("   ")).toBeNull();
  });

  it("drops empty tags and deduplicates after normalization", () => {
    expect(normalizeTags([" MCP ", "mcp", "", "  ", "Turso DB", "turso-db"])).toEqual([
      "mcp",
      "turso-db",
    ]);
  });

  it("defaults save.max_tags to 5 and accepts a custom override", () => {
    expect(DEFAULT_CONFIG.save.max_tags).toBe(5);
    expect(parseConfig({}).save.max_tags).toBe(5);
    expect(parseConfig({ save: { max_tags: 2 } }).save.max_tags).toBe(2);
  });

  it("rejects a tag list that exceeds the default save.max_tags of 5", () => {
    expect(() =>
      normalizeTagsWithinLimit(["a", "b", "c", "d", "e", "f"], 5),
    ).toThrow(/limit is 5, received 6/);
  });

  it("saves optional tags and stays backward-compatible when tags are omitted", async () => {
    fixture = await createBrainFixture();
    const tagged = await fixture.brain.save({
      title: "Tagged save",
      content: "taggedsavetoken memory with labels",
      kind: "concept",
      tags: [" SQLite ", "sqlite", "MCP"],
    });
    expect(tagged.tags).toEqual(["sqlite", "mcp"]);
    expect(tagged.memory.tags).toEqual(["sqlite", "mcp"]);

    const untagged = await fixture.brain.save({
      title: "Untagged save",
      content: "untaggedtoken memory without labels",
      kind: "note",
    });
    expect(untagged.tags).toEqual([]);
    expect(untagged.memory.tags).toEqual([]);
  });

  it("enforces a custom save.max_tags override on write", async () => {
    fixture = await createBrainFixture({
      save: { min_content_chars: 0, max_tags: 2 },
    });
    await expect(
      fixture.brain.save({
        title: "Too many tags",
        content: "toomanytagstoken memory",
        kind: "concept",
        tags: ["one", "two", "three"],
      }),
    ).rejects.toThrow(/limit is 2, received 3/);
  });

  it("replaces tags during digest and includes them on the receipt", async () => {
    fixture = await createBrainFixture();
    const id = await saveMemory(fixture.brain, {
      title: "Digest tags",
      content: "digesttagtoken raw note",
      kind: "note",
      tags: ["raw"],
    });

    const omitted = await fixture.brain.digest({
      session_id: "digest-keep-tags",
      memory_id: id,
      summary: "digesttagtoken takeaway",
    });
    expect(omitted.memories[0]?.tags).toEqual(["raw"]);
    expect(omitted.receipt[0]?.tags).toEqual(["raw"]);

    const updated = await fixture.brain.digest({
      session_id: "digest-replace-tags",
      memory_id: id,
      tags: [" Processed ", "processed", "Takeaway"],
    });
    expect(updated.memories[0]?.tags).toEqual(["processed", "takeaway"]);
    expect(updated.receipt[0]?.tags).toEqual(["processed", "takeaway"]);
  });

  it("attaches tags on synthesized ideas from link and apply", async () => {
    fixture = await createBrainFixture();
    const parentId = await saveMemory(fixture.brain, {
      title: "Synthesis parent",
      content: "synthparenttoken parent memory",
      kind: "concept",
    });

    const linked = await fixture.brain.link({
      memory_id: parentId,
      synthesize: {
        title: "Linked idea",
        content: "linkedideatoken synthesized from parent",
        parent_ids: [parentId],
        tags: [" Idea ", "Cross Domain"],
      },
    });
    expect(linked.synthesized?.tags).toEqual(["idea", "cross-domain"]);
    expect(
      linked.receipt.memories.find((memory) => memory.id === linked.synthesized?.id)?.tags,
    ).toEqual(["idea", "cross-domain"]);

    const applied = await fixture.brain.apply({
      session_id: "apply-synth-tags",
      memory_id: parentId,
      synthesize: {
        title: "Applied idea",
        content: "appliedideatoken synthesized during apply",
        parent_ids: [parentId],
        tags: ["Applied"],
      },
    });
    expect(applied.synthesized?.tags).toEqual(["applied"]);
    expect(applied.memories[0]?.tags).toEqual([]);
  });

  it("filters recall with AND semantics on normalized tags", async () => {
    fixture = await createBrainFixture();
    const bothId = await saveMemory(fixture.brain, {
      title: "Both tags",
      content: "tagfiltertoken both labels",
      kind: "concept",
      tags: ["sqlite", "mcp"],
    });
    await saveMemory(fixture.brain, {
      title: "Sqlite only",
      content: "tagfiltertoken sqlite only",
      kind: "concept",
      tags: ["sqlite"],
    });
    await saveMemory(fixture.brain, {
      title: "Mcp only",
      content: "tagfiltertoken mcp only",
      kind: "concept",
      tags: ["mcp"],
    });

    const unfiltered = await fixture.brain.recall({
      query: "tagfiltertoken",
      session_id: "tag-recall-all",
    });
    expect(unfiltered.memories).toHaveLength(3);
    expect(unfiltered.memories.every((memory) => Array.isArray(memory.tags))).toBe(true);

    const sqliteOnly = await fixture.brain.recall({
      query: "tagfiltertoken",
      session_id: "tag-recall-sqlite",
      tags: [" SQLite "],
    });
    expect(sqliteOnly.memories.map((memory) => memory.title).sort()).toEqual([
      "Both tags",
      "Sqlite only",
    ]);

    const both = await fixture.brain.recall({
      query: "tagfiltertoken",
      session_id: "tag-recall-and",
      tags: ["MCP", "sqlite"],
    });
    expect(both.memories).toHaveLength(1);
    expect(both.memories[0]?.id).toBe(bothId);
    expect(both.memories[0]?.tags.sort()).toEqual(["mcp", "sqlite"]);
  });

  it("hard-deletes tagged memories without foreign-key errors", async () => {
    fixture = await createBrainFixture();
    const sharedId = await saveMemory(fixture.brain, {
      title: "Shared tag neighbor",
      content: "sharedtagtoken neighbor stays",
      kind: "concept",
      tags: ["shared", "keep"],
    });
    const targetId = await saveMemory(fixture.brain, {
      title: "Hard forget tagged",
      content: "hardforgettagtoken unique phrase",
      kind: "concept",
      tags: ["shared", "drop-me"],
    });

    const result = await fixture.brain.forget({
      memory_id: targetId,
      hard: true,
      reason: "drop tagged row",
    });
    expect(result.receipt[0]?.tags.sort()).toEqual(["drop-me", "shared"]);
    expect(await fixture.brain.getMemory(targetId)).toBeNull();

    const joins = await fixture.brain.client.execute(
      "SELECT id FROM memory_tags WHERE memory_id = ?",
      [targetId],
    );
    expect(joins.rows).toHaveLength(0);

    const dropped = await fixture.brain.client.execute(
      "SELECT id FROM tags WHERE name = ?",
      ["drop-me"],
    );
    expect(dropped.rows).toHaveLength(0);

    const shared = await fixture.brain.client.execute(
      "SELECT id FROM tags WHERE name = ?",
      ["shared"],
    );
    expect(shared.rows).toHaveLength(1);

    const neighbor = await fixture.brain.recall({
      query: "sharedtagtoken",
      session_id: "tag-hard-forget-neighbor",
      tags: ["shared"],
    });
    expect(neighbor.memories.some((memory) => memory.id === sharedId)).toBe(true);
  });
});
