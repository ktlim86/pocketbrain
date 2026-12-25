import { describe, expect, it } from "vitest";
import { createBrainFixture } from "./helpers.js";
import {
  evaluateLongMemEval,
  ingestLongMemRecord,
  parseLongMemEval,
  selectLongMemQuestions,
} from "./external-benchmarks/longmemeval.js";
import { median, recallAtK, reciprocalRank } from "./external-benchmarks/metrics.js";
import {
  evaluateScar,
  ingestScar,
  parseScarDataset,
  scarSystemId,
} from "./external-benchmarks/scar.js";
import {
  evaluateSciFact,
  ingestSciFact,
  parseSciFactCorpus,
  parseSciFactQrels,
  parseSciFactQueries,
  sciFactMemoryId,
} from "./external-benchmarks/scifact.js";

const SCAR_JSONL = `
{"id":1,"lang":"en","system_a":"biological clock","system_b":"clock","mappings":[["changes","pointer"],["state","time"]],"system_a_domain":"Biology","system_b_domain":"Engineering","system_a_background":"A biological clock keeps circadian time inside a cell.","system_b_background":"A clock uses a pointer to display time.","Explanation":["Both systems track changing state over time."]}
{"id":2,"lang":"en","system_a":"cell","system_b":"factory","mappings":[["nucleus","headquarters"]],"system_a_domain":"Biology","system_b_domain":"Engineering","system_a_background":"A cell is the basic unit of life.","system_b_background":"A factory manufactures goods.","Explanation":["The nucleus corresponds to headquarters."]}
`.trim();

const SCIFACT_CORPUS = `
{"_id":"d1","title":"Aspirin and headache","text":"Aspirin reduces headache pain in adult patients."}
{"_id":"d2","title":"Unrelated optics","text":"A lens focuses light onto a sensor."}
`.trim();

const SCIFACT_QUERIES = `
{"_id":"q1","text":"Aspirin reduces headache pain"}
{"_id":"q2","text":"lens focuses light"}
`.trim();

const SCIFACT_QRELS = `
query-id	corpus-id	score
q1	d1	1
q2	d2	1
`.trim();

const LONGMEM = JSON.stringify([
  {
    question_id: "q_retrieve",
    question_type: "single-session-user",
    question: "What city did I move to?",
    answer: "Lisbon",
    haystack_session_ids: ["s1", "s2"],
    haystack_sessions: [
      [
        {
          role: "user",
          content: "I just moved to Lisbon for a new job.",
          has_answer: true,
        },
      ],
      [{ role: "user", content: "Recommend a pasta recipe.", has_answer: false }],
    ],
    answer_session_ids: ["s1"],
  },
  {
    question_id: "q_update",
    question_type: "knowledge-update",
    question: "Where do I live now?",
    answer: "Porto",
    haystack_session_ids: ["s3"],
    haystack_sessions: [
      [
        {
          role: "user",
          content: "I used to live in Lisbon but I now live in Porto.",
          has_answer: true,
        },
      ],
    ],
    answer_session_ids: ["s3"],
  },
  {
    question_id: "q_abs",
    question_type: "single-session-user",
    question: "What is my passport number?",
    answer: "unknown",
    haystack_session_ids: ["s4"],
    haystack_sessions: [
      [{ role: "user", content: "I like hiking on weekends.", has_answer: false }],
    ],
    answer_session_ids: [],
  },
]);

describe("Suite 12 — External benchmark parsers (offline)", () => {
  it("parses SCAR JSONL and scores a synthetic analogy pair", async () => {
    const records = parseScarDataset(SCAR_JSONL);
    expect(records).toHaveLength(2);
    expect(records[0]?.system_a).toBe("biological clock");
    expect(records[0]?.mappings[0]).toEqual(["changes", "pointer"]);

    const fixture = await createBrainFixture();
    try {
      await ingestScar(fixture.brain, records);
      const stored = await fixture.brain.getMemory(scarSystemId(1, "b"));
      expect(stored?.title).toBe("clock");
      const result = await evaluateScar(fixture.brain, records, 2);
      expect(result.analogies).toBe(2);
      expect(result.bridgeHitRate).toBeGreaterThan(0);
    } finally {
      fixture.close();
    }
  });

  it("parses BEIR SciFact files and retrieves the judged abstract", async () => {
    const docs = parseSciFactCorpus(SCIFACT_CORPUS);
    const queries = parseSciFactQueries(SCIFACT_QUERIES);
    const qrels = parseSciFactQrels(SCIFACT_QRELS);
    expect(docs).toHaveLength(2);
    expect(queries[0]?.text).toContain("Aspirin");
    expect(qrels.get("q1")?.get("d1")).toBe(1);

    const fixture = await createBrainFixture();
    try {
      await ingestSciFact(fixture.brain, docs);
      const stored = await fixture.brain.getMemory(sciFactMemoryId("d1"));
      expect(stored?.content).toContain("Aspirin");
      const result = await evaluateSciFact(fixture.brain, queries, qrels, 2);
      expect(result.queries).toBe(2);
      expect(result.recallAt5).toBe(1);
      expect(result.recallAt10).toBe(1);
      expect(result.mrr).toBeGreaterThan(0);
      expect(result.ndcgAt10).toBeGreaterThan(0);
    } finally {
      fixture.close();
    }
  });

  it("parses LongMemEval-S records and scores retrieval, update, and abstention", async () => {
    const records = parseLongMemEval(LONGMEM);
    expect(records).toHaveLength(3);
    expect(selectLongMemQuestions(records, 10)).toHaveLength(3);

    const fixture = await createBrainFixture();
    try {
      await ingestLongMemRecord(fixture.brain, records[0]!);
      const recalled = await fixture.brain.recall({
        query: "What city did I move to?",
        session_id: "lme-offline",
      });
      expect(recalled.memories.some((memory) => memory.scope === "session:s1")).toBe(
        true,
      );
    } finally {
      fixture.close();
    }

    const result = await evaluateLongMemEval(
      async () => {
        const next = await createBrainFixture();
        return { brain: next.brain, close: next.close };
      },
      records,
      3,
    );
    expect(result.questions).toBe(3);
    expect(result.recallAt5).toBeGreaterThan(0);
    expect(result.abstentionAccuracy).toBe(1);
  });

  it("computes ranking metrics without network access", () => {
    expect(recallAtK(["a", "b", "c"], ["c"], 2)).toBe(0);
    expect(recallAtK(["a", "b", "c"], ["c"], 3)).toBe(1);
    expect(reciprocalRank(["a", "b"], ["b"])).toBe(0.5);
    expect(median([3, 1, 2])).toBe(2);
  });
});
