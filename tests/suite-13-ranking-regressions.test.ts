import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig, parseConfig } from "../src/config.js";
import { toFtsMatchQuery } from "../src/fts.js";
import {
  blendedScore,
  bm25Relevance,
} from "../src/ranking.js";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 13 — Retrieval ranking regressions", () => {
  let fixture: BrainFixture | undefined;
  let tempDir: string | undefined;
  const envSnapshot = { ...process.env };

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
    process.env = { ...envSnapshot };
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  it("does not let stopword-matched previously visited rows hijack a relevant hit", async () => {
    fixture = await createBrainFixture();
    const relevantId = await saveMemory(fixture.brain, {
      title: "Mitochondrial ATP synthase",
      content:
        "ATP synthase uses a proton gradient across the mitochondrial membrane to make ATP.",
      kind: "concept",
      domain: "biology",
    });

    const distractorIds: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      distractorIds.push(
        await saveMemory(fixture.brain, {
          title: `Office LAN note ${index}`,
          content: `The office LAN note ${index} is about printers, badges, and the coffee machine.`,
          kind: "note",
          domain: "facilities",
        }),
      );
    }

    for (let session = 0; session < 5; session += 1) {
      await fixture.brain.recall({
        query: "the office LAN and the coffee machine",
        session_id: `hijack-visit-${session}`,
      });
    }

    const recalled = await fixture.brain.recall({
      query: "How does the mitochondrial ATP synthase make ATP in the membrane?",
      session_id: "hijack-relevant",
      top_k: 5,
    });
    const ids = recalled.memories.map((memory) => memory.id);
    expect(ids[0]).toBe(relevantId);
    expect(ids).toContain(relevantId);
    for (const distractorId of distractorIds) {
      const distractorRank = ids.indexOf(distractorId);
      if (distractorRank !== -1) {
        expect(distractorRank).toBeGreaterThan(0);
      }
    }
  });

  it("matches morphological variants through Porter stemming", async () => {
    fixture = await createBrainFixture();
    const networkId = await saveMemory(fixture.brain, {
      title: "network topology",
      content: "A network connects nodes through routed links.",
      kind: "concept",
      domain: "distributed_systems",
    });
    const inhibitId = await saveMemory(fixture.brain, {
      title: "kinase inhibition",
      content: "This compound inhibits the kinase cascade in the assay.",
      kind: "concept",
      domain: "biology",
    });

    const networks = await fixture.brain.recall({
      query: "networks",
      session_id: "stem-networks",
    });
    expect(networks.memories.some((memory) => memory.id === networkId)).toBe(true);

    const network = await fixture.brain.recall({
      query: "network",
      session_id: "stem-network",
    });
    expect(network.memories.some((memory) => memory.id === networkId)).toBe(true);

    const inhibits = await fixture.brain.recall({
      query: "inhibits",
      session_id: "stem-inhibits",
    });
    expect(inhibits.memories.some((memory) => memory.id === inhibitId)).toBe(true);

    const inhibition = await fixture.brain.recall({
      query: "inhibition",
      session_id: "stem-inhibition",
    });
    expect(inhibition.memories.some((memory) => memory.id === inhibitId)).toBe(true);
  });

  it("ranks a cross-domain bridge inside the top 5 immediately after its seed", async () => {
    fixture = await createBrainFixture();
    const seedId = await saveMemory(fixture.brain, {
      title: "Hawkes process",
      content: "A Hawkes process is a self-exciting point process with a decay kernel.",
      kind: "concept",
      domain: "stochastic_processes",
    });
    const analogId = await saveMemory(fixture.brain, {
      title: "epidemic contagion",
      content: "SIR contagion spreads when infectious contacts excite later infections.",
      kind: "concept",
      domain: "epidemiology",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "bridge-link",
      memory_id: seedId,
      edges: [{ target_id: analogId, relation: "analogous_to" }],
    });

    for (let index = 0; index < 8; index += 1) {
      await saveMemory(fixture.brain, {
        title: `Hawkes distractor ${index}`,
        content: `Hawkes process mention ${index} in an unrelated lab notebook about scheduling.`,
        kind: "note",
        domain: "notebook",
      });
    }

    const recalled = await fixture.brain.recall({
      query: "Hawkes process",
      session_id: "bridge-rank",
      cross_domain: true,
      top_k: 10,
    });
    const ids = recalled.memories.map((memory) => memory.id);
    const seedRank = ids.indexOf(seedId);
    const analogRank = ids.indexOf(analogId);
    expect(seedRank).toBeGreaterThanOrEqual(0);
    expect(analogRank).toBeGreaterThanOrEqual(0);
    expect(analogRank).toBeLessThan(5);
    expect(analogRank).toBe(seedRank + 1);
  });

  it("loads recall.strength_boost and recall.candidate_limit from pocketbrain.config.json", () => {
    const loaded = loadConfig(process.cwd());
    expect(loaded.recall.top_k).toBe(10);
    expect(loaded.recall.strength_boost).toBe(0.25);
    expect(loaded.recall.candidate_limit).toBe(100);
  });

  it("validates recall.strength_boost and recall.candidate_limit", () => {
    const parsed = parseConfig({
      recall: { top_k: 7, strength_boost: 0.4, candidate_limit: 40 },
    });
    expect(parsed.recall.top_k).toBe(7);
    expect(parsed.recall.strength_boost).toBe(0.4);
    expect(parsed.recall.candidate_limit).toBe(40);

    expect(() =>
      parseConfig({
        recall: { strength_boost: -0.1 },
      }),
    ).toThrow(/strength_boost/);
    expect(() =>
      parseConfig({
        recall: { candidate_limit: 0 },
      }),
    ).toThrow(/candidate_limit/);
    expect(() =>
      parseConfig({
        recall: { candidate_limit: 12.5 },
      }),
    ).toThrow(/candidate_limit/);
  });

  it("falls back to original tokens when a query is only stopwords", () => {
    expect(toFtsMatchQuery("the a of")).toBe('"the" OR "a" OR "of"');
    expect(toFtsMatchQuery("The ATP synthase and the membrane")).toBe(
      '"atp" OR "synthase" OR "membrane"',
    );
  });

  it("lets a highly relevant zero-strength hit beat a barely relevant visited hit", () => {
    const boost = 0.25;
    const relevant = blendedScore(bm25Relevance(-10), 0, boost);
    const visitedWeak = blendedScore(bm25Relevance(-1), 0.693, boost);
    expect(relevant).toBeGreaterThan(visitedWeak);
  });

  it("reads custom recall knobs from an alternate config file", async () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-recall-knobs-"));
    const configPath = join(tempDir, "custom.config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        database: { url: `file:${join(tempDir, "custom.db")}` },
        recall: { top_k: 3, strength_boost: 0.5, candidate_limit: 12 },
      }),
    );
    process.env.POCKETBRAIN_CONFIG_PATH = configPath;
    const loaded = loadConfig(tempDir);
    expect(loaded.recall.top_k).toBe(3);
    expect(loaded.recall.strength_boost).toBe(0.5);
    expect(loaded.recall.candidate_limit).toBe(12);
  });
});
