import { describe, expect, it } from "vitest";
import { createBrainFixture } from "./helpers.js";
import {
  evaluateLocomo,
  extractEvidenceDiaIds,
  groupLocomoQuestionsByCategory,
  ingestLocomoConversation,
  locomoTurnMemoryId,
  parseLocomoDataset,
  selectLocomoQuestions,
} from "./external-benchmarks/locomo.js";
import {
  fractionRecallAtK,
  ndcgAtK,
  recallAtK,
} from "./external-benchmarks/metrics.js";

const LOCOMO_FIXTURE = JSON.stringify([
  {
    sample_id: "tiny-1",
    qa: [
      {
        question: "Where did Ada go?",
        answer: "Lisbon museum",
        evidence: ["D1:1"],
        category: 1,
      },
      {
        question: "When did Bob paint a sunrise?",
        answer: "last year",
        evidence: "D1:2",
        category: 2,
      },
      {
        question: "What might Ada study after the fossil trip?",
        answer: "paleontology",
        evidence: ["D1:1", "D2:1"],
        category: 3,
      },
      {
        question: "Why did Ada visit the museum and later talk about fossils?",
        answer: "the trip inspired her",
        evidence: ["D1:1", "D2:1"],
        category: 4,
      },
      {
        question: "What did Bob realize after painting?",
        answer: "unused",
        evidence: ["D1:2"],
        category: 5,
        adversarial_answer: "self-care",
      },
      {
        question: "This question has no evidence ids",
        answer: "skip me",
        evidence: [],
        category: 1,
      },
    ],
    conversation: {
      speaker_a: "Ada",
      speaker_b: "Bob",
      session_1_date_time: "1:00 pm on 1 May, 2023",
      session_1: [
        {
          speaker: "Ada",
          dia_id: "D1:1",
          text: "I went to the museum in Lisbon.",
        },
        {
          speaker: "Bob",
          dia_id: "D1:2",
          text: "I painted a sunrise last year.",
        },
      ],
      session_2_date_time: "3:00 pm on 8 May, 2023",
      session_2: [
        {
          speaker: "Ada",
          dia_id: "D2:1",
          text: "The museum trip was about fossils.",
        },
      ],
    },
  },
]);

describe("Suite 12 — External SciFact nDCG and LoCoMo parsers (offline)", () => {
  it("scores nDCG@10 as 1 when every relevant document is ranked first", () => {
    const relevance = new Map([
      ["d1", 1],
      ["d2", 1],
    ]);
    expect(ndcgAtK(["d1", "d2", "d3"], relevance, 10)).toBeCloseTo(1, 10);
  });

  it("scores partial nDCG@10 when relevant documents are not in ideal order", () => {
    const relevance = new Map([
      ["d1", 1],
      ["d2", 1],
    ]);
    const ranked = ["dx", "d1", "dy"];
    const dcg = 1 / Math.log2(3);
    const idcg = 1 / Math.log2(2) + 1 / Math.log2(3);
    expect(ndcgAtK(ranked, relevance, 10)).toBeCloseTo(dcg / idcg, 10);
  });

  it("scores nDCG@10 as 0 when the ranking misses every relevant document", () => {
    const relevance = new Map([["d1", 1]]);
    expect(ndcgAtK(["dx", "dy", "dz"], relevance, 10)).toBe(0);
  });

  it("computes standard Recall@K as the fraction of required ids retrieved", () => {
    expect(fractionRecallAtK(["a", "b", "c"], ["b", "z"], 2)).toBe(0.5);
    expect(recallAtK(["a", "b", "c"], ["b", "z"], 2)).toBe(1);
  });

  it("parses a tiny LoCoMo fixture and extracts evidence dia_ids", () => {
    const conversations = parseLocomoDataset(LOCOMO_FIXTURE);
    expect(conversations).toHaveLength(1);
    const conversation = conversations[0]!;
    expect(conversation.sampleId).toBe("tiny-1");
    expect(conversation.turns.map((turn) => turn.diaId)).toEqual([
      "D1:1",
      "D1:2",
      "D2:1",
    ]);
    expect(conversation.turns[0]?.sessionDateTime).toBe("1:00 pm on 1 May, 2023");
    expect(extractEvidenceDiaIds(["D1:3", "D1:3", " D2:8 "])).toEqual([
      "D1:3",
      "D2:8",
    ]);
    expect(extractEvidenceDiaIds("D1:12")).toEqual(["D1:12"]);
    const evaluable = selectLocomoQuestions(conversation.questions);
    expect(evaluable).toHaveLength(5);
    expect(evaluable[1]?.evidenceDiaIds).toEqual(["D1:2"]);
  });

  it("groups LoCoMo questions by category without network access", () => {
    const conversations = parseLocomoDataset(LOCOMO_FIXTURE);
    const grouped = groupLocomoQuestionsByCategory(
      selectLocomoQuestions(conversations[0]!.questions),
    );
    expect(grouped.get(1)).toHaveLength(1);
    expect(grouped.get(2)).toHaveLength(1);
    expect(grouped.get(3)).toHaveLength(1);
    expect(grouped.get(4)).toHaveLength(1);
    expect(grouped.get(5)).toHaveLength(1);
  });

  it("ingests dialogue turns with dia_id metadata and never stores QA answers", async () => {
    const conversations = parseLocomoDataset(LOCOMO_FIXTURE);
    const conversation = conversations[0]!;
    const fixture = await createBrainFixture();
    try {
      const saved = await ingestLocomoConversation(fixture.brain, conversation);
      expect(saved).toBe(3);
      const stored = await fixture.brain.getMemory(
        locomoTurnMemoryId("tiny-1", "D1:1"),
      );
      expect(stored?.content).toContain("Ada");
      expect(stored?.content).toContain("1:00 pm on 1 May, 2023");
      expect(stored?.content).toContain("museum in Lisbon");
      expect(stored?.metadata_json).toContain("D1:1");
      expect(stored?.content).not.toContain("Lisbon museum");
      expect(stored?.content).not.toContain("paleontology");
    } finally {
      fixture.close();
    }
  });

  it("evaluates the tiny LoCoMo fixture in an isolated database", async () => {
    const conversations = parseLocomoDataset(LOCOMO_FIXTURE);
    const result = await evaluateLocomo(async () => {
      const next = await createBrainFixture();
      return { brain: next.brain, close: next.close };
    }, conversations);
    expect(result.conversations).toBe(1);
    expect(result.turnsIngested).toBe(3);
    expect(result.overallNonAdversarial.questions).toBe(4);
    expect(result.byCategory[5]?.questions).toBe(1);
    expect(result.overallNonAdversarial.recallAt5).toBeGreaterThan(0);
  });
});
