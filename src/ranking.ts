/**
 * Blended relevance + strength ranking for PocketBrain recall.
 * SQLite bm25() returns negative scores where more negative means a better match.
 */

/** Floor used when converting a non-null bm25 rank into positive relevance. */
export const BM25_RELEVANCE_FLOOR = 1e-6;

/** Score decay applied to a 1-hop analogous_to / direct cross-domain bridge. */
export const HOP_DECAY_ONE = 0.95;

/** Score decay applied to a 2-hop mechanism_bridge cross-domain hop. */
export const HOP_DECAY_TWO = 0.85;

/**
 * Relative BM25 gap treated as an equal-relevance tie.
 * Small corpora often produce near-identical bm25 values; live strength then
 * decides order so applied > digested > visited still holds.
 */
export const RELATIVE_RELEVANCE_TIE = 0.3;

/**
 * Convert a raw SQLite bm25 rank into a positive relevance score.
 *
 * @param ftsRank - Raw bm25 value, or null when the row was not an FTS hit.
 * @returns Positive relevance, or 0 when there is no FTS rank.
 */
export function bm25Relevance(ftsRank: number | null): number {
  if (ftsRank === null) {
    return 0;
  }
  return Math.max(BM25_RELEVANCE_FLOOR, -ftsRank);
}

/**
 * Blend FTS relevance with live memory strength.
 *
 * score = relevance * (1 + strength_boost * strength)
 *
 * Relevance leads: a strong bm25 hit outranks a weak hit even when the weak
 * hit has higher visit/digest/apply strength. Among equally relevant rows,
 * higher strength still wins.
 *
 * @param relevance - Positive BM25 relevance.
 * @param strength - Live memory strength.
 * @param strengthBoost - Configured recall.strength_boost.
 * @returns Blended ranking score.
 */
export function blendedScore(
  relevance: number,
  strength: number,
  strengthBoost: number,
): number {
  return relevance * (1 + strengthBoost * strength);
}

/**
 * Inherit a blended score for a cross-domain memory from its bridging seed.
 *
 * @param seedScore - Best bridging seed's blended score.
 * @param hops - Hop count from that seed (1 or 2).
 * @param extraStrength - Live strength of the bridged memory.
 * @param strengthBoost - Configured recall.strength_boost.
 * @returns Inherited blended score.
 */
export function inheritedBridgeScore(
  seedScore: number,
  hops: number,
  extraStrength: number,
  strengthBoost: number,
): number {
  const decay = hops <= 1 ? HOP_DECAY_ONE : HOP_DECAY_TWO;
  const boosted = seedScore * decay * (1 + strengthBoost * extraStrength);
  // Keep the bridged memory strictly behind its seed even after visit bumping.
  return Math.min(seedScore * decay, boosted);
}

/**
 * Return true when two positive BM25 relevances are close enough to treat as a tie.
 *
 * @param left - Left relevance.
 * @param right - Right relevance.
 * @returns Whether strength should break the tie.
 */
export function relevanceTied(left: number, right: number): boolean {
  const hi = Math.max(left, right);
  const lo = Math.min(left, right);
  if (hi <= 0) {
    return true;
  }
  return (hi - lo) / hi <= RELATIVE_RELEVANCE_TIE;
}

/**
 * Candidate SQL limit: configured candidate_limit, with headroom for large top_k.
 *
 * @param candidateLimit - Configured recall.candidate_limit.
 * @param topK - Requested result count.
 * @returns LIMIT value pushed into the FTS query.
 */
export function candidateSqlLimit(candidateLimit: number, topK: number): number {
  return Math.max(candidateLimit, topK * 5);
}
