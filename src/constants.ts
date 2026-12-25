/**
 * Named constants for PocketBrain.
 * Ranking weights and recall limits live in pocketbrain.config.json, not here.
 */

/** Allowed memory kinds stored in the `memories.kind` column. */
export const MEMORY_KINDS = [
  "concept",
  "note",
  "preference",
  "task",
  "idea",
  "mechanism",
  "rule",
] as const;

/** Allowed lifecycle statuses stored in the `memories.status` column. */
export const MEMORY_STATUSES = [
  "active",
  "superseded",
  "archived",
  "candidate",
] as const;

/** Allowed verification states stored in the `memories.confidence` column. */
export const MEMORY_CONFIDENCES = ["unverified", "verified", "refuted"] as const;

/** Allowed graph relations stored in the `edges.relation` column. */
export const EDGE_RELATIONS = [
  "relates_to",
  "mechanism_bridge",
  "analogous_to",
  "inspires",
  "supports",
  "contradicts",
  "supersedes",
  "applied_to",
] as const;

/** Relations that participate in 1–2 hop cross-domain traversal. */
export const CROSS_DOMAIN_RELATIONS = [
  "mechanism_bridge",
  "analogous_to",
  "inspires",
] as const;

/** Allowed citation source types stored in the `citations.source_type` column. */
export const CITATION_SOURCE_TYPES = [
  "web",
  "paper",
  "official_docs",
  "repo_code",
  "conversation",
  "image_paste",
  "user_stated",
] as const;

/** Source types that never count as authoritative without an http(s) URL. */
export const NON_AUTHORITATIVE_SOURCE_TYPES = [
  "conversation",
  "image_paste",
  "user_stated",
] as const;

/** Counter names that are anti-crammed per session_id. */
export const MEMORY_COUNTERS = ["visit", "digest", "apply"] as const;

/** Maximum increment applied to a counter for a single session_id. */
export const COUNTER_INCREMENT_PER_SESSION = 1;

/** Minimum hop count for cross-domain graph traversal. */
export const CROSS_DOMAIN_MIN_HOPS = 1;

/** Maximum hop count for cross-domain graph traversal. */
export const CROSS_DOMAIN_MAX_HOPS = 2;

/** FTS5 tokenizer that stems morphological variants on SQLite and Turso. */
export const FTS_TOKENIZE = "porter unicode61";

/**
 * Cold-start memories remain visible during recall even when their live
 * strength sits below the current median. A memory is cold-start when it is
 * newly created or has been visited at most this many times.
 */
export const COLD_START_MAX_VISIT_COUNT = 1;

/** SQLite / JSON representation of a pinned memory. */
export const PINNED_TRUE = 1;

/** SQLite / JSON representation of an unpinned memory. */
export const PINNED_FALSE = 0;

/** Default scope when a caller does not supply one. */
export const DEFAULT_SCOPE = "global";

/** Default confidence for newly saved memories. */
export const DEFAULT_CONFIDENCE = "unverified";

/** Default status for newly saved memories. */
export const DEFAULT_STATUS = "active";

/** Status assigned to synthesized ideas. */
export const CANDIDATE_STATUS = "candidate";

/** Kind assigned to synthesized ideas. */
export const IDEA_KIND = "idea";

/** Kind used for shared mechanism nodes that bridge domains. */
export const MECHANISM_KIND = "mechanism";

/** Default HTTP listen port when POCKETBRAIN_HTTP_PORT is unset. */
export const DEFAULT_HTTP_PORT = 8787;

/** MCP server identity advertised to clients. */
export const MCP_SERVER_NAME = "pocketbrain";

/** MCP server version advertised to clients. */
export const MCP_SERVER_VERSION = "1.1.0";

/** Default edge weight when a caller does not supply one. */
export const DEFAULT_EDGE_WEIGHT = 1;

/** Config filename searched in the working directory. */
export const DEFAULT_CONFIG_FILENAME = "pocketbrain.config.json";

/** Environment variable that overrides the config file path. */
export const ENV_CONFIG_PATH = "POCKETBRAIN_CONFIG_PATH";

/** Environment variable that overrides database.url. */
export const ENV_DB_URL = "POCKETBRAIN_DB_URL";

/** Environment variable that overrides database.authToken. */
export const ENV_AUTH_TOKEN = "POCKETBRAIN_AUTH_TOKEN";

/** Environment variable that overrides the private home env-file path. */
export const ENV_ENV_FILE = "POCKETBRAIN_ENV_FILE";

/** Directory under the user home that stores the private PocketBrain env file. */
export const HOME_ENV_DIRNAME = ".pocketbrain";

/** Private env filename loaded from the user home directory. */
export const HOME_ENV_FILENAME = ".env";

/** Environment variable that overrides the HTTP listen port. */
export const ENV_HTTP_PORT = "POCKETBRAIN_HTTP_PORT";

/** Prefix that identifies a Turso / remote libsql URL. */
export const LIBSQL_REMOTE_URL_PREFIX = "libsql://";

/** Prefix that identifies a local SQLite file URL. */
export const FILE_DB_URL_PREFIX = "file:";
