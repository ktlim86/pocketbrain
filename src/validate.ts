import {
  DIGEST_MODES,
  EDGE_RELATIONS,
  MEMORY_CONFIDENCES,
  MEMORY_KINDS,
  MEMORY_STATUSES,
} from "./constants.js";
import type {
  DigestMode,
  EdgeRelation,
  MemoryConfidence,
  MemoryKind,
  MemoryStatus,
} from "./types.js";

/**
 * Assert that a value is a non-empty string.
 *
 * @param value - Candidate value.
 * @param field - Field name for the error message.
 * @returns The validated string.
 */
export function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} must be a non-empty string.`);
  }
  return value.trim();
}

/**
 * Assert that a value is one of the allowed memory kinds.
 *
 * @param value - Candidate kind.
 * @returns Typed memory kind.
 */
export function requireKind(value: unknown): MemoryKind {
  if (typeof value !== "string" || !MEMORY_KINDS.includes(value as MemoryKind)) {
    throw new Error(`kind must be one of: ${MEMORY_KINDS.join(", ")}.`);
  }
  return value as MemoryKind;
}

/**
 * Assert that a value is one of the allowed memory statuses.
 *
 * @param value - Candidate status.
 * @returns Typed memory status.
 */
export function requireStatus(value: unknown): MemoryStatus {
  if (
    typeof value !== "string" ||
    !MEMORY_STATUSES.includes(value as MemoryStatus)
  ) {
    throw new Error(`status must be one of: ${MEMORY_STATUSES.join(", ")}.`);
  }
  return value as MemoryStatus;
}

/**
 * Assert that a value is one of the allowed confidence values.
 *
 * @param value - Candidate confidence.
 * @returns Typed confidence.
 */
export function requireConfidence(value: unknown): MemoryConfidence {
  if (
    typeof value !== "string" ||
    !MEMORY_CONFIDENCES.includes(value as MemoryConfidence)
  ) {
    throw new Error(
      `confidence must be one of: ${MEMORY_CONFIDENCES.join(", ")}.`,
    );
  }
  return value as MemoryConfidence;
}

/**
 * Assert that a value is one of the allowed edge relations.
 *
 * @param value - Candidate relation.
 * @returns Typed edge relation.
 */
export function requireRelation(value: unknown): EdgeRelation {
  if (
    typeof value !== "string" ||
    !EDGE_RELATIONS.includes(value as EdgeRelation)
  ) {
    throw new Error(`relation must be one of: ${EDGE_RELATIONS.join(", ")}.`);
  }
  return value as EdgeRelation;
}

/**
 * Assert that a value is a digest mode.
 *
 * @param value - Candidate mode.
 * @returns Typed digest mode.
 */
export function requireDigestMode(value: unknown): DigestMode {
  if (typeof value !== "string" || !DIGEST_MODES.includes(value as DigestMode)) {
    throw new Error(`mode must be one of: ${DIGEST_MODES.join(", ")}.`);
  }
  return value as DigestMode;
}

/**
 * Normalize pinned input to SQLite 0/1.
 *
 * @param value - Boolean, 0/1, or undefined.
 * @returns 0 or 1.
 */
export function normalizePinned(value: unknown): number {
  if (value === undefined || value === null || value === false || value === 0) {
    return 0;
  }
  if (value === true || value === 1) {
    return 1;
  }
  throw new Error("pinned must be a boolean or 0/1.");
}
