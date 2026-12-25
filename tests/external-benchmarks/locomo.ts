import type { PocketBrain } from "../../src/brain.js";
import type { RecalledMemory } from "../../src/types.js";
import {
  fractionRecallAtK,
  mean,
  median,
  recallAtK,
  reciprocalRank,
} from "./metrics.js";

/** LoCoMo QA categories used by Mem0 / Zep / Letta reports. */
export const LOCOMO_CATEGORY_NAMES: Record<number, string> = {
  1: "Single-Hop",
  2: "Temporal",
  3: "Open-Domain/Commonsense",
  4: "Multi-Hop",
  5: "Adversarial",
};

/** Categories 1–4: the standard non-adversarial split. */
export const LOCOMO_NON_ADVERSARIAL_CATEGORIES: ReadonlySet<number> = new Set([
  1, 2, 3, 4,
]);

/** One dialogue turn stored as a memory. Answers are never ingested. */
export interface LocomoTurn {
  speaker: string;
  diaId: string;
  text: string;
  sessionIndex: number;
  sessionDateTime: string;
  caption?: string;
}

/** One LoCoMo QA pair. */
export interface LocomoQuestion {
  question: string;
  evidenceDiaIds: string[];
  category: number;
}

/** One isolated LoCoMo conversation. */
export interface LocomoConversation {
  sampleId: string;
  speakerA: string;
  speakerB: string;
  turns: LocomoTurn[];
  questions: LocomoQuestion[];
}

/** Retrieval metrics for one question slice. */
export interface LocomoMetricBlock {
  questions: number;
  recallAt5: number;
  recallAt10: number;
  recallAt20: number;
  anyEvidenceHitAt5: number;
  anyEvidenceHitAt10: number;
  anyEvidenceHitAt20: number;
  mrr: number;
  medianLatencyMs: number;
}

/** Full LoCoMo pure-retrieval summary. */
export interface LocomoEvalResult {
  conversations: number;
  turnsIngested: number;
  overallNonAdversarial: LocomoMetricBlock;
  adversarial: LocomoMetricBlock;
  byCategory: Record<number, LocomoMetricBlock>;
}

/** Per-question scores collected during evaluation. */
interface LocomoQuestionScore {
  category: number;
  recallAt5: number;
  recallAt10: number;
  recallAt20: number;
  anyEvidenceHitAt5: number;
  anyEvidenceHitAt10: number;
  anyEvidenceHitAt20: number;
  reciprocalRank: number;
  latencyMs: number;
}

const SESSION_KEY = /^session_(\d+)$/;

/**
 * Parse locomo10.json into isolated conversations.
 *
 * @param text - Dataset JSON text.
 * @returns Parsed conversations.
 */
export function parseLocomoDataset(text: string): LocomoConversation[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("LoCoMo file must be a JSON array of conversations.");
  }
  return parsed.map((row, index) => parseLocomoConversation(row, index));
}

/**
 * Keep QA pairs that carry at least one ground-truth evidence dia_id.
 *
 * @param questions - All questions in a conversation.
 * @returns Evaluable questions.
 */
export function selectLocomoQuestions(
  questions: LocomoQuestion[],
): LocomoQuestion[] {
  return questions.filter((question) => question.evidenceDiaIds.length > 0);
}

/**
 * Group questions by LoCoMo category id.
 *
 * @param questions - Questions to group.
 * @returns Map of category → questions.
 */
export function groupLocomoQuestionsByCategory(
  questions: LocomoQuestion[],
): Map<number, LocomoQuestion[]> {
  const grouped = new Map<number, LocomoQuestion[]>();
  for (const question of questions) {
    const bucket = grouped.get(question.category) ?? [];
    bucket.push(question);
    grouped.set(question.category, bucket);
  }
  return grouped;
}

/**
 * Normalize LoCoMo evidence into dia_id strings such as `D1:3`.
 *
 * @param evidence - Raw evidence field from a QA pair.
 * @returns Unique dia_ids in original order.
 */
export function extractEvidenceDiaIds(evidence: unknown): string[] {
  const values = Array.isArray(evidence)
    ? evidence
    : evidence === undefined || evidence === null
      ? []
      : [evidence];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const diaId = String(value).trim();
    if (diaId.length === 0 || seen.has(diaId)) {
      continue;
    }
    seen.add(diaId);
    ids.push(diaId);
  }
  return ids;
}

/**
 * Ingest one conversation's dialogue turns. QA answers are never stored.
 *
 * @param brain - Fresh PocketBrain instance for this conversation.
 * @param conversation - Parsed conversation.
 * @returns Number of turns saved.
 */
