import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import { PocketBrain } from "../src/brain.js";
import { DEFAULT_CONFIG } from "../src/config.js";

describe("Suite 19 — v1.0.0 database migration", () => {
  let dir: string | undefined;
  let brain: PocketBrain | undefined;

  afterEach(() => {
    brain?.close();
    brain = undefined;
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
      dir = undefined;
    }
  });

  it("opens a v1.0.0 SQLite database and adds citation tables without dropping memories", async () => {
    dir = mkdtempSync(join(tmpdir(), "pocketbrain-v1-"));
    const dbPath = join(dir, "v1.db");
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
    await client.execute({
      sql: `INSERT INTO memories (
        id, title, content, kind, scope, status, confidence, pinned,
        visit_count, digested_count, applied_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)`,
      args: [
        "v1-memory",
        "Legacy memory",
        "legacyv1token survives migration",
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
    expect(names).toContain("citations");
    expect(names).toContain("memory_citations");
    expect(names).toContain("tags");
    expect(names).toContain("memory_tags");
    expect(names).toContain("schema_versions");

    const legacy = await brain.getMemory("v1-memory");
    expect(legacy?.title).toBe("Legacy memory");
    expect(legacy?.content).toBe("legacyv1token survives migration");

    await brain.client.execute("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild')");
    const recalled = await brain.recall({
      query: "legacyv1token",
      session_id: "migrate-recall",
    });
    expect(recalled.memories.some((memory) => memory.id === "v1-memory")).toBe(true);
    expect(recalled.memories[0]?.citations).toEqual([]);
  });
});
