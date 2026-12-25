import { afterEach, describe, expect, it } from "vitest";
import { loadRealWorldCorpus, readRealWorldCorpus } from "./fixtures/load-real-world-corpus.js";
import { createBrainFixture, type BrainFixture } from "./helpers.js";

const RECALL_QUERIES: Array<{ query: string; relevant: string[] }> = [
  { query: "Singular Value Decomposition matrix", relevant: ["svd"] },
  { query: "Hawkes process exponential decay kernel", relevant: ["hawkes_process"] },
  { query: "limit order book microstructure", relevant: ["limit_order_book"] },
  { query: "order-flow clustering flash crashes", relevant: ["order_flow_clustering"] },
  { query: "Kelly criterion position sizing", relevant: ["kelly_criterion"] },
  { query: "transformer self-attention", relevant: ["transformer_attention"] },
  { query: "Low-Rank Adaptation LoRA", relevant: ["lora"] },
  { query: "KV cache compression", relevant: ["kv_cache"] },
  { query: "Azure Security Policy deny-by-default", relevant: ["azure_security_policy"] },
  { query: "adaptive immune memory T-cells", relevant: ["immune_memory"] },
  { query: "Raft consensus leader election", relevant: ["raft_consensus"] },
  { query: "write-ahead logging WAL", relevant: ["write_ahead_logging"] },
  { query: "prospect theory loss aversion", relevant: ["prospect_theory"] },
  { query: "Goodhart law measure target", relevant: ["goodharts_law"] },
  { query: "Swiss cheese model accidents", relevant: ["swiss_cheese"] },
  { query: "Ising model phase transition", relevant: ["ising_model"] },
  { query: "zero-trust networking", relevant: ["zero_trust"] },
  { query: "retrieval augmented generation RAG", relevant: ["rag"] },
];

const CROSS_DOMAIN_CASES: Array<{
  name: string;
  query: string;
  mustInclude: string[];
}> = [
  {
    name: "Hawkes ↔ order-flow ↔ epidemiology",
    query: "Hawkes process",
    mustInclude: ["hawkes_process", "self_exciting_cascade", "order_flow_clustering", "sir_contagion"],
  },
  {
    name: "SVD ↔ LoRA",
    query: "Singular Value Decomposition",
    mustInclude: ["svd", "low_rank_compression", "lora"],
  },
  {
    name: "Azure Policy ↔ Data Governance",
    query: "Azure Security Policy",
    mustInclude: ["azure_security_policy", "policy_as_code_guardrail", "data_governance"],
  },
  {
    name: "Immune Memory ↔ Zero-Trust",
    query: "adaptive immune memory",
    mustInclude: ["immune_memory", "anomaly_memory_defense", "zero_trust"],
  },
  {
    name: "Noise-Canceling ↔ Delta-Neutral Hedging",
    query: "Noise-Canceling Headphones",
    mustInclude: ["noise_canceling", "opposing_wave_cancellation", "delta_neutral_hedging"],
  },
  {
    name: "Swiss Cheese ↔ Circuit Breakers",
    query: "Swiss cheese model",
    mustInclude: ["swiss_cheese", "layered_failure_defense", "circuit_breakers"],
  },
  {
    name: "Ising Model ↔ Volatility Regimes",
    query: "Ising model",
    mustInclude: ["ising_model", "critical_threshold_tipping_point", "volatility_regime"],
  },
  {
    name: "Mise en Place ↔ KV Cache",
    query: "Mise en Place",
    mustInclude: ["mise_en_place", "upfront_prep_latency_reduction", "kv_cache"],
  },
  {
    name: "Game Boy mashup",
    query: "pocket calculator",
    mustInclude: ["pocket_calculator", "low_power_portable_lcd", "handheld_games"],
  },
  {
    name: "2007 iPhone mashup",
    query: "mobile phone",
    mustInclude: ["mobile_phone", "direct_manipulation_pocket_computer", "multi_touch", "mobile_internet"],
  },
  {
    name: "Smart Glasses mashup",
    query: "eyewear",
    mustInclude: ["eyewear", "hands_free_contextual_overlay", "aviation_hud", "voice_ai"],
  },
];

