import { createClient, type Client, type InValue, type Row } from "@libsql/client";
import { buildLibsqlClientConfig } from "./config.js";
import { FTS_TOKENIZE } from "./constants.js";
import { SCHEMA_STATEMENTS, SCHEMA_VERSION_HISTORY } from "./schema.js";
import type { EdgeRecord, MemoryRecord, PocketBrainConfig } from "./types.js";

/**
 * Open a libsql/SQLite client and apply the PocketBrain schema.
 *
 * @param config - Resolved PocketBrain configuration.
 * @returns Connected client with schema initialized.
 */
export async function openDatabase(config: PocketBrainConfig): Promise<Client> {
  const client = createClient(buildLibsqlClientConfig(config));
  await initializeSchema(client);
  return client;
}

/**
 * Apply idempotent schema DDL, including FTS5 triggers.
 *
 * @param client - Open libsql client.
 */
export async function initializeSchema(client: Client): Promise<void> {
  await client.execute("PRAGMA foreign_keys = ON");
  for (const statement of SCHEMA_STATEMENTS) {
    await client.execute(statement);
  }
  await seedSchemaVersions(client);
  await ensurePorterFtsTokenizer(client);
}

/**
 * Insert release history rows without duplicating versions already recorded.
 *
 * @param client - Open libsql client.
 */
async function seedSchemaVersions(client: Client): Promise<void> {
  const appliedAt = new Date().toISOString();
  for (const record of SCHEMA_VERSION_HISTORY) {
    await client.execute({
      sql: `INSERT OR IGNORE INTO schema_versions (version, applied_at, summary, changes)
            VALUES (?, ?, ?, ?)`,
      args: [record.version, appliedAt, record.summary, record.changes],
    });
  }
}

/**
 * Rebuild memories_fts when an existing database still uses the v1 tokenizer.
 * CREATE VIRTUAL TABLE IF NOT EXISTS cannot change tokenize options in place.
 *
 * @param client - Open libsql client.
 */
async function ensurePorterFtsTokenizer(client: Client): Promise<void> {
  const existing = await client.execute(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'memories_fts'",
  );
  const sql = existing.rows[0]?.sql;
  if (typeof sql !== "string") {
    return;
  }
  if (sql.toLowerCase().includes(FTS_TOKENIZE)) {
    return;
  }

  await client.execute("DROP TABLE IF EXISTS memories_fts");
  const createFts = SCHEMA_STATEMENTS.find((statement) =>
    statement.includes("CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts"),
  );
  if (!createFts) {
    throw new Error("memories_fts DDL is missing from SCHEMA_STATEMENTS.");
  }
  await client.execute(createFts);
  await client.execute("INSERT INTO memories_fts(memories_fts) VALUES ('rebuild')");
}

/**
 * Convert a libsql row into a MemoryRecord.
 *
 * @param row - Raw database row.
 * @returns Typed memory record.
 */
export function rowToMemory(row: Row): MemoryRecord {
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    summary: nullableString(row.summary),
    kind: row.kind as MemoryRecord["kind"],
    domain: nullableString(row.domain),
    scope: String(row.scope),
    status: row.status as MemoryRecord["status"],
    confidence: row.confidence as MemoryRecord["confidence"],
    pinned: Number(row.pinned),
    visit_count: Number(row.visit_count),
    digested_count: Number(row.digested_count),
    applied_count: Number(row.applied_count),
    last_visit_session_id: nullableString(row.last_visit_session_id),
    last_digest_session_id: nullableString(row.last_digest_session_id),
    last_apply_session_id: nullableString(row.last_apply_session_id),
    valid_from: nullableString(row.valid_from),
    valid_to: nullableString(row.valid_to),
    supersedes_id: nullableString(row.supersedes_id),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    last_visited_at: nullableString(row.last_visited_at),
    last_digested_at: nullableString(row.last_digested_at),
    last_applied_at: nullableString(row.last_applied_at),
    metadata_json: nullableString(row.metadata_json),
  };
}

/**
 * Convert a libsql row into an EdgeRecord.
 *
 * @param row - Raw database row.
 * @returns Typed edge record.
 */
export function rowToEdge(row: Row): EdgeRecord {
  return {
    id: String(row.id),
    source_id: String(row.source_id),
    target_id: String(row.target_id),
    relation: row.relation as EdgeRecord["relation"],
    weight: Number(row.weight),
    note: nullableString(row.note),
    created_at: String(row.created_at),
  };
}

/**
 * Read a possibly-null SQL value as string | null.
 *
 * @param value - Raw column value.
 * @returns String value or null.
 */
export function nullableString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return String(value);
}

/**
 * Execute a parameterized statement.
 *
 * @param client - Open libsql client.
 * @param sql - SQL text.
 * @param args - Bound parameters.
 */
export async function execute(
  client: Client,
  sql: string,
  args: InValue[] = [],
): Promise<void> {
  await client.execute({ sql, args });
}