export async function ingestLocomoConversation(
  brain: PocketBrain,
  conversation: LocomoConversation,
): Promise<number> {
  let saved = 0;
  for (const turn of conversation.turns) {
    const content = locomoTurnContent(turn);
    if (content.trim().length === 0) {
      continue;
    }
    await brain.save({
      id: locomoTurnMemoryId(conversation.sampleId, turn.diaId),
      title: `${turn.speaker} · ${turn.sessionDateTime || `session ${turn.sessionIndex}`}`,
      content,
      summary: turn.speaker,
      kind: "note",
      domain: "locomo",
      scope: `conversation:${conversation.sampleId}`,
      metadata_json: {
        source: turn.diaId,
        dia_id: turn.diaId,
        speaker: turn.speaker,
        session_index: turn.sessionIndex,
        session_date_time: turn.sessionDateTime,
        sample_id: conversation.sampleId,
      },
    });
    saved += 1;
  }
  return saved;
}

/**
 * Evaluate LoCoMo with one fresh SQLite database per conversation.
 *
 * @param openBrain - Factory that returns a fresh PocketBrain.
 * @param conversations - Parsed conversations.
 * @param conversationLimit - Optional max conversations (full run omits this).
 * @returns Retrieval metrics.
 */
export async function evaluateLocomo(
  openBrain: () => Promise<{ brain: PocketBrain; close: () => void }>,
  conversations: LocomoConversation[],
  conversationLimit: number = Number.POSITIVE_INFINITY,
): Promise<LocomoEvalResult> {
  const sample = conversations.slice(0, conversationLimit);
  const scores: LocomoQuestionScore[] = [];
  let turnsIngested = 0;

  for (const [convIndex, conversation] of sample.entries()) {
    const fixture = await openBrain();
    try {
      turnsIngested += await ingestLocomoConversation(
        fixture.brain,
        conversation,
      );
      const questions = selectLocomoQuestions(conversation.questions);
      for (const [questionIndex, question] of questions.entries()) {
        scores.push(
          await scoreLocomoQuestion(
            fixture.brain,
            conversation.sampleId,
            question,
            questionIndex,
          ),
        );
      }
      console.error(
        `LoCoMo conversation ${convIndex + 1}/${sample.length} (${conversation.sampleId}): ${questions.length} questions`,
      );
    } finally {
      fixture.close();
    }
  }

  const byCategory: Record<number, LocomoMetricBlock> = {};
  for (const category of [1, 2, 3, 4, 5]) {
    byCategory[category] = summarizeLocomoScores(
      scores.filter((score) => score.category === category),
    );
  }

  return {
    conversations: sample.length,
    turnsIngested,
    overallNonAdversarial: summarizeLocomoScores(
      scores.filter((score) =>
        LOCOMO_NON_ADVERSARIAL_CATEGORIES.has(score.category),
      ),
    ),
    adversarial: summarizeLocomoScores(
      scores.filter((score) => score.category === 5),
    ),
    byCategory,
  };
}

/**
 * Recover a dia_id from recalled memory metadata.
 *
 * @param memory - Recalled memory.
 * @returns dia_id or empty string.
 */
export function diaIdFromMemory(memory: RecalledMemory): string {
  if (!memory.metadata_json) {
    return "";
  }
  try {
    const parsed = JSON.parse(memory.metadata_json) as {
      dia_id?: string;
      source?: string;
    };
    return parsed.dia_id ?? parsed.source ?? "";
  } catch {
    return "";
  }
}

/**
 * Stable memory id for a dialogue turn.
 *
 * @param sampleId - Conversation sample id.
 * @param diaId - Dialogue turn id.
 * @returns Memory id.
 */
export function locomoTurnMemoryId(sampleId: string, diaId: string): string {
  return `locomo_${sampleId}_${diaId.replaceAll(":", "_")}`;
}

/**
 * Score one question against the conversation database.
 */
async function scoreLocomoQuestion(
  brain: PocketBrain,
  sampleId: string,
  question: LocomoQuestion,
  questionIndex: number,
): Promise<LocomoQuestionScore> {
  const started = performance.now();
  const recalled = await brain.recall({
    query: question.question,
    session_id: `locomo-${sampleId}-${questionIndex}`,
    top_k: 20,
  });
  const latencyMs = performance.now() - started;
  const rankedDiaIds = recalled.memories
    .map((memory) => diaIdFromMemory(memory))
    .filter((diaId) => diaId.length > 0)
    .slice(0, 20);
  const evidence = question.evidenceDiaIds;
  return {
    category: question.category,
    recallAt5: fractionRecallAtK(rankedDiaIds, evidence, 5),
    recallAt10: fractionRecallAtK(rankedDiaIds, evidence, 10),
    recallAt20: fractionRecallAtK(rankedDiaIds, evidence, 20),
    anyEvidenceHitAt5: recallAtK(rankedDiaIds, evidence, 5),
    anyEvidenceHitAt10: recallAtK(rankedDiaIds, evidence, 10),
    anyEvidenceHitAt20: recallAtK(rankedDiaIds, evidence, 20),
    reciprocalRank: reciprocalRank(rankedDiaIds, evidence),
    latencyMs,
  };
}

