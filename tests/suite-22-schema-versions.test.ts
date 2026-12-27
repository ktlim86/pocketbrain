import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import { PocketBrain } from "../src/brain.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import { initializeSchema } from "../src/db.js";
import { SCHEMA_VERSION_HISTORY } from "../src/schema.js";
import { createBrainFixture, type BrainFixture } from "./helpers.js";

describe("Suite 22 — schema_versions table", () => {
  let fixture: BrainFixture | undefined;
  let dir: string | undefined;
  let brain: PocketBrain | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
    brain?.close();
    brain = undefined;
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    }
  });

  it("creates schema_versions and seeds 1.0.0, 1.1.0, and 1.2.0", async () => {
    fixture = await createBrainFixture();
    const rows = await fixture.brain.client.execute(
      "SELECT version, applied_at, summary, changes FROM schema_versions ORDER BY version",
    );
    expect(rows.rows.map((row) => String(row.version))).toEqual([
      "1.0.0",
      "1.1.0",
      "1.2.0",
    ]);
    for (const record of SCHEMA_VERSION_HISTORY) {
      const row = rows.rows.find((item) => String(item.version) === record.version);
      expect(row).toBeTruthy();
      expect(String(row?.summary)).toBe(record.summary);
      expect(String(row?.changes)).toBe(record.changes);
      expect(String(row?.applied_at).length).toBeGreaterThan(0);
    }
  });

  it("keeps schema_versions idempotent across repeated opens", async () => {
    fixture = await createBrainFixture();
    const first = await fixture.brain.client.execute(
      "SELECT version, applied_at FROM schema_versions ORDER BY version",
    );
    await initializeSchema(fixture.brain.client);
    await initializeSchema(fixture.brain.client);
    const second = await fixture.brain.client.execute(
      "SELECT version, applied_at FROM schema_versions ORDER BY version",
    );
    expect(second.rows).toHaveLength(3);
    expect(second.rows.map((row) => String(row.applied_at))).toEqual(
      first.rows.map((row) => String(row.applied_at)),
    );
  });

  it("upgrades an existing 1.1.0 database in place without rewriting memories", async () => {
    dir = mkdtempSync(join(tmpdir(), "pocketbrain-v11-"));
    const dbPath = join(dir, "v11.db");
    const client = createClient({ url: `file:${dbPath}` });
    await client.execute(`CREATE TABLE memories (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      summary TEXT,
      kind TEXT NOT NULL,
      domain TEXT,
      scope TEXT NOT NULL DEFAULT 'global',
      status TEXT NOT NULL DEFAULT 'active',
      confidence TEXT NOT NULL DEFAULT 'unverified',
      pinned INTEGER NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 0,
      digested_count INTEGER NOT NULL DEFAULT 0,
      applied_count INTEGER NOT NULL DEFAULT 0,
      last_visit_session_id TEXT,
      last_digest_session_id TEXT,
      last_apply_session_id TEXT,
      valid_from TEXT,
      valid_to TEXT,
      supersedes_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_visited_at TEXT,
      last_digested_at TEXT,
      last_applied_at TEXT,
      metadata_json TEXT,
      embedding BLOB
    )`);
    await client.execute(`CREATE TABLE edges (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL,
      target_id TEXT NOT NULL,
      relation TEXT NOT NULL,
      weight REAL NOT NULL DEFAULT 1.0,
      note TEXT,
      created_at TEXT NOT NULL
    )`);
    await client.execute(`CREATE TABLE citations (
      id TEXT PRIMARY KEY,
      source_url TEXT,
      source_title TEXT,
      source_type TEXT NOT NULL,
      author TEXT,
      published_at TEXT,
      created_at TEXT NOT NULL
    )`);
    await client.execute(`CREATE TABLE memory_citations (
      id TEXT PRIMARY KEY,
      memory_id TEXT NOT NULL,
      citation_id TEXT NOT NULL,
      quote TEXT,
      retrieved_at TEXT,
      created_at TEXT NOT NULL
    )`);
    await client.execute({
      sql: `INSERT INTO memories (
        id, title, content, kind, scope, status, confidence, pinned,
        visit_count, digested_count, applied_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`,
      args: [
        "v11-memory",
        "Legacy 1.1 memory",
        "legacyv11token survives tag upgrade",
        "concept",
        "global",
        "active",
        "unverified",
        "2026-01-01T00:00:00.000Z",
        "2026-01-01T00:00:00.000Z",
      ],
    });
    client.close();

    brain = await PocketBrain.open({
      ...DEFAULT_CONFIG,
      database: { url: `file:${dbPath}` },
    });

    const tables = await brain.client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    const names = tables.rows.map((row) => String(row.name));
    expect(names).toContain("tags");
    expect(names).toContain("memory_tags");
    expect(names).toContain("schema_versions");

    const versions = await brain.client.execute(
      "SELECT version FROM schema_versions ORDER BY version",
    );
    expect(versions.rows.map((row) => String(row.version))).toEqual([
      "1.0.0",
      "1.1.0",
      "1.2.0",
    ]);

    const legacy = await brain.getMemory("v11-memory");
    expect(legacy?.title).toBe("Legacy 1.1 memory");
    expect(legacy?.content).toBe("legacyv11token survives tag upgrade");

    await brain.client.execute("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild')");
    const recalled = await brain.recall({
      query: "legacyv11token",
      session_id: "v11-upgrade-recall",
    });
    expect(recalled.memories.some((memory) => memory.id === "v11-memory")).toBe(true);
    expect(recalled.memories[0]?.tags).toEqual([]);
  });
});
