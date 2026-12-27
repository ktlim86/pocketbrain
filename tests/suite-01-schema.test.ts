import { afterEach, describe, expect, it } from "vitest";
import { initializeSchema } from "../src/db.js";
import { createBrainFixture, type BrainFixture } from "./helpers.js";

describe("Suite 1 — Schema & FTS5 sync", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("initializes the 1.2.0 schema idempotently", async () => {
    fixture = await createBrainFixture();
    await initializeSchema(fixture.brain.client);
    await initializeSchema(fixture.brain.client);

    const tables = await fixture.brain.client.execute(
      "SELECT name FROM sqlite_master WHERE type IN ('table','view') ORDER BY name",
    );
    const names = tables.rows.map((row) => String(row.name));
    expect(names).toContain("memories");
    expect(names).toContain("edges");
    expect(names).toContain("citations");
    expect(names).toContain("memory_citations");
    expect(names).toContain("tags");
    expect(names).toContain("memory_tags");
    expect(names).toContain("schema_versions");
    expect(names.some((name) => name.startsWith("memories_fts"))).toBe(true);
  });

  it("keeps memories_fts in sync after insert, update, and delete", async () => {
    fixture = await createBrainFixture();
    const saved = await fixture.brain.save({
      title: "Spaced repetition",
      content: "Review items at expanding intervals.",
      summary: "raw note",
      kind: "concept",
      domain: "learning",
    });

    const afterInsert = await fixture.brain.client.execute({
      sql: "SELECT title, summary FROM memories_fts WHERE memories_fts MATCH ?",
      args: ['"repetition"'],
    });
    expect(afterInsert.rows).toHaveLength(1);
    expect(String(afterInsert.rows[0]?.title)).toBe("Spaced repetition");

    await fixture.brain.client.execute({
      sql: "UPDATE memories SET summary = ?, title = ? WHERE id = ?",
      args: ["processed takeaway", "Spaced repetition refined", saved.memory.id],
    });
    const afterUpdate = await fixture.brain.client.execute({
      sql: "SELECT title, summary FROM memories_fts WHERE memories_fts MATCH ?",
      args: ['"refined"'],
    });
    expect(afterUpdate.rows).toHaveLength(1);
    expect(String(afterUpdate.rows[0]?.summary)).toBe("processed takeaway");

    await fixture.brain.client.execute({
      sql: "DELETE FROM memories WHERE id = ?",
      args: [saved.memory.id],
    });
    const afterDelete = await fixture.brain.client.execute({
      sql: "SELECT title FROM memories_fts WHERE memories_fts MATCH ?",
      args: ['"refined"'],
    });
    expect(afterDelete.rows).toHaveLength(0);
  });
});
