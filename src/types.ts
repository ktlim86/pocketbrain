import type {
  DIGEST_MODES,
  EDGE_RELATIONS,
  MEMORY_CONFIDENCES,
  MEMORY_COUNTERS,
  MEMORY_KINDS,
  MEMORY_STATUSES,
} from "./constants.js";

/** Memory kind stored in SQLite. */
export type MemoryKind = (typeof MEMORY_KINDS)[number];

/** Memory lifecycle status stored in SQLite. */
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

/** Memory verification state stored in SQLite. */
export type MemoryConfidence = (typeof MEMORY_CONFIDENCES)[number];

/** Graph relation stored in SQLite. */
export type EdgeRelation = (typeof EDGE_RELATIONS)[number];

/** Digest tool mode. */
export type DigestMode = (typeof DIGEST_MODES)[number];

/** Anti-crammed counter name. */
export type MemoryCounter = (typeof MEMORY_COUNTERS)[number];

/** Database connection settings after config and env resolution. */
export interface DatabaseConfig {
  url: string;
  authToken?: string;
}

/** Live-strength weights loaded from config. */
export interface StrengthWeights {
  w_apply: number;
  w_digest: number;
  w_visit: number;
}

/** Recall settings loaded from config. */
export interface RecallConfig {
  top_k: number;
  strength_boost: number;
  candidate_limit: number;
}

/** Fully resolved PocketBrain configuration. */
export interface PocketBrainConfig {
  database: DatabaseConfig;
  weights: StrengthWeights;
  recall: RecallConfig;
}

/** Optional libsql client construction result used by config tests. */
export interface LibsqlClientConfig {
  url: string;
  authToken?: string;
}

/** Row shape of the `memories` table. */
export interface MemoryRecord {
  id: string;
  title: string;
  content: string;
  summary: string | null;
  kind: MemoryKind;
  domain: string | null;
  scope: string;
  status: MemoryStatus;
  confidence: MemoryConfidence;
  pinned: number;
  visit_count: number;
  digested_count: number;
  applied_count: number;
  last_visit_session_id: string | null;
  last_digest_session_id: string | null;
  last_apply_session_id: string | null;
  valid_from: string | null;
  valid_to: string | null;
  supersedes_id: string | null;
  created_at: string;
  updated_at: string;
  last_visited_at: string | null;
  last_digested_at: string | null;
  last_applied_at: string | null;
  metadata_json: string | null;
}

/** Row shape of the `edges` table. */
export interface EdgeRecord {
  id: string;
  source_id: string;
  target_id: string;
  relation: EdgeRelation;
  weight: number;
  note: string | null;
  created_at: string;
}

/** Edge payload accepted by save and digest. */
export interface EdgeInput {
  source_id?: string;
  target_id: string;
  relation: EdgeRelation;
  weight?: number;
  note?: string;
}

/** Input for `brain_save`. */
export interface SaveMemoryInput {
  id?: string;
  title: string;
  content: string;
  summary?: string;
  kind: MemoryKind;
  domain?: string;
  scope?: string;
  status?: MemoryStatus;
  confidence?: MemoryConfidence;
  pinned?: boolean | number;
  supersedes_id?: string;
  metadata_json?: string | Record<string, unknown>;
  edges?: EdgeInput[];
}

/** Input for `brain_recall`. */
export interface RecallInput {
  query?: string;
  session_id: string;
  scope?: string;
  kind?: MemoryKind;
  domain?: string;
  top_k?: number;
  include_history?: boolean;
  include_refuted?: boolean;
  cross_domain?: boolean;
}

/** Explanation of a cross-domain hop attached to a recalled memory. */
export interface BridgeExplanation {
  hops: number;
  from_id: string;
  from_title: string;
  from_domain: string | null;
  via_id: string | null;
  via_title: string | null;
  relation: EdgeRelation | "mechanism";
  explanation: string;
}

/** Recalled memory plus live ranking diagnostics. */
export interface RecalledMemory extends MemoryRecord {
  strength: number;
  relative_strength: number;
  fts_rank: number | null;
  bridges: BridgeExplanation[];
}

/** Result of `brain_recall`. */
export interface RecallResult {
  query: string;
  top_k: number;
  median_strength: number;
  memories: RecalledMemory[];
}

/** Optional synthesized idea created during apply. */
export interface SynthesizeIdeaInput {
  title: string;
  content: string;
  summary?: string;
  domain?: string;
  scope?: string;
  parent_ids: string[];
}

/** Input for `brain_digest`. */
export interface DigestInput {
  mode: DigestMode;
  session_id: string;
  memory_id?: string;
  memory_ids?: string[];
  summary?: string;
  takeaways?: string;
  confidence?: MemoryConfidence;
  edges?: EdgeInput[];
  applied_to_id?: string;
  problem?: string;
  synthesize?: SynthesizeIdeaInput;
}

/** Result of `brain_digest`. */
export interface DigestResult {
  mode: DigestMode;
  memories: MemoryRecord[];
  edges: EdgeRecord[];
  synthesized: MemoryRecord | null;
}

/** Result of `brain_save`. */
export interface SaveResult {
  memory: MemoryRecord;
  superseded: MemoryRecord | null;
  edges: EdgeRecord[];
}