const NEGATIVE_CONTROLS: Array<{ query: string; forbidden: string[] }> = [
  { query: "Maillard reaction browning amino acids", forbidden: ["raft_consensus", "btree_lsm"] },
  { query: "Circadian rhythms endogenous oscillator", forbidden: ["btree_lsm", "raft_consensus"] },
  { query: "Sourdough fermentation cultures", forbidden: ["raft_consensus", "azure_security_policy"] },
  { query: "Musical counterpoint polyphony", forbidden: ["kalman_filter", "kelly_criterion"] },
];

const PARAPHRASE_QUERIES: Array<{ query: string; relevant: string }> = [
  { query: "factor a tall table of numbers into orthogonal pieces", relevant: "svd" },
  { query: "events that make later events more likely then fade", relevant: "hawkes_process" },
  { query: "adapter that trains two skinny matrices instead of the full weight", relevant: "lora" },
  { query: "kitchen habit of chopping everything before tickets arrive", relevant: "mise_en_place" },
  { query: "never trust a packet just because it is on the office LAN", relevant: "zero_trust" },
  { query: "second price sealed bid makes honesty rational", relevant: "vickrey_auctions" },
];

describe("Suite 11 — Real-corpus benchmark", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("loads ~95 memories across 12 bold domains with overlapping terminology", async () => {
    const corpus = readRealWorldCorpus();
    expect(corpus.memories.length).toBeGreaterThanOrEqual(85);
    expect(corpus.memories.length).toBeLessThanOrEqual(95);
    const boldDomains = new Set([
      "linear_algebra",
      "stochastic_processes",
      "algorithmic_trading",
      "llm",
      "cloud_security",
      "biology",
      "distributed_systems",
      "game_theory",
      "aviation_safety",
      "consumer_electronics",
      "urban_planning",
      "culinary",
    ]);
    for (const domain of boldDomains) {
      expect(corpus.memories.some((memory) => memory.domain === domain)).toBe(true);
    }
    const blob = corpus.memories.map((memory) => `${memory.title} ${memory.content}`).join(" ").toLowerCase();
    for (const token of ["model", "decay", "matrix", "policy", "signal", "cascade", "memory", "network"]) {
      expect(blob.includes(token), `expected overlapping term ${token}`).toBe(true);
    }
  });

  it("scores Recall@5 and MRR on noisy multi-domain queries", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    let hitsAt5 = 0;
    let reciprocalSum = 0;
    const rows: string[] = [];

    for (const [index, item] of RECALL_QUERIES.entries()) {
      const recalled = await fixture.brain.recall({
        query: item.query,
        session_id: `bench-recall-${index}`,
        top_k: 10,
      });
      const ids = recalled.memories.map((memory) => memory.id);
      const rank = firstRelevantRank(ids, item.relevant);
      const hit = rank !== null && rank <= 5;
      if (hit) {
        hitsAt5 += 1;
      }
      reciprocalSum += rank === null ? 0 : 1 / rank;
      rows.push(
        `${hit ? "HIT " : "MISS"} rank=${rank ?? "∞"} q="${item.query}" top=${ids.slice(0, 5).join(",")}`,
      );
    }

    const recallAt5 = hitsAt5 / RECALL_QUERIES.length;
    const mrr = reciprocalSum / RECALL_QUERIES.length;
    console.log("=== Suite 11 Recall@5 / MRR ===");
    for (const row of rows) {
      console.log(row);
    }
    console.log(`Recall@5=${recallAt5.toFixed(3)} MRR=${mrr.toFixed(3)} n=${RECALL_QUERIES.length}`);

    expect(RECALL_QUERIES.length).toBeGreaterThanOrEqual(15);
    expect(recallAt5).toBeGreaterThanOrEqual(0.85);
    expect(mrr).toBeGreaterThan(0.5);
  });

  it("lifts digested and applied concepts in rank amid distractors", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    const query = "decay kernel signal matrix model";
    const targetId = "hawkes_process";
    const before = await fixture.brain.recall({
      query,
      session_id: "lift-before",
      top_k: 20,
    });
    const beforeRank = rankOf(before.memories.map((memory) => memory.id), targetId);

    await fixture.brain.digest({
      mode: "digest",
      session_id: "lift-digest",
      memory_id: targetId,
      summary: "Hawkes decay kernel processed takeaway for cascade intensity.",
    });
    const afterDigest = await fixture.brain.recall({
      query,
      session_id: "lift-after-digest",
      top_k: 20,
    });
    const digestRank = rankOf(afterDigest.memories.map((memory) => memory.id), targetId);

    await fixture.brain.digest({
      mode: "apply",
      session_id: "lift-apply",
      memory_id: targetId,
      problem: "Model clustered order flow with a self-exciting decay kernel",
    });
    const afterApply = await fixture.brain.recall({
      query,
      session_id: "lift-after-apply",
      top_k: 20,
    });
    const applyRank = rankOf(afterApply.memories.map((memory) => memory.id), targetId);

    console.log(
      `=== Digestion/Application lift === before=${beforeRank} digest=${digestRank} apply=${applyRank}`,
    );
    expect(digestRank).not.toBeNull();
    expect(applyRank).not.toBeNull();
    if (beforeRank !== null && digestRank !== null) {
      expect(digestRank).toBeLessThanOrEqual(beforeRank);
    }
    if (digestRank !== null && applyRank !== null) {
      expect(applyRank).toBeLessThanOrEqual(digestRank);
    }
    expect(applyRank).toBe(1);
  });

  it("discovers bold cross-domain transfers and keeps negative controls clean", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    let discovered = 0;
    for (const [index, item] of CROSS_DOMAIN_CASES.entries()) {
      const recalled = await fixture.brain.recall({
        query: item.query,
        session_id: `xd-${index}`,
        cross_domain: true,
        top_k: 10,
      });
      const ids = new Set(recalled.memories.map((memory) => memory.id));
      const missing = item.mustInclude.filter((id) => !ids.has(id));
      console.log(
        `XD ${item.name}: ${missing.length === 0 ? "FOUND" : `MISSING ${missing.join(",")}`}`,
      );
      expect(missing, item.name).toEqual([]);
      discovered += 1;
    }

    let falsePositives = 0;
    for (const [index, item] of NEGATIVE_CONTROLS.entries()) {
      const recalled = await fixture.brain.recall({
        query: item.query,
        session_id: `neg-${index}`,
        cross_domain: true,
        top_k: 10,
      });
      const ids = recalled.memories.map((memory) => memory.id);
      const leaked = item.forbidden.filter((id) => ids.includes(id));
      if (leaked.length > 0) {
        falsePositives += leaked.length;
      }
      console.log(`NEG "${item.query}" leaked=${leaked.join(",") || "none"}`);
      expect(leaked).toEqual([]);
    }

    const precision = discovered / CROSS_DOMAIN_CASES.length;
    console.log(
      `Cross-domain precision=${precision.toFixed(3)} negative-control false positives=${falsePositives}`,
    );
    expect(precision).toBe(1);
    expect(falsePositives).toBe(0);
  });

  it("blocks refuted myths and superseded preferences with 0% leakage", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    const mythQueries = [
      "martingale doubling guarantees trading profit",
      "martingale doubling",
      "more parameters always prevent overfitting",
      "parameters prevent overfitting",
      "adding highway lanes always eliminates traffic",
      "highway lanes traffic",
    ];
    let mythLeaks = 0;
    for (const [index, query] of mythQueries.entries()) {
      const recalled = await fixture.brain.recall({
        query,
        session_id: `myth-${index}`,
        top_k: 10,
      });
      const leaked = recalled.memories.filter((memory) => memory.id.startsWith("myth_"));
      mythLeaks += leaked.length;
      expect(leaked).toEqual([]);
    }

    const preferenceQueries = [
      "Kim editor theme",
      "Kim prefers editor theme",
      "light editor theme compact sidebar",
      "dim editor theme 14px",
      "dark editor theme wide sidebar",
    ];
    let staleLeaks = 0;
    for (const [index, query] of preferenceQueries.entries()) {
      const recalled = await fixture.brain.recall({
        query,
        session_id: `pref-${index}`,
        scope: "user:kim",
        kind: "preference",
        top_k: 10,
      });
      const ids = recalled.memories.map((memory) => memory.id);
      if (ids.includes("kim_theme_v1") || ids.includes("kim_theme_v2")) {
        staleLeaks += 1;
      }
      expect(ids).not.toContain("kim_theme_v1");
      expect(ids).not.toContain("kim_theme_v2");
    }

    const current = await fixture.brain.recall({
      query: "Kim editor theme",
      session_id: "pref-current",
      scope: "user:kim",
      kind: "preference",
    });
    expect(current.memories.some((memory) => memory.id === "kim_theme_v3")).toBe(true);

    const verified = await fixture.brain.recall({
      query: "Hawkes process exponential decay",
      session_id: "verified-fact",
    });
    expect(verified.memories.some((memory) => memory.id === "hawkes_process")).toBe(true);

    const quant = await fixture.brain.recall({
      query: "quant agent terse numeric briefings",
      session_id: "pref-quant",
      scope: "agent:quant",
    });
    expect(quant.memories.some((memory) => memory.id === "quant_briefing")).toBe(true);

    console.log(`Myth leakage=${mythLeaks} stale preference leakage=${staleLeaks}`);
    expect(mythLeaks).toBe(0);
    expect(staleLeaks).toBe(0);
  });

  it("keeps median recall latency under 50ms on a 1000-row database", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    const corpusSize = readRealWorldCorpus().memories.length;
    for (let index = 0; index < 1000 - corpusSize; index += 1) {
      await fixture.brain.save({
        id: `synth_${index}`,
        title: `Synthetic distractor ${index}`,
        content: `Synthetic memory ${index} about model decay matrix policy signal cascade memory network shard ${index}.`,
        kind: "note",
        domain: `synthetic_${index % 12}`,
      });
    }

    const count = await fixture.brain.client.execute("SELECT COUNT(*) AS n FROM memories");
    expect(Number(count.rows[0]?.n)).toBe(1000);

    const queries = [
      "Hawkes process exponential decay kernel",
      "Singular Value Decomposition matrix",
      "Azure Security Policy deny-by-default",
      "Raft consensus leader election",
      "transformer self-attention",
      "Kelly criterion position sizing",
      "adaptive immune memory",
      "Swiss cheese model accidents",
    ];

    for (const [index, query] of queries.entries()) {
      await fixture.brain.recall({ query, session_id: `warm-${index}` });
    }

    const latencies: number[] = [];
    for (let round = 0; round < 5; round += 1) {
      for (const [index, query] of queries.entries()) {
        const started = performance.now();
        const recalled = await fixture.brain.recall({
          query,
          session_id: `lat-${round}-${index}`,
        });
        latencies.push(performance.now() - started);
        expect(recalled.memories.length).toBeGreaterThan(0);
      }
    }

    const p50 = percentile(latencies, 0.5);
    console.log(`=== Scale latency === n=1000 p50=${p50.toFixed(2)}ms samples=${latencies.length}`);
    expect(p50).toBeLessThan(50);

    const hawkes = await fixture.brain.recall({
      query: "Hawkes process exponential decay kernel",
      session_id: "scale-accuracy",
    });
    expect(hawkes.memories.some((memory) => memory.id === "hawkes_process")).toBe(true);
  });

  it("prints FTS5 paraphrase gaps for honest v1 diagnosis", async () => {
    fixture = await createBrainFixture();
    await loadRealWorldCorpus(fixture.brain);

    const gaps: string[] = [];
    const hits: string[] = [];
    for (const [index, item] of PARAPHRASE_QUERIES.entries()) {
      const recalled = await fixture.brain.recall({
        query: item.query,
        session_id: `para-${index}`,
        top_k: 10,
      });
      const ids = recalled.memories.map((memory) => memory.id);
      const rank = rankOf(ids, item.relevant);
      if (rank === null || rank > 5) {
        gaps.push(`GAP rank=${rank ?? "∞"} q="${item.query}" want=${item.relevant} top=${ids.slice(0, 5).join(",")}`);
      } else {
        hits.push(`HIT rank=${rank} q="${item.query}" want=${item.relevant}`);
      }
    }

    console.log("=== FTS5 paraphrase diagnosis ===");
    for (const row of hits) {
      console.log(row);
    }
    for (const row of gaps) {
      console.log(row);
    }
    console.log(
      `Paraphrase hits=${hits.length} gaps=${gaps.length} / ${PARAPHRASE_QUERIES.length}. Gaps indicate whether v2 embeddings are needed.`,
    );
    expect(PARAPHRASE_QUERIES.length).toBeGreaterThan(0);
  });
});

/**
 * Return the 1-based rank of the first relevant id, or null.
 */
function firstRelevantRank(ids: string[], relevant: string[]): number | null {
  for (let index = 0; index < ids.length; index += 1) {
    if (relevant.includes(ids[index] ?? "")) {
      return index + 1;
    }
  }
  return null;
}

/**
 * Return the 1-based rank of an id, or null.
 */
function rankOf(ids: string[], id: string): number | null {
  const index = ids.indexOf(id);
  return index === -1 ? null : index + 1;
}

/**
 * Compute a percentile from a list of latency samples.
 */
function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index] ?? 0;
}
