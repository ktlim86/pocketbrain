import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PocketBrain } from "../../src/brain.js";
import type { EdgeRelation, MemoryKind, SaveMemoryInput } from "../../src/types.js";

/** One memory row in the real-world corpus fixture. */
export interface CorpusMemory {
  id: string;
  title: string;
  content: string;
  summary: string;
  kind: MemoryKind;
  domain: string;
  scope: string;
  status: "active" | "superseded" | "archived" | "candidate";
  confidence: "unverified" | "verified" | "refuted";
  pinned: boolean;
}

/** One edge row in the real-world corpus fixture. */
export interface CorpusEdge {
  source_id: string;
  target_id: string;
  relation: EdgeRelation;
  weight: number;
  note: string;
}

/** Parsed real-world corpus fixture. */
export interface RealWorldCorpus {
  version: number;
  description: string;
  domains: string[];
  memories: CorpusMemory[];
  edges: CorpusEdge[];
  preference_chain: string[];
  myths: Array<{ id: string; visit_count: number }>;
}

/** Result of seeding the corpus into PocketBrain. */
export interface LoadedCorpus {
  corpus: RealWorldCorpus;
  memoryCount: number;
  edgeCount: number;
}

const FIXTURE_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  "real-world-corpus.json",
);

/**
 * Read the committed real-world corpus fixture from disk.
 *
 * @returns Parsed corpus JSON.
 */
export function readRealWorldCorpus(): RealWorldCorpus {
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as RealWorldCorpus;
}

/**
 * Seed the full real-world corpus into an open PocketBrain database.
 * Preference versions are saved in chain order so v1/v2 become superseded.
 * Myths are visited to the fixture visit_count and then marked refuted.
 *
 * @param brain - Open PocketBrain instance.
 * @returns Loaded corpus metadata.
 */
export async function loadRealWorldCorpus(brain: PocketBrain): Promise<LoadedCorpus> {
  const corpus = readRealWorldCorpus();
  const chain = new Set(corpus.preference_chain);
  const mythIds = new Set(corpus.myths.map((myth) => myth.id));

  for (const memory of corpus.memories) {
    if (chain.has(memory.id) || mythIds.has(memory.id)) {
      continue;
    }
    await brain.save(toSaveInput(memory));
  }

  for (let index = 0; index < corpus.preference_chain.length; index += 1) {
    const id = corpus.preference_chain[index];
    const memory = corpus.memories.find((item) => item.id === id);
    if (!memory) {
      throw new Error(`Preference chain id ${id} is missing from the corpus.`);
    }
    const supersedesId = index === 0 ? undefined : corpus.preference_chain[index - 1];
    await brain.save({
      ...toSaveInput(memory),
      supersedes_id: supersedesId,
    });
  }

  for (const myth of corpus.myths) {
    const memory = corpus.memories.find((item) => item.id === myth.id);
    if (!memory) {
      throw new Error(`Myth id ${myth.id} is missing from the corpus.`);
    }
    await brain.save(toSaveInput(memory));
    for (let visit = 0; visit < myth.visit_count; visit += 1) {
      await brain.recall({
        query: memory.title,
        session_id: `${myth.id}-visit-${visit}`,
        include_refuted: true,
      });
    }
    await brain.digest({
      session_id: `${myth.id}-refute`,
      memory_id: myth.id,
      summary: `Refuted after verification: ${memory.title}`,
      confidence: "refuted",
    });
  }

  for (const edge of corpus.edges) {
    await brain.link({
      memory_id: edge.source_id,
      edges: [
        {
          target_id: edge.target_id,
          relation: edge.relation,
          weight: edge.weight,
          note: edge.note,
        },
      ],
    });
    // v1 loaded edges through brain_digest, which incremented digested_count.
    // Keep that strength signal so suite 11 ranking stays reproducible.
    await brain.digest({
      session_id: `corpus-edge-${edge.source_id}-${edge.target_id}`,
      memory_id: edge.source_id,
    });
  }

  return {
    corpus,
    memoryCount: corpus.memories.length,
    edgeCount: corpus.edges.length,
  };
}

/**
 * Convert a fixture memory into a brain_save payload.
 *
 * @param memory - Corpus memory row.
 * @returns Save input with a stable id.
 */
function toSaveInput(memory: CorpusMemory): SaveMemoryInput {
  return {
    id: memory.id,
    title: memory.title,
    content: memory.content,
    summary: memory.summary,
    kind: memory.kind,
    domain: memory.domain,
    scope: memory.scope,
    status: memory.status,
    confidence: memory.confidence,
    pinned: memory.pinned,
    citations:
      memory.confidence === "verified"
        ? [
            {
              source_type: "web",
              source_url: `https://example.com/pocketbrain-corpus/${memory.id}`,
              source_title: memory.title,
            },
          ]
        : undefined,
  };
}
