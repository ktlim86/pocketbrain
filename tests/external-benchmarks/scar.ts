import type { PocketBrain } from "../../src/brain.js";
import { mean, recallAtK } from "./metrics.js";

/** One SCAR system-analogy record. */
export interface ScarRecord {
  id: number;
  lang: string;
  system_a: string;
  system_b: string;
  mappings: Array<[string, string]>;
  system_a_domain: string;
  system_b_domain: string;
  system_a_background: string;
  system_b_background: string;
  Explanation: string[];
}

/** SCAR evaluation summary. */
export interface ScarEvalResult {
  analogies: number;
  recallAt5: number;
  bridgeHitRate: number;
}

/**
 * Parse SCAR JSON or JSONL text into analogy records.
 *
 * @param text - Raw dataset text.
 * @returns Parsed records.
 */
export function parseScarDataset(text: string): ScarRecord[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error("SCAR JSON array expected.");
    }
    return parsed.map((row, index) => parseScarRecord(row, index));
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line, index) => parseScarRecord(JSON.parse(line) as unknown, index));
}

/**
 * Ingest SCAR systems, mapping terms, and analogy bridges into PocketBrain.
 *
 * @param brain - Fresh PocketBrain instance.
 * @param records - Parsed SCAR records.
 */
export async function ingestScar(
  brain: PocketBrain,
  records: ScarRecord[],
): Promise<void> {
  for (const record of records) {
    const aId = scarSystemId(record.id, "a");
    const bId = scarSystemId(record.id, "b");
    const bridgeId = scarBridgeId(record.id);
    await brain.save({
      id: aId,
      title: record.system_a,
      content: record.system_a_background || record.system_a,
      summary: record.system_a,
      kind: "concept",
      domain: record.system_a_domain,
    });
    await brain.save({
      id: bId,
      title: record.system_b,
      content: record.system_b_background || record.system_b,
      summary: record.system_b,
      kind: "concept",
      domain: record.system_b_domain,
    });
    await brain.save({
      id: bridgeId,
      title: `${record.system_a} ↔ ${record.system_b}`,
      content:
        record.Explanation.join(" ") ||
        `Structural analogy between ${record.system_a} and ${record.system_b}.`,
      kind: "mechanism",
      domain: "scar_analogy",
    });

    for (const [index, pair] of record.mappings.entries()) {
      const left = pair[0];
      const right = pair[1];
      const leftId = `scar_${record.id}_map_${index}_a`;
      const rightId = `scar_${record.id}_map_${index}_b`;
      await brain.save({
        id: leftId,
        title: left,
        content: `${left} is a structural part of ${record.system_a}.`,
        kind: "concept",
        domain: record.system_a_domain,
      });
      await brain.save({
        id: rightId,
        title: right,
        content: `${right} is a structural part of ${record.system_b}.`,
        kind: "concept",
        domain: record.system_b_domain,
      });
      await brain.digest({
        mode: "digest",
        session_id: `scar-map-${record.id}-${index}`,
        memory_id: leftId,
        edges: [{ target_id: rightId, relation: "analogous_to" }],
      });
    }

    await brain.digest({
      mode: "digest",
      session_id: `scar-bridge-${record.id}`,
      memory_id: aId,
      edges: [
        { target_id: bridgeId, relation: "mechanism_bridge" },
        { target_id: bId, relation: "analogous_to" },
      ],
    });
    await brain.digest({
      mode: "digest",
      session_id: `scar-bridge-b-${record.id}`,
      memory_id: bId,
      edges: [{ target_id: bridgeId, relation: "mechanism_bridge" }],
    });
  }
}

/**
 * Run cross-domain recall for each SCAR analogy and score retrieval.
 *
 * @param brain - PocketBrain seeded with SCAR.
 * @param records - Records to query.
 * @param limit - Maximum analogies to evaluate.
 * @returns Recall@5 and bridge hit rate.
 */
export async function evaluateScar(
  brain: PocketBrain,
  records: ScarRecord[],
  limit: number,
): Promise<ScarEvalResult> {
  const sample = records.slice(0, limit);
  const recalls: number[] = [];
  const bridges: number[] = [];

  for (const record of sample) {
    const recalled = await brain.recall({
      query: record.system_a,
      session_id: `scar-eval-${record.id}`,
      cross_domain: true,
      top_k: 10,
    });
    const ids = recalled.memories.map((memory) => memory.id);
    const target = scarSystemId(record.id, "b");
    recalls.push(recallAtK(ids, [target], 5));
    bridges.push(ids.includes(target) ? 1 : 0);
  }

  return {
    analogies: sample.length,
    recallAt5: mean(recalls),
    bridgeHitRate: mean(bridges),
  };
}

/**
 * Stable memory id for one side of a SCAR analogy.
 *
 * @param id - SCAR record id.
 * @param side - `a` or `b`.
 * @returns Memory id.
 */
export function scarSystemId(id: number, side: "a" | "b"): string {
  return `scar_${id}_${side}`;
}

/**
 * Stable mechanism id for a SCAR analogy bridge.
 *
 * @param id - SCAR record id.
 * @returns Mechanism memory id.
 */
export function scarBridgeId(id: number): string {
  return `scar_${id}_bridge`;
}

/**
 * Validate and normalize one SCAR record.
 */
function parseScarRecord(raw: unknown, index: number): ScarRecord {
  if (raw === null || typeof raw !== "object") {
    throw new Error(`SCAR record ${index} must be an object.`);
  }
  const row = raw as Record<string, unknown>;
  const mappings = Array.isArray(row.mappings)
    ? row.mappings.map((pair, pairIndex) => parseMapping(pair, index, pairIndex))
    : [];
  return {
    id: Number(row.id ?? index),
    lang: String(row.lang ?? "en"),
    system_a: requiredText(row.system_a, `SCAR record ${index} system_a`),
    system_b: requiredText(row.system_b, `SCAR record ${index} system_b`),
    mappings,
    system_a_domain: String(row.system_a_domain ?? "unknown"),
    system_b_domain: String(row.system_b_domain ?? "unknown"),
    system_a_background: String(row.system_a_background ?? ""),
    system_b_background: String(row.system_b_background ?? ""),
    Explanation: Array.isArray(row.Explanation)
      ? row.Explanation.map((item) => String(item))
      : [],
  };
}

/**
 * Parse one SCAR mapping pair.
 */
function parseMapping(
  pair: unknown,
  recordIndex: number,
  pairIndex: number,
): [string, string] {
  if (!Array.isArray(pair) || pair.length < 2) {
    throw new Error(
      `SCAR record ${recordIndex} mapping ${pairIndex} must be a [left, right] pair.`,
    );
  }
  return [String(pair[0]), String(pair[1])];
}

/**
 * Require a non-empty string field.
 */
function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string.`);
  }
  return value;
}
