#!/usr/bin/env node
/**
 * Opt-in external benchmark runner for SCAR, BEIR SciFact, and LongMemEval-S.
 * Datasets are downloaded into a gitignored cache and never committed.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PocketBrain } from "../src/brain.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import {
  ensureLongMemEvalDataset,
  ensureScarDataset,
  ensureSciFactDataset,
  readText,
} from "../tests/external-benchmarks/download.js";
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

type DatasetName = "scar" | "scifact" | "longmemeval" | "all";

interface CliOptions {
  dataset: DatasetName;
  limit: number;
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
    const result = await evaluateScar(fixture.brain, records, options.limit);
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
    await ingestSciFact(fixture.brain, docs);
    const result = await evaluateSciFact(
      fixture.brain,
      queries,
      qrels,
      options.limit,
    );
    console.log("=== SciFact ===");
    console.log(`queries=${result.queries}`);
    console.log(`Recall@5=${result.recallAt5.toFixed(3)}`);
    console.log(`Recall@10=${result.recallAt10.toFixed(3)}`);
    console.log(`MRR=${result.mrr.toFixed(3)}`);
    console.log(`median latency ms=${result.medianLatencyMs.toFixed(2)}`);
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
    options.limit,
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
    limit: DEFAULT_LIMIT,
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
        value !== "all"
      ) {
        throw new Error("--dataset must be scar|scifact|longmemeval|all");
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
  console.log(`Usage: npm run bench:external -- --dataset scar|scifact|longmemeval|all [--limit 100] [--download-only] [--input <path>]`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
});