/**
 * Average a list of per-question scores.
 */
function summarizeLocomoScores(scores: LocomoQuestionScore[]): LocomoMetricBlock {
  return {
    questions: scores.length,
    recallAt5: mean(scores.map((score) => score.recallAt5)),
    recallAt10: mean(scores.map((score) => score.recallAt10)),
    recallAt20: mean(scores.map((score) => score.recallAt20)),
    anyEvidenceHitAt5: mean(scores.map((score) => score.anyEvidenceHitAt5)),
    anyEvidenceHitAt10: mean(scores.map((score) => score.anyEvidenceHitAt10)),
    anyEvidenceHitAt20: mean(scores.map((score) => score.anyEvidenceHitAt20)),
    mrr: mean(scores.map((score) => score.reciprocalRank)),
    medianLatencyMs: median(scores.map((score) => score.latencyMs)),
  };
}

/**
 * Parse one LoCoMo conversation object.
 */
function parseLocomoConversation(
  raw: unknown,
  index: number,
): LocomoConversation {
  if (raw === null || typeof raw !== "object") {
    throw new Error(`LoCoMo conversation ${index} must be an object.`);
  }
  const row = raw as Record<string, unknown>;
  const conversation = row.conversation;
  if (conversation === null || typeof conversation !== "object") {
    throw new Error(`LoCoMo conversation ${index} is missing conversation.`);
  }
  const conv = conversation as Record<string, unknown>;
  const sampleId = String(row.sample_id ?? `conversation_${index}`);
  return {
    sampleId,
    speakerA: String(conv.speaker_a ?? ""),
    speakerB: String(conv.speaker_b ?? ""),
    turns: parseLocomoTurns(conv, index),
    questions: parseLocomoQuestions(row.qa, index),
  };
}

/**
 * Collect dialogue turns from session_N arrays.
 */
function parseLocomoTurns(
  conversation: Record<string, unknown>,
  conversationIndex: number,
): LocomoTurn[] {
  const sessionIndexes = Object.keys(conversation)
    .map((key) => SESSION_KEY.exec(key))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]))
    .sort((left, right) => left - right);

  const turns: LocomoTurn[] = [];
  for (const sessionIndex of sessionIndexes) {
    const session = conversation[`session_${sessionIndex}`];
    if (!Array.isArray(session)) {
      throw new Error(
        `LoCoMo conversation ${conversationIndex} session_${sessionIndex} must be a list.`,
      );
    }
    const sessionDateTime = String(
      conversation[`session_${sessionIndex}_date_time`] ?? "",
    );
    for (const [turnIndex, rawTurn] of session.entries()) {
      const turn = (rawTurn ?? {}) as Record<string, unknown>;
      const diaId = String(turn.dia_id ?? `D${sessionIndex}:${turnIndex + 1}`);
      const caption =
        typeof turn.blip_caption === "string" && turn.blip_caption.trim()
          ? turn.blip_caption.trim()
          : undefined;
      turns.push({
        speaker: String(turn.speaker ?? ""),
        diaId,
        text: String(turn.text ?? ""),
        sessionIndex,
        sessionDateTime,
        caption,
      });
    }
  }
  return turns;
}

/**
 * Parse QA pairs without retaining answers.
 */
function parseLocomoQuestions(
  raw: unknown,
  conversationIndex: number,
): LocomoQuestion[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new Error(`LoCoMo conversation ${conversationIndex} qa must be a list.`);
  }
  return raw.map((item, questionIndex) => {
    if (item === null || typeof item !== "object") {
      throw new Error(
        `LoCoMo conversation ${conversationIndex} question ${questionIndex} must be an object.`,
      );
    }
    const row = item as Record<string, unknown>;
    return {
      question: String(row.question ?? ""),
      evidenceDiaIds: extractEvidenceDiaIds(row.evidence),
      category: Number(row.category ?? 0),
    };
  });
}

/**
 * Build stored turn text from speaker, session time, and dialogue.
 * Image captions are appended when present so multimodal turns stay searchable.
 */
function locomoTurnContent(turn: LocomoTurn): string {
  const parts = [
    turn.speaker.trim(),
    turn.sessionDateTime.trim(),
    turn.text.trim(),
  ].filter((part) => part.length > 0);
  if (turn.caption) {
    parts.push(turn.caption);
  }
  return parts.join("\n");
}
