#!/usr/bin/env node
/**
 * Opt-in external benchmark runner for SCAR, BEIR SciFact, LongMemEval-S, and LoCoMo.
 * Datasets are downloaded into the gitignored `.bench-cache/` directory and never committed.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PocketBrain } from "../src/brain.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import {
  ensureLocomoDataset,
  ensureLongMemEvalDataset,
  ensureScarDataset,
  ensureSciFactDataset,
  readText,
} from "../tests/external-benchmarks/download.js";
import {
  evaluateLocomo,
  LOCOMO_CATEGORY_NAMES,
  parseLocomoDataset,
  type LocomoMetricBlock,
} from "../tests/external-benchmarks/locomo.js";
import {
  evaluateLongMemEval,
  parseLongMemEval,
} from "../tests/external-benchmarks/longmemeval.js";
import {
  evaluateScar,
  ingestScar,
  parseScarDataset,
} from "../tests/external-benchmarks/scar.js";
import {
  evaluateSciFact,
  ingestSciFact,
  parseSciFactCorpus,
  parseSciFactQrels,
  parseSciFactQueries,
} from "../tests/external-benchmarks/scifact.js";

type DatasetName = "scar" | "scifact" | "longmemeval" | "locomo" | "all";

interface CliOptions {
  dataset: DatasetName;
  /** Undefined means the dataset default: full SciFact/LoCoMo, 100 otherwise. */
  limit?: number;
  downloadOnly: boolean;
  input?: string;
}

const DEFAULT_LIMIT = 100;

/**
 * CLI entry point.
 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const datasets: Array<Exclude<DatasetName, "all">> =
    options.dataset === "all"
      ? ["scar", "scifact", "longmemeval"]
      : [options.dataset];

  for (const dataset of datasets) {
    if (dataset === "scar") {
      await runScar(options);
    } else if (dataset === "scifact") {
      await runSciFact(options);
    } else if (dataset === "locomo") {
      await runLocomo(options);
    } else {
      await runLongMemEval(options);
    }
  }
}

/**
 * Download and optionally evaluate SCAR.
 */
async function runScar(options: CliOptions): Promise<void> {
  const path = await ensureScarDataset(options.input);
  console.log(`SCAR dataset: ${path}`);
  if (options.downloadOnly) {
    return;
  }
  const records = parseScarDataset(readText(path));
  const fixture = await openTempBrain();
  try {
    await ingestScar(fixture.brain, records);
    const result = await evaluateScar(
      fixture.brain,
      records,
      options.limit ?? DEFAULT_LIMIT,
    );
    console.log("=== SCAR ===");
    console.log(`analogies=${result.analogies}`);
    console.log(`Recall@5=${result.recallAt5.toFixed(3)}`);
    console.log(`cross-domain bridge hit rate=${result.bridgeHitRate.toFixed(3)}`);
  } finally {
    fixture.close();
  }
}

/**
 * Download and optionally evaluate BEIR SciFact.
 * Omitting --limit scores all 300 held-out test claims.
 */
async function runSciFact(options: CliOptions): Promise<void> {
  const dir = await ensureSciFactDataset(options.input);
  console.log(`SciFact dataset: ${dir}`);
  if (options.downloadOnly) {
    return;
  }
  const docs = parseSciFactCorpus(readText(join(dir, "corpus.jsonl")));
  const queries = parseSciFactQueries(readText(join(dir, "queries.jsonl")));
  const qrels = parseSciFactQrels(readText(join(dir, "qrels", "test.tsv")));
  const fixture = await openTempBrain();
  try {
    console.error(`SciFact ingesting ${docs.length} abstracts`);
    await ingestSciFact(fixture.brain, docs);
    const limit = options.limit ?? Number.POSITIVE_INFINITY;
    const result = await evaluateSciFact(
      fixture.brain,
      queries,
      qrels,
      limit,
    );
    console.log("=== SciFact ===");
    console.log(`corpus=${result.corpusSize}`);
    console.log(`queries=${result.queries}`);
    console.log(`Recall@5=${result.recallAt5.toFixed(3)}`);
    console.log(`Recall@10=${result.recallAt10.toFixed(3)}`);
    console.log(`MRR=${result.mrr.toFixed(3)}`);
    console.log(`nDCG@10=${result.ndcgAt10.toFixed(3)}`);
    console.log(`median latency ms=${result.medianLatencyMs.toFixed(2)}`);
    console.log(
      "SciFact Recall@K is Any-Relevant Hit@K (1 if any judged abstract is in the top-K).",
    );
    console.log(
      "nDCG@10 uses linear gain matching pytrec_eval ndcg_cut, comparable to BEIR BM25 nDCG@10 = 0.665–0.679.",
    );
  } finally {
    fixture.close();
  }
}

/**
 * Download and optionally evaluate LongMemEval-S.
 */
