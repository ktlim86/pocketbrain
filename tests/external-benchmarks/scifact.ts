import type { PocketBrain } from "../../src/brain.js";
import { mean, median, reciprocalRank, recallAtK } from "./metrics.js";

/** BEIR corpus document. */
export interface SciFactDoc {
  id: string;
  title: string;
  text: string;
}

/** BEIR query. */
export interface SciFactQuery {
  id: string;
  text: string;
}

/** query-id → corpus-id → score. */
export type SciFactQrels = Map<string, Map<string, number>>;

/** SciFact evaluation summary. */
export interface SciFactEvalResult {
  queries: number;
  recallAt5: number;
  recallAt10: number;
  mrr: number;
  medianLatencyMs: number;
}

/**
 * Parse BEIR JSONL corpus or query files.
 *
 * @param text - JSONL text.
 * @returns Parsed objects.
 */
export function parseJsonl(text: string): Array<Record<string, unknown>> {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/**
 * Parse a BEIR corpus.jsonl payload.
 *
 * @param text - corpus.jsonl contents.
 * @returns Documents.
 */
export function parseSciFactCorpus(text: string): SciFactDoc[] {
  return parseJsonl(text).map((row, index) => ({
    id: String(row._id ?? index),
    title: String(row.title ?? ""),
    text: String(row.text ?? ""),
  }));
}

/**
 * Parse a BEIR queries.jsonl payload.
 *
 * @param text - queries.jsonl contents.
 * @returns Queries.
 */
export function parseSciFactQueries(text: string): SciFactQuery[] {
  return parseJsonl(text).map((row, index) => ({
    id: String(row._id ?? index),
    text: String(row.text ?? ""),
  }));
}

/**
 * Parse a BEIR qrels TSV file.
 *
 * @param text - qrels TSV contents.
 * @returns Nested relevance map.
 */
export function parseSciFactQrels(text: string): SciFactQrels {
  const qrels: SciFactQrels = new Map();
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  for (const [index, line] of lines.entries()) {
    const parts = line.split("\t");
    if (parts.length < 3) {
      continue;
    }
    const [queryId, corpusId, scoreText] = parts;
    if (index === 0 && Number.isNaN(Number(scoreText))) {
      continue;
    }
    const score = Number(scoreText);
    if (!queryId || !corpusId || !Number.isFinite(score) || score <= 0) {
      continue;
    }
    const bucket = qrels.get(queryId) ?? new Map<string, number>();
    bucket.set(corpusId, score);
    qrels.set(queryId, bucket);
  }
  return qrels;
}

/**
 * Ingest SciFact abstracts into PocketBrain.
 *
 * @param brain - Fresh PocketBrain instance.
 * @param docs - Corpus documents.
 */
export async function ingestSciFact(
  brain: PocketBrain,
  docs: SciFactDoc[],
): Promise<void> {
  for (const doc of docs) {
    const title = doc.title.trim() || `SciFact ${doc.id}`;
    const content = doc.text.trim() || title;
    await brain.save({
      id: sciFactMemoryId(doc.id),
      title,
      content,
      summary: title,
      kind: "note",
      domain: "scifact",
    });
  }
}

/**
 * Evaluate SciFact queries against qrels.
 *
 * @param brain - PocketBrain seeded with the SciFact corpus.
 * @param queries - Query set.
 * @param qrels - Relevance judgments.
 * @param limit - Maximum judged queries to score.
 * @returns Retrieval metrics.
 */
export async function evaluateSciFact(
  brain: PocketBrain,
  queries: SciFactQuery[],
  qrels: SciFactQrels,
  limit: number,
): Promise<SciFactEvalResult> {
  const judged = queries.filter((query) => qrels.has(query.id)).slice(0, limit);
  const recall5: number[] = [];
  const recall10: number[] = [];
  const rrs: number[] = [];
  const latencies: number[] = [];

  for (const query of judged) {
    const relevant = [...(qrels.get(query.id)?.keys() ?? [])].map(sciFactMemoryId);
    const started = performance.now();
    const recalled = await brain.recall({
      query: query.text,
      session_id: `scifact-${query.id}`,
      top_k: 10,
    });
    latencies.push(performance.now() - started);
    const ids = recalled.memories.map((memory) => memory.id);
    recall5.push(recallAtK(ids, relevant, 5));
    recall10.push(recallAtK(ids, relevant, 10));
    rrs.push(reciprocalRank(ids, relevant));
  }

  return {
    queries: judged.length,
    recallAt5: mean(recall5),
    recallAt10: mean(recall10),
    mrr: mean(rrs),
    medianLatencyMs: median(latencies),
  };
}

/**
 * Map a BEIR corpus id onto a PocketBrain memory id.
 *
 * @param corpusId - BEIR document id.
 * @returns Memory id.
 */
export function sciFactMemoryId(corpusId: string): string {
  return `scifact_${corpusId}`;
}
