/**
 * Shared ranking metrics for external benchmark runners.
 */

/**
 * Return 1 when any relevant id appears in the first k ranks, else 0.
 *
 * @param rankedIds - Retrieved ids in rank order.
 * @param relevantIds - Ground-truth relevant ids.
 * @param k - Cutoff.
 * @returns 1 or 0.
 */
export function recallAtK(
  rankedIds: string[],
  relevantIds: Iterable<string>,
  k: number,
): number {
  const relevant = new Set(relevantIds);
  return rankedIds.slice(0, k).some((id) => relevant.has(id)) ? 1 : 0;
}

/**
 * Reciprocal rank of the first relevant id, or 0 when none is retrieved.
 *
 * @param rankedIds - Retrieved ids in rank order.
 * @param relevantIds - Ground-truth relevant ids.
 * @returns Reciprocal rank.
 */
export function reciprocalRank(
  rankedIds: string[],
  relevantIds: Iterable<string>,
): number {
  const relevant = new Set(relevantIds);
  for (let index = 0; index < rankedIds.length; index += 1) {
    if (relevant.has(rankedIds[index] ?? "")) {
      return 1 / (index + 1);
    }
  }
  return 0;
}

/**
 * Mean of a numeric list, or 0 when empty.
 *
 * @param values - Sample values.
 * @returns Arithmetic mean.
 */
export function mean(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * Median of a numeric list, or 0 when empty.
 *
 * @param values - Sample values.
 * @returns Median.
 */
export function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? 0;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}
