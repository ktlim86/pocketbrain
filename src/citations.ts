import { randomUUID } from "node:crypto";
import type { Client, InValue, Row } from "@libsql/client";
import { nullableString } from "./db.js";
import type {
  CitationInput,
  CitationRecord,
  LinkedCitation,
} from "./types.js";
import {
  isAuthoritativeSourceUrl,
  requireCitationSourceType,
} from "./validate.js";

/**
 * Convert a libsql row into a CitationRecord.
 *
 * @param row - Raw database row.
 * @returns Typed citation record.
 */
export function rowToCitation(row: Row): CitationRecord {
  return {
    id: String(row.id),
    source_url: nullableString(row.source_url),
    source_title: nullableString(row.source_title),
    source_type: row.source_type as CitationRecord["source_type"],
    author: nullableString(row.author),
    published_at: nullableString(row.published_at),
    created_at: String(row.created_at),
  };
}

/**
 * Convert a joined citation row into a LinkedCitation.
 *
 * @param row - Joined citations + memory_citations row.
 * @returns Linked citation with join fields.
 */
export function rowToLinkedCitation(row: Row): LinkedCitation {
  const citation = rowToCitation(row);
  return {
    ...citation,
    memory_citation_id: String(row.memory_citation_id ?? row.id),
    quote: nullableString(row.quote),
    retrieved_at: nullableString(row.retrieved_at),
    authoritative: isAuthoritativeSourceUrl(citation.source_url),
  };
}

/**
 * Attach citations to a memory, deduplicating web URLs onto one citations row.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory that cites the sources.
 * @param citations - Incoming citation payloads.
 * @param now - ISO timestamp for created_at.
 * @returns Linked citations after insert.
 */
export async function attachCitations(
  client: Client,
  memoryId: string,
  citations: CitationInput[] | undefined,
  now: string,
): Promise<LinkedCitation[]> {
  for (const citation of citations ?? []) {
    await upsertMemoryCitation(client, memoryId, citation, now);
  }
  return loadCitationsForMemory(client, memoryId);
}

/**
 * Load citations for one memory.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory id.
 * @returns Linked citations.
 */
export async function loadCitationsForMemory(
  client: Client,
  memoryId: string,
): Promise<LinkedCitation[]> {
  const result = await client.execute({
    sql: `SELECT c.*, mc.id AS memory_citation_id, mc.quote, mc.retrieved_at
          FROM memory_citations mc
          JOIN citations c ON c.id = mc.citation_id
          WHERE mc.memory_id = ?
          ORDER BY mc.created_at ASC`,
    args: [memoryId],
  });
  return result.rows.map(rowToLinkedCitation);
}

/**
 * Load citations for many memories with one indexed IN query.
 *
 * @param client - Open libsql client.
 * @param memoryIds - Memory ids.
 * @returns Map of memory id to linked citations.
 */
export async function loadCitationsForMemories(
  client: Client,
  memoryIds: string[],
): Promise<Map<string, LinkedCitation[]>> {
  const byMemory = new Map<string, LinkedCitation[]>();
  for (const id of memoryIds) {
    byMemory.set(id, []);
  }
  if (memoryIds.length === 0) {
    return byMemory;
  }

  const placeholders = memoryIds.map(() => "?").join(", ");
  const result = await client.execute({
    sql: `SELECT c.*, mc.memory_id, mc.id AS memory_citation_id, mc.quote, mc.retrieved_at
          FROM memory_citations mc
          JOIN citations c ON c.id = mc.citation_id
          WHERE mc.memory_id IN (${placeholders})
          ORDER BY mc.created_at ASC`,
    args: memoryIds as InValue[],
  });

  for (const row of result.rows) {
    const memoryId = String(row.memory_id);
    const list = byMemory.get(memoryId) ?? [];
    list.push(rowToLinkedCitation(row));
    byMemory.set(memoryId, list);
  }
  return byMemory;
}

/**
 * Count authoritative http(s) citations already linked to a memory.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory id.
 * @returns Authoritative citation count.
 */
export async function countAuthoritativeCitations(
  client: Client,
  memoryId: string,
): Promise<number> {
  const citations = await loadCitationsForMemory(client, memoryId);
  return citations.filter((citation) => citation.authoritative).length;
}

/**
 * Return true when incoming citations include at least one http(s) URL.
 *
 * @param citations - Incoming citation payloads.
 * @returns Whether any incoming citation is authoritative.
 */
