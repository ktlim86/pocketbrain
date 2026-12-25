/**
 * Convert a free-text recall query into a safe FTS5 MATCH expression.
 * Tokens are lowercased, stripped of English stopwords, deduplicated, and
 * quoted so punctuation cannot break the MATCH parser.
 */

/**
 * Standard English stopwords dropped from FTS queries so common glue words
 * cannot pull previously visited but irrelevant memories into the candidate set.
 */
export const ENGLISH_STOPWORDS: ReadonlySet<string> = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "and",
  "or",
  "not",
  "that",
  "this",
  "it",
  "as",
  "from",
  "but",
  "if",
  "into",
  "than",
  "then",
  "so",
  "can",
  "will",
  "just",
  "should",
  "now",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "they",
  "them",
  "their",
  "we",
  "our",
  "you",
  "your",
  "he",
  "she",
  "his",
  "her",
  "its",
  "i",
  "me",
  "my",
  "us",
  "am",
  "who",
  "whom",
  "what",
  "when",
  "where",
  "which",
  "why",
  "how",
  "there",
  "these",
  "those",
  "about",
  "over",
  "after",
  "before",
  "between",
  "through",
  "during",
  "without",
  "within",
  "because",
  "while",
  "until",
  "against",
  "among",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "only",
  "own",
  "same",
  "too",
  "very",
  "also",
  "any",
  "both",
  "nor",
  "once",
  "here",
  "again",
  "further",
  "out",
  "up",
  "down",
  "off",
  "above",
  "below",
  "all",
  "no",
  "yes",
]);

/**
 * Convert a free-text recall query into a safe FTS5 MATCH expression.
 *
 * @param query - Raw user or agent query.
 * @returns FTS5 MATCH string, or empty when no searchable tokens remain.
 */
export function toFtsMatchQuery(query: string): string {
  const rawTokens = (query.match(/[\p{L}\p{N}_]+/gu) ?? []).map((token) =>
    token.toLowerCase(),
  );
  const deduplicated = uniqueTokens(rawTokens);
  if (deduplicated.length === 0) {
    return "";
  }

  const filtered = deduplicated.filter(
    (token) => token.length > 1 && !ENGLISH_STOPWORDS.has(token),
  );
  // A query made only of stopwords or 1-character noise must still search,
  // otherwise MATCH would silently become empty and recall would list everything.
  const tokens = filtered.length > 0 ? filtered : deduplicated;
  return tokens.map((token) => `"${token.replaceAll('"', "")}"`).join(" OR ");
}

/**
 * Deduplicate tokens while preserving first-seen order.
 *
 * @param tokens - Lowercased query tokens.
 * @returns Unique tokens in original order.
 */
function uniqueTokens(tokens: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of tokens) {
    if (token.length === 0 || seen.has(token)) {
      continue;
    }
    seen.add(token);
    unique.push(token);
  }
  return unique;
}
