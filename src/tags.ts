import { randomUUID } from "node:crypto";
import type { Client, InValue } from "@libsql/client";

/**
 * Normalize one tag: trim, lowercase, and collapse whitespace to hyphens.
 *
 * @param value - Raw tag string.
 * @returns Normalized tag, or null when the result is empty.
 */
export function normalizeTag(value: string): string | null {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, "-");
  return normalized.length === 0 ? null : normalized;
}

/**
 * Normalize, drop empty values, and deduplicate a tag list.
 *
 * @param tags - Optional incoming tag list.
 * @returns Unique normalized tags in first-seen order.
 */
export function normalizeTags(tags: string[] | undefined): string[] {
  if (tags === undefined) {
    return [];
  }
  if (!Array.isArray(tags)) {
    throw new Error("tags must be an array of strings.");
  }

  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const tag of tags) {
    if (typeof tag !== "string") {
      throw new Error("tags must be an array of strings.");
    }
    const value = normalizeTag(tag);
    if (value === null || seen.has(value)) {
      continue;
    }
    seen.add(value);
    normalized.push(value);
  }
  return normalized;
}

/**
 * Normalize tags and reject lists that exceed save.max_tags.
 *
 * @param tags - Optional incoming tag list.
 * @param maxTags - Configured maximum unique tags per memory.
 * @returns Unique normalized tags.
 */
export function normalizeTagsWithinLimit(
  tags: string[] | undefined,
  maxTags: number,
): string[] {
  const normalized = normalizeTags(tags);
  if (normalized.length > maxTags) {
    throw new Error(
      `tags exceeds save.max_tags: limit is ${maxTags}, received ${normalized.length} unique tags after normalization.`,
    );
  }
  return normalized;
}

/**
 * Attach tags to a memory, creating tag rows as needed.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory that receives the tags.
 * @param tags - Already-normalized tag names.
 * @param now - ISO timestamp for created_at.
 * @returns Tag names linked to the memory.
 */
export async function attachTags(
  client: Client,
  memoryId: string,
  tags: string[],
  now: string,
): Promise<string[]> {
  for (const name of tags) {
    await upsertMemoryTag(client, memoryId, name, now);
  }
  return loadTagsForMemory(client, memoryId);
}

/**
 * Replace a memory's tags with the provided normalized list.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory whose tags are replaced.
 * @param tags - Already-normalized tag names.
 * @param now - ISO timestamp for created_at.
 * @returns Tag names linked to the memory after replacement.
 */
export async function replaceTags(
  client: Client,
  memoryId: string,
  tags: string[],
  now: string,
): Promise<string[]> {
  await deleteTagsForMemory(client, memoryId);
  return attachTags(client, memoryId, tags, now);
}

/**
 * Load tag names for one memory.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory id.
 * @returns Normalized tag names in attachment order.
 */
export async function loadTagsForMemory(
  client: Client,
  memoryId: string,
): Promise<string[]> {
  const result = await client.execute({
    sql: `SELECT t.name
          FROM memory_tags mt
          JOIN tags t ON t.id = mt.tag_id
          WHERE mt.memory_id = ?
          ORDER BY mt.created_at ASC, mt.rowid ASC`,
    args: [memoryId],
  });
  return result.rows.map((row) => String(row.name));
}

/**
 * Load tags for many memories with one indexed IN query.
 *
 * @param client - Open libsql client.
 * @param memoryIds - Memory ids.
 * @returns Map of memory id to tag names.
 */
export async function loadTagsForMemories(
  client: Client,
  memoryIds: string[],
): Promise<Map<string, string[]>> {
  const byMemory = new Map<string, string[]>();
  for (const id of memoryIds) {
    byMemory.set(id, []);
  }
  if (memoryIds.length === 0) {
    return byMemory;
  }

  const placeholders = memoryIds.map(() => "?").join(", ");
  const result = await client.execute({
    sql: `SELECT mt.memory_id, t.name
          FROM memory_tags mt
          JOIN tags t ON t.id = mt.tag_id
          WHERE mt.memory_id IN (${placeholders})
          ORDER BY mt.created_at ASC, mt.rowid ASC`,
    args: memoryIds as InValue[],
  });

  for (const row of result.rows) {
    const memoryId = String(row.memory_id);
    const list = byMemory.get(memoryId) ?? [];
    list.push(String(row.name));
    byMemory.set(memoryId, list);
  }
  return byMemory;
}

/**
 * Return true when a memory has every requested normalized tag.
 *
 * @param memoryTags - Tags currently linked to the memory.
 * @param requiredTags - Normalized tags that must all be present.
 * @returns Whether the memory matches the AND filter.
 */
export function memoryHasAllTags(
  memoryTags: string[],
  requiredTags: string[],
): boolean {
  if (requiredTags.length === 0) {
    return true;
  }
  const present = new Set(memoryTags);
  return requiredTags.every((tag) => present.has(tag));
}

/**
 * Delete memory_tags for a memory and drop orphaned tag rows.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory being hard-forgotten or retagged.
 */
export async function deleteTagsForMemory(
  client: Client,
  memoryId: string,
): Promise<void> {
  const linked = await client.execute({
    sql: "SELECT tag_id FROM memory_tags WHERE memory_id = ?",
    args: [memoryId],
  });
  const tagIds = linked.rows.map((row) => String(row.tag_id));
  await client.execute({
    sql: "DELETE FROM memory_tags WHERE memory_id = ?",
    args: [memoryId],
  });
  for (const tagId of tagIds) {
    const remaining = await client.execute({
      sql: "SELECT COUNT(*) AS n FROM memory_tags WHERE tag_id = ?",
      args: [tagId],
    });
    if (Number(remaining.rows[0]?.n ?? 0) === 0) {
      await client.execute({
        sql: "DELETE FROM tags WHERE id = ?",
        args: [tagId],
      });
    }
  }
}

/**
 * Insert or reuse a tag row and link it to a memory.
 *
 * @param client - Open libsql client.
 * @param memoryId - Memory id.
 * @param name - Normalized tag name.
 * @param now - ISO timestamp for created_at.
 */
async function upsertMemoryTag(
  client: Client,
  memoryId: string,
  name: string,
  now: string,
): Promise<void> {
  const tagId = await findOrInsertTag(client, name, now);
  const existing = await client.execute({
    sql: "SELECT id FROM memory_tags WHERE memory_id = ? AND tag_id = ?",
    args: [memoryId, tagId],
  });
  if (existing.rows[0]) {
    return;
  }

  await client.execute({
    sql: `INSERT INTO memory_tags (id, memory_id, tag_id, created_at)
          VALUES (?, ?, ?, ?)`,
    args: [randomUUID(), memoryId, tagId, now],
  });
}

/**
 * Reuse a tag row when the same normalized name already exists.
 *
 * @param client - Open libsql client.
 * @param name - Normalized tag name.
 * @param now - ISO timestamp for created_at.
 * @returns Tag id.
 */
async function findOrInsertTag(
  client: Client,
  name: string,
  now: string,
): Promise<string> {
  const existing = await client.execute({
    sql: "SELECT id FROM tags WHERE name = ?",
    args: [name],
  });
  const existingId = existing.rows[0]?.id;
  if (existingId) {
    return String(existingId);
  }

  const id = randomUUID();
  await client.execute({
    sql: "INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)",
    args: [id, name, now],
  });
  return id;
}
