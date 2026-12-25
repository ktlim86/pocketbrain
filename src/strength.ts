import type { MemoryRecord, StrengthWeights } from "./types.js";

/**
 * Compute live memory strength from raw counters and config weights.
 *
 * strength = w_apply * ln(1 + applied_count)
 *          + w_digest * ln(1 + digested_count)
 *          + w_visit * ln(1 + visit_count)
 *
 * @param memory - Memory whose counters are read.
 * @param weights - Config-driven weights.
 * @returns Live strength score.
 */
export function computeStrength(
  memory: Pick<MemoryRecord, "applied_count" | "digested_count" | "visit_count">,
  weights: StrengthWeights,
): number {
  return (
    weights.w_apply * Math.log(1 + memory.applied_count) +
    weights.w_digest * Math.log(1 + memory.digested_count) +
    weights.w_visit * Math.log(1 + memory.visit_count)
  );
}

/**
 * Compute the live median of a list of strength values.
 *
 * @param values - Strength scores of active memories.
 * @returns Median strength, or 0 when the list is empty.
 */
export function computeMedianStrength(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const evenLength = sorted.length % 2 === 0;
  if (!evenLength) {
    return sorted[middle] ?? 0;
  }
  const lower = sorted[middle - 1] ?? 0;
  const upper = sorted[middle] ?? 0;
  return (lower + upper) / 2;
}

/**
 * Express a memory's strength relative to the live median.
 *
 * @param strength - Memory live strength.
 * @param median - Current median strength across active memories.
 * @returns Relative strength, or 0 when the median is 0.
 */
export function computeRelativeStrength(
  strength: number,
  median: number,
): number {
  if (median === 0) {
    return 0;
  }
  return strength / median;
}