export function incomingHasAuthoritativeCitation(
  citations: CitationInput[] | undefined,
): boolean {
  return (citations ?? []).some((citation) =>
    isAuthoritativeSourceUrl(citation.source_url),
  );
}

/**
 * Block confidence=verified unless the memory has an authoritative web citation.
 *
 * @param client - Open libsql client.
 * @param memoryId - Existing memory id, or null before insert.
 * @param citations - Citations supplied in this call.
 */
export async function assertVerifiedAllowed(
  client: Client,
  memoryId: string | null,
  citations: CitationInput[] | undefined,
): Promise<void> {
  if (incomingHasAuthoritativeCitation(citations)) {
    return;
  }
  if (memoryId) {
    const existing = await countAuthoritativeCitations(client, memoryId);
    if (existing > 0) {
      return;
    }
  }
  throw new Error(
    'confidence "verified" requires at least one authoritative citation with a valid http:// or https:// source_url.',
  );
}

/**
 * Delete memory_citations for a memory and drop orphaned citation rows.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory being hard-forgotten.
 */
export async function deleteCitationsForMemory(
  client: Client,
  memoryId: string,
): Promise<void> {
  const linked = await client.execute({
    sql: "SELECT citation_id FROM memory_citations WHERE memory_id = ?",
    args: [memoryId],
  });
  const citationIds = linked.rows.map((row) => String(row.citation_id));
  await client.execute({
    sql: "DELETE FROM memory_citations WHERE memory_id = ?",
    args: [memoryId],
  });
  for (const citationId of citationIds) {
    const remaining = await client.execute({
      sql: "SELECT COUNT(*) AS n FROM memory_citations WHERE citation_id = ?",
      args: [citationId],
    });
    if (Number(remaining.rows[0]?.n ?? 0) === 0) {
      await client.execute({
        sql: "DELETE FROM citations WHERE id = ?",
        args: [citationId],
      });
    }
  }
}

/**
 * Insert or reuse a citation row and link it to a memory.
 */
async function upsertMemoryCitation(
  client: Client,
  memoryId: string,
  input: CitationInput,
  now: string,
): Promise<void> {
  const sourceType = requireCitationSourceType(input.source_type);
  const sourceUrl = optionalTrimmed(input.source_url);
  if (sourceUrl && !isAuthoritativeSourceUrl(sourceUrl) && looksLikeUrl(sourceUrl)) {
    throw new Error("source_url must start with http:// or https:// when it is a web link.");
  }

  const citationId = await findOrInsertCitation(client, {
    sourceUrl,
    sourceTitle: optionalTrimmed(input.source_title),
    sourceType,
    author: optionalTrimmed(input.author),
    publishedAt: optionalTrimmed(input.published_at),
    now,
  });

  const existing = await client.execute({
    sql: `SELECT id FROM memory_citations WHERE memory_id = ? AND citation_id = ?`,
    args: [memoryId, citationId],
  });
  if (existing.rows[0]) {
    return;
  }

  await client.execute({
    sql: `INSERT INTO memory_citations (
            id, memory_id, citation_id, quote, retrieved_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [
      randomUUID(),
      memoryId,
      citationId,
      optionalTrimmed(input.quote),
      optionalTrimmed(input.retrieved_at) ?? now,
      now,
    ],
  });
}

/**
 * Reuse a citation row when the same source_url already exists.
 */
async function findOrInsertCitation(
  client: Client,
  input: {
    sourceUrl: string | null;
    sourceTitle: string | null;
    sourceType: CitationRecord["source_type"];
    author: string | null;
    publishedAt: string | null;
    now: string;
  },
): Promise<string> {
  if (input.sourceUrl) {
    const existing = await client.execute({
      sql: "SELECT id FROM citations WHERE source_url = ?",
      args: [input.sourceUrl],
    });
    const existingId = existing.rows[0]?.id;
    if (existingId) {
      return String(existingId);
    }
  }

  const id = randomUUID();
  await client.execute({
    sql: `INSERT INTO citations (
            id, source_url, source_title, source_type, author, published_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      input.sourceUrl,
      input.sourceTitle,
      input.sourceType,
      input.author,
      input.publishedAt,
      input.now,
    ],
  });
  return id;
}

/**
 * Trim an optional string, returning null when empty.
 */
function optionalTrimmed(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * Return true when a string looks like a URL scheme.
 */
function looksLikeUrl(value: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value);
}
