/**
 * Convert a free-text recall query into a safe FTS5 MATCH expression.
 * Tokens are quoted so punctuation cannot break the MATCH parser.
 *
 * @param query - Raw user or agent query.
 * @returns FTS5 MATCH string, or empty when no searchable tokens remain.
 */
export function toFtsMatchQuery(query: string): string {
  const tokens = query.match(/[\p{L}\p{N}_]+/gu) ?? [];
  if (tokens.length === 0) {
    return "";
  }
  return tokens.map((token) => `"${token.replaceAll('"', "")}"`).join(" OR ");
}
