import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PocketBrain } from "../src/brain.js";
import { DEFAULT_CONFIG } from "../src/config.js";
import type { CitationInput, PocketBrainConfig, SaveMemoryInput } from "../src/types.js";

/** Temporary PocketBrain fixture backed by a real SQLite file. */
export interface BrainFixture {
  brain: PocketBrain;
  dbPath: string;
  dbUrl: string;
  dir: string;
  close: () => void;
}

/**
 * Create an isolated PocketBrain instance on a temp SQLite file.
 *
 * @param overrides - Optional config overrides.
 * @returns Fixture with cleanup.
 */
export async function createBrainFixture(
  overrides?: Partial<PocketBrainConfig> & {
    weights?: PocketBrainConfig["weights"];
    recall?: PocketBrainConfig["recall"];
    save?: Partial<PocketBrainConfig["save"]>;
  },
): Promise<BrainFixture> {
  const dir = mkdtempSync(join(tmpdir(), "pocketbrain-"));
  const dbPath = join(dir, "brain.db");
  const dbUrl = `file:${dbPath}`;
  const config: PocketBrainConfig = {
    database: { url: dbUrl, ...(overrides?.database ?? {}) },
    weights: overrides?.weights ?? { ...DEFAULT_CONFIG.weights },
    recall: overrides?.recall ?? { ...DEFAULT_CONFIG.recall },
    save: {
      min_content_chars: overrides?.save?.min_content_chars ?? 0,
      max_tags: overrides?.save?.max_tags ?? DEFAULT_CONFIG.save.max_tags,
    },
  };
  const brain = await PocketBrain.open(config);
  return {
    brain,
    dbPath,
    dbUrl,
    dir,
    close: () => {
      brain.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Save a memory with sensible defaults for tests.
 *
 * @param brain - Open PocketBrain.
 * @param input - Partial save payload; title, content, and kind are required.
 * @returns Saved memory id.
 */
export async function saveMemory(
  brain: PocketBrain,
  input: SaveMemoryInput,
): Promise<string> {
  const result = await brain.save(input);
  return result.memory.id;
}

/**
 * Build an authoritative https citation for tests that need verified confidence.
 *
 * @param slug - Unique path fragment.
 * @returns Citation payload with an https source_url.
 */
export function webCitation(slug: string): CitationInput {
  return {
    source_type: "web",
    source_url: `https://example.com/pocketbrain/${slug}`,
    source_title: slug,
  };
}

/**
 * Recall repeatedly with distinct session ids to raise visit_count.
 *
 * @param brain - Open PocketBrain.
 * @param query - Recall query.
 * @param times - Number of distinct sessions.
 * @param prefix - Session id prefix.
 */
export async function visitTimes(
  brain: PocketBrain,
  query: string,
  times: number,
  prefix: string,
): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await brain.recall({ query, session_id: `${prefix}-${index}` });
  }
}
