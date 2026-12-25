import type { PocketBrain } from "../../src/brain.js";
import { mean, median, recallAtK } from "./metrics.js";

/** One LongMemEval chat turn. */
export interface LongMemTurn {
  role: string;
  content: string;
  has_answer?: boolean;
}

/** One LongMemEval-S evaluation instance. */
export interface LongMemRecord {
  question_id: string;
  question_type: string;
  question: string;
  answer: string;
  haystack_session_ids: string[];
  haystack_sessions: LongMemTurn[][];
  answer_session_ids: string[];
}

/** LongMemEval evaluation summary. */
export interface LongMemEvalResult {
  questions: number;
  recallAt5: number;
  knowledgeUpdateRecallAt5: number;
  abstentionAccuracy: number;
  medianLatencyMs: number;
}

const EVAL_TYPES = new Set([
  "single-session-user",
  "single-session-assistant",
  "single-session-preference",
  "multi-session",
  "temporal-reasoning",
  "knowledge-update",
]);

/**
 * Parse a LongMemEval-S JSON array.
 *
 * @param text - Dataset JSON text.
 * @returns Parsed records.
 */
export function parseLongMemEval(text: string): LongMemRecord[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("LongMemEval-S file must be a JSON array.");
  }
  return parsed.map((row, index) => parseLongMemRecord(row, index));
}

/**
 * Ingest one LongMemEval haystack into PocketBrain.
 * Each turn becomes a memory scoped to its session_id.
 *
 * @param brain - Fresh PocketBrain instance.
 * @param record - One evaluation instance.
 */
export async function ingestLongMemRecord(
  brain: PocketBrain,
  record: LongMemRecord,
): Promise<void> {
  for (let sessionIndex = 0; sessionIndex < record.haystack_sessions.length; sessionIndex += 1) {
    const sessionId = record.haystack_session_ids[sessionIndex] ?? `session_${sessionIndex}`;
    const turns = record.haystack_sessions[sessionIndex] ?? [];
    for (let turnIndex = 0; turnIndex < turns.length; turnIndex += 1) {
      const turn = turns[turnIndex];
      if (!turn || turn.content.trim().length === 0) {
        continue;
      }
      await brain.save({
        id: longMemTurnId(record.question_id, sessionId, turnIndex),
        title: `${record.question_id} ${sessionId} turn ${turnIndex}`,
        content: `${turn.role}: ${turn.content}`,
        kind: turn.role === "user" ? "note" : "concept",
        domain: "longmemeval",
        scope: `session:${sessionId}`,
        metadata_json: {
          question_id: record.question_id,
          session_id: sessionId,
          turn_index: turnIndex,
          has_answer: turn.has_answer === true,
        },
      });
    }
  }
}

/**
 * Evaluate retrieval, knowledge-update, and abstention questions.
 * The caller must ingest `record` into `brain` before each call, or pass a
 * factory that opens a fresh brain per question.
 *
 * @param openBrain - Factory that returns a fresh PocketBrain.
 * @param records - Parsed LongMemEval records.
 * @param limit - Maximum questions to score.
 * @returns Retrieval metrics.
 */
export async function evaluateLongMemEval(
  openBrain: () => Promise<{ brain: PocketBrain; close: () => void }>,
  records: LongMemRecord[],
  limit: number,
): Promise<LongMemEvalResult> {
  const sample = selectLongMemQuestions(records, limit);
  const recalls: number[] = [];
  const updates: number[] = [];
  const abstentions: number[] = [];
  const latencies: number[] = [];

  for (const record of sample) {
    const fixture = await openBrain();
    try {
      await ingestLongMemRecord(fixture.brain, record);
      const started = performance.now();
      const recalled = await fixture.brain.recall({
        query: record.question,
        session_id: `lme-${record.question_id}`,
        top_k: 10,
      });
      latencies.push(performance.now() - started);
      const sessionIds = recalled.memories.map((memory) =>
        sessionIdFromMemory(memory.metadata_json, memory.scope),
      );

      if (isAbstention(record)) {
        const leaked = recalled.memories
          .slice(0, 5)
          .some((memory) => memoryHasAnswer(memory.metadata_json));
        abstentions.push(leaked ? 0 : 1);
        continue;
      }

      const hit = recallAtK(sessionIds, record.answer_session_ids, 5);
      recalls.push(hit);
      if (record.question_type === "knowledge-update") {
        updates.push(hit);
      }
    } finally {
      fixture.close();
    }
  }

  return {
    questions: sample.length,
    recallAt5: mean(recalls),
    knowledgeUpdateRecallAt5: mean(updates),
    abstentionAccuracy: mean(abstentions),
    medianLatencyMs: median(latencies),
  };
}

