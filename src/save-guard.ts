import { DEFAULT_CONFIG } from "./config.js";
import type { CitationInput, SaveMemoryInput, SaveRejection } from "./types.js";

/** Bare http(s) URLs that must not count toward the save content length. */
const BARE_HTTP_URL = /https?:\/\/[^\s]+/gi;

/**
 * Error thrown when `brain_save` blocks a thin memory and writes nothing.
 */
export class ThinContentError extends Error {
  readonly rejection: SaveRejection;

  /**
   * @param rejection - Structured payload returned to the calling agent.
   */
  constructor(rejection: SaveRejection) {
    super(rejection.message);
    this.name = "ThinContentError";
    this.rejection = rejection;
  }
}

/**
 * Measure content length after trimming and stripping bare http(s) URLs.
 *
 * @param content - Raw save content.
 * @returns Non-URL character count used by the length guard.
 */
export function measureNonUrlContentLength(content: string): number {
  return content
    .replace(BARE_HTTP_URL, " ")
    .replace(/\s+/g, " ")
    .trim().length;
}

/**
 * Return true when content or citations include an http(s) link.
 *
 * @param content - Raw save content.
 * @param citations - Optional citation payloads.
 * @returns Whether a fetchable link was supplied.
 */
export function saveInputHasHttpLink(
  content: string,
  citations: CitationInput[] | undefined,
): boolean {
  if (/https?:\/\//i.test(content)) {
    return true;
  }
  return (citations ?? []).some((citation) =>
    Boolean(citation.source_url && /https?:\/\//i.test(citation.source_url)),
  );
}

/**
 * Build the structured rejection returned when content is too thin to save.
 *
 * @param measuredNonUrlChars - Non-URL content length after trimming.
 * @param minContentChars - Configured `save.min_content_chars` threshold.
 * @param hasLink - Whether the caller supplied a link in content or citations.
 * @returns Rejection payload with agent recovery instructions.
 */
export function buildThinContentRejection(
  measuredNonUrlChars: number,
  minContentChars: number,
  hasLink: boolean,
): SaveRejection {
  const linkAdvice = hasLink
    ? "A link was shared in content or citations. Fetch/read the link first and extract the substantive raw content (key facts, definitions, mechanisms, data, and takeaways) into content before calling brain_save again. Put the link in citations."
    : "No readable link was supplied. Prompt the user for more description.";
  const message = [
    `Save blocked: measured non-URL content length is ${measuredNonUrlChars} characters, which is below save.min_content_chars=${minContentChars}. Nothing was written to the database.`,
    linkAdvice,
    "If the link cannot be fetched or there is no link, prompt the user for more description. PocketBrain works best when storing richer raw content so brain_digest can work better.",
    "Only retry with allow_short: true if the user explicitly confirms they want to save a short note as-is.",
  ].join(" ");

  return {
    saved: false,
    rejected: true,
    reason: "content_too_short",
    measured_non_url_chars: measuredNonUrlChars,
    min_content_chars: minContentChars,
    has_link: hasLink,
    message,
  };
}

/**
 * Resolve the configured minimum content length, defaulting when save is omitted.
 *
 * @param minContentChars - Value from resolved config, if present.
 * @returns Non-negative minimum length. 0 disables the guard.
 */
export function resolveMinContentChars(minContentChars: number | undefined): number {
  if (minContentChars === undefined) {
    return DEFAULT_CONFIG.save.min_content_chars;
  }
  return minContentChars;
}

/**
 * Enforce the thin-content guard unless the caller passed allow_short: true.
 *
 * @param input - Save payload.
 * @param minContentChars - Configured minimum non-URL content length.
 */
export function assertSaveContentRichEnough(
  input: SaveMemoryInput,
  minContentChars: number,
): void {
  if (input.allow_short === true || minContentChars <= 0) {
    return;
  }
  const measured = measureNonUrlContentLength(input.content);
  if (measured >= minContentChars) {
    return;
  }
  throw new ThinContentError(
    buildThinContentRejection(
      measured,
      minContentChars,
      saveInputHasHttpLink(input.content, input.citations),
    ),
  );
}