async function runLongMemEval(options: CliOptions): Promise<void> {
  const path = await ensureLongMemEvalDataset(options.input);
  console.log(`LongMemEval-S dataset: ${path}`);
  if (options.downloadOnly) {
    return;
  }
  const records = parseLongMemEval(readText(path));
  const result = await evaluateLongMemEval(
    async () => openTempBrain(),
    records,
    options.limit ?? DEFAULT_LIMIT,
  );
  console.log("=== LongMemEval-S ===");
  console.log(`questions=${result.questions}`);
  console.log(`Recall@5=${result.recallAt5.toFixed(3)}`);
  console.log(
    `knowledge-update Recall@5=${result.knowledgeUpdateRecallAt5.toFixed(3)}`,
  );
  console.log(`abstention accuracy=${result.abstentionAccuracy.toFixed(3)}`);
  console.log(`median latency ms=${result.medianLatencyMs.toFixed(2)}`);
}

/**
 * Download and optionally evaluate LoCoMo pure retrieval.
 * Omitting --limit scores all 10 conversations.
 */
async function runLocomo(options: CliOptions): Promise<void> {
  const path = await ensureLocomoDataset(options.input);
  console.log(`LoCoMo dataset: ${path}`);
  if (options.downloadOnly) {
    return;
  }
  const conversations = parseLocomoDataset(readText(path));
  const conversationLimit = options.limit ?? Number.POSITIVE_INFINITY;
  const result = await evaluateLocomo(
    async () => openTempBrain(),
    conversations,
    conversationLimit,
  );
  console.log("=== LoCoMo pure retrieval ===");
  console.log(
    "This measures retrieval only (zero LLM calls). It is not comparable to Mem0 / Mnemosyne / Zep end-to-end LLM QA judge scores.",
  );
  console.log(
    "Each conversation is isolated in its own SQLite database. Dialogue turns are stored; QA answers are never ingested.",
  );
  console.log(
    "Recall@K = All-Evidence Recall@K = fraction of required evidence dia_ids found in the top-K.",
  );
  console.log(
    "Any-Evidence Hit@K = 1 if at least one required evidence dia_id appears in the top-K.",
  );
  console.log(`conversations=${result.conversations}`);
  console.log(`turns_ingested=${result.turnsIngested}`);
  printLocomoBlock(
    "overall non-adversarial (categories 1-4)",
    result.overallNonAdversarial,
  );
  for (const category of [1, 2, 3, 4, 5]) {
    const name = LOCOMO_CATEGORY_NAMES[category] ?? `Category ${category}`;
    printLocomoBlock(`category ${category} (${name})`, result.byCategory[category]!);
  }
}

/**
 * Print one LoCoMo metric block.
 */
function printLocomoBlock(label: string, block: LocomoMetricBlock): void {
  console.log(`--- ${label} ---`);
  console.log(`questions=${block.questions}`);
  console.log(`Recall@5=${block.recallAt5.toFixed(3)}`);
  console.log(`Recall@10=${block.recallAt10.toFixed(3)}`);
  console.log(`Recall@20=${block.recallAt20.toFixed(3)}`);
  console.log(`Any-Evidence Hit@5=${block.anyEvidenceHitAt5.toFixed(3)}`);
  console.log(`Any-Evidence Hit@10=${block.anyEvidenceHitAt10.toFixed(3)}`);
  console.log(`Any-Evidence Hit@20=${block.anyEvidenceHitAt20.toFixed(3)}`);
  console.log(`MRR=${block.mrr.toFixed(3)}`);
  console.log(`median latency ms=${block.medianLatencyMs.toFixed(2)}`);
}

/**
 * Open a throwaway SQLite PocketBrain database.
 */
async function openTempBrain(): Promise<{
  brain: PocketBrain;
  close: () => void;
}> {
  const dir = mkdtempSync(join(tmpdir(), "pocketbrain-ext-"));
  const brain = await PocketBrain.open({
    database: { url: `file:${join(dir, "brain.db")}` },
    weights: { ...DEFAULT_CONFIG.weights },
    recall: { ...DEFAULT_CONFIG.recall },
    save: { min_content_chars: 0, max_tags: 5 },
  });
  return {
    brain,
    close: () => {
      brain.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Parse CLI flags.
 */
function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    dataset: "all",
    downloadOnly: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dataset") {
      const value = argv[index + 1];
      if (
        value !== "scar" &&
        value !== "scifact" &&
        value !== "longmemeval" &&
        value !== "locomo" &&
        value !== "all"
      ) {
        throw new Error("--dataset must be scar|scifact|longmemeval|locomo|all");
      }
      options.dataset = value;
      index += 1;
    } else if (arg === "--limit") {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error("--limit must be a positive integer");
      }
      options.limit = value;
      index += 1;
    } else if (arg === "--download-only") {
      options.downloadOnly = true;
    } else if (arg === "--input") {
      const value = argv[index + 1];
      if (!value) {
        throw new Error("--input requires a local path");
      }
      options.input = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

/**
 * Print CLI usage.
 */
function printHelp(): void {
  console.log(`Usage: npm run bench:external -- --dataset scar|scifact|longmemeval|locomo|all [--limit N] [--download-only] [--input <path>]`);
  console.log("SciFact and LoCoMo score the full dataset when --limit is omitted.");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