/**
 * Keep retrieval, knowledge-update, and abstention questions.
 *
 * @param records - All parsed records.
 * @param limit - Maximum questions.
 * @returns Filtered sample.
 */
export function selectLongMemQuestions(
  records: LongMemRecord[],
  limit: number,
): LongMemRecord[] {
  return records
    .filter(
      (record) =>
        EVAL_TYPES.has(record.question_type) || isAbstention(record),
    )
    .slice(0, limit);
}

/**
 * True when the question is an abstention item.
 *
 * @param record - LongMemEval record.
 * @returns Whether the item expects abstention.
 */
export function isAbstention(record: LongMemRecord): boolean {
  return (
    record.question_id.endsWith("_abs") || record.answer_session_ids.length === 0
  );
}

/**
 * Stable turn memory id.
 */
export function longMemTurnId(
  questionId: string,
  sessionId: string,
  turnIndex: number,
): string {
  return `lme_${questionId}_${sessionId}_${turnIndex}`;
}

/**
 * Validate one LongMemEval record.
 */
function parseLongMemRecord(raw: unknown, index: number): LongMemRecord {
  if (raw === null || typeof raw !== "object") {
    throw new Error(`LongMemEval record ${index} must be an object.`);
  }
  const row = raw as Record<string, unknown>;
  const sessions = row.haystack_sessions;
  const sessionIds = row.haystack_session_ids;
  if (!Array.isArray(sessions) || !Array.isArray(sessionIds)) {
    throw new Error(
      `LongMemEval record ${index} needs haystack_sessions and haystack_session_ids.`,
    );
  }
  if (sessions.length !== sessionIds.length) {
    throw new Error(
      `LongMemEval record ${index} session arrays must be parallel.`,
    );
  }
  return {
    question_id: String(row.question_id ?? index),
    question_type: String(row.question_type ?? "multi-session"),
    question: String(row.question ?? ""),
    answer: String(row.answer ?? ""),
    haystack_session_ids: sessionIds.map((id) => String(id)),
    haystack_sessions: sessions.map((session, sessionIndex) =>
      parseTurns(session, index, sessionIndex),
    ),
    answer_session_ids: Array.isArray(row.answer_session_ids)
      ? row.answer_session_ids.map((id) => String(id))
      : [],
  };
}

/**
 * Parse one session's turns.
 */
function parseTurns(
  session: unknown,
  recordIndex: number,
  sessionIndex: number,
): LongMemTurn[] {
  if (!Array.isArray(session)) {
    throw new Error(
      `LongMemEval record ${recordIndex} session ${sessionIndex} must be a list of turns.`,
    );
  }
  return session.map((turn) => {
    const row = (turn ?? {}) as Record<string, unknown>;
    return {
      role: String(row.role ?? "user"),
      content: String(row.content ?? ""),
      has_answer: row.has_answer === true,
    };
  });
}

/**
 * Recover a session id from stored metadata or scope.
 */
function sessionIdFromMemory(
  metadataJson: string | null,
  scope: string,
): string {
  if (metadataJson) {
    try {
      const parsed = JSON.parse(metadataJson) as { session_id?: string };
      if (parsed.session_id) {
        return parsed.session_id;
      }
    } catch {
      // Fall through to scope parsing.
    }
  }
  return scope.startsWith("session:") ? scope.slice("session:".length) : scope;
}

/**
 * True when a recalled memory was marked as containing the answer.
 */
function memoryHasAnswer(metadataJson: string | null): boolean {
  if (!metadataJson) {
    return false;
  }
  try {
    const parsed = JSON.parse(metadataJson) as { has_answer?: boolean };
    return parsed.has_answer === true;
  } catch {
    return false;
  }
}
