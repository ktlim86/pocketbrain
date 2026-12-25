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

/**
 * Standard Recall@K: fraction of required relevant ids found in the first k ranks.
 *
 * @param rankedIds - Retrieved ids in rank order.
 * @param relevantIds - Ground-truth relevant ids.
 * @param k - Cutoff.
 * @returns Value in [0, 1], or 0 when there are no relevant ids.
 */
export function fractionRecallAtK(
  rankedIds: string[],
  relevantIds: Iterable<string>,
  k: number,
): number {
  const relevant = uniqueIds(relevantIds);
  if (relevant.size === 0) {
    return 0;
  }
  const retrieved = new Set(rankedIds.slice(0, k));
  let hits = 0;
  for (const id of relevant) {
    if (retrieved.has(id)) {
      hits += 1;
    }
  }
  return hits / relevant.size;
}

/**
 * nDCG@K using linear gain, matching pytrec_eval / trec_eval `ndcg_cut`
 * (the tool BEIR uses for published SciFact nDCG@10).
 *
 * DCG  = Σ rel_i / log2(i + 2) for i in 0..k-1
 * IDCG = the same sum over relevance grades sorted descending
 * nDCG = DCG / IDCG, or 0 when IDCG is 0
 *
 * SciFact qrels are binary, so linear and exponential gain coincide.
 *
 * @param rankedIds - Retrieved ids in rank order.
 * @param relevance - Map of id → relevance grade. Missing ids score 0.
 * @param k - Cutoff.
 * @returns Normalized DCG in [0, 1].
 */
export function ndcgAtK(
  rankedIds: string[],
  relevance: ReadonlyMap<string, number>,
  k: number,
): number {
  const cutoff = Math.max(0, k);
  let dcg = 0;
  for (let index = 0; index < cutoff; index += 1) {
    const grade = relevance.get(rankedIds[index] ?? "") ?? 0;
    if (grade > 0) {
      dcg += grade / Math.log2(index + 2);
    }
  }
  const idealGrades = [...relevance.values()]
    .filter((grade) => grade > 0)
    .sort((left, right) => right - left)
    .slice(0, cutoff);
  let idcg = 0;
  for (let index = 0; index < idealGrades.length; index += 1) {
    idcg += (idealGrades[index] ?? 0) / Math.log2(index + 2);
  }
  if (idcg === 0) {
    return 0;
  }
  return dcg / idcg;
}

/**
 * Deduplicate ids while preserving insertion order.
 *
 * @param ids - Candidate ids.
 * @returns Unique id set.
 */
function uniqueIds(ids: Iterable<string>): Set<string> {
  return new Set(ids);
}
