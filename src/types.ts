import type {
  CITATION_SOURCE_TYPES,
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

/** Citation source type stored in SQLite. */
export type CitationSourceType = (typeof CITATION_SOURCE_TYPES)[number];

/** Anti-crammed counter name. */
export type MemoryCounter = (typeof MEMORY_COUNTERS)[number];

/** Soft archive or permanent hard delete. */
export type ForgetMode = "soft" | "hard";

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

/** Save-time content and tag guards loaded from config. */
export interface SaveConfig {
  min_content_chars: number;
  max_tags: number;
}

/** Fully resolved PocketBrain configuration. */
export interface PocketBrainConfig {
  database: DatabaseConfig;
  weights: StrengthWeights;
  recall: RecallConfig;
  save: SaveConfig;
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

/** Row shape of the `citations` table. */
export interface CitationRecord {
  id: string;
  source_url: string | null;
  source_title: string | null;
  source_type: CitationSourceType;
  author: string | null;
  published_at: string | null;
  created_at: string;
}

/** Citation attached to a memory, including join-table fields. */
export interface LinkedCitation extends CitationRecord {
  memory_citation_id: string;
  quote: string | null;
  retrieved_at: string | null;
  authoritative: boolean;
}

/** Citation payload accepted by save, digest, link, and apply. */
export interface CitationInput {
  source_url?: string;
  source_title?: string;
  source_type: CitationSourceType;
  author?: string;
  published_at?: string;
  quote?: string;
  retrieved_at?: string;
}

/** Edge payload accepted by save and link. */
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
  citations?: CitationInput[];
  tags?: string[];
  valid_to?: string;
  allow_short?: boolean;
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
  verified_only?: boolean;
  tags?: string[];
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

/** Memory row plus the normalized tags linked to it. */
export interface TaggedMemory extends MemoryRecord {
  tags: string[];
}

/** Recalled memory plus live ranking diagnostics, citations, and tags. */
export interface RecalledMemory extends TaggedMemory {
  strength: number;
  relative_strength: number;
  fts_rank: number | null;
  bridges: BridgeExplanation[];
  citations: LinkedCitation[];
  authoritative_citation_count: number;
}

/** Result of `brain_recall`. */
export interface RecallResult {
  query: string;
  top_k: number;
  median_strength: number;
  memories: RecalledMemory[];
}

/** Optional synthesized idea created during link or apply. */
export interface SynthesizeIdeaInput {
  title: string;
  content: string;
  summary?: string;
  domain?: string;
  scope?: string;
  parent_ids: string[];
  citations?: CitationInput[];
  tags?: string[];
  approved?: boolean;
}

/** Input for `brain_digest`. */
export interface DigestInput {
  session_id: string;
  memory_id?: string;
  memory_ids?: string[];
  summary?: string;
  takeaways?: string;
  content?: string;
  citations?: CitationInput[];
  tags?: string[];
  confidence?: MemoryConfidence;
}

/** Transparency receipt row returned by digest. */
export interface DigestReceiptItem {
  id: string;
  title: string;
  content: string;
  summary: string | null;
  confidence: MemoryConfidence;
  authoritative_citation_count: number;
  tags: string[];
}

/** Result of `brain_digest`. */
export interface DigestResult {
  memories: TaggedMemory[];
  receipt: DigestReceiptItem[];
}

/** Input for `brain_link`. */
export interface LinkInput {
  memory_id?: string;
  memory_ids?: string[];
  edges?: EdgeInput[];
  synthesize?: SynthesizeIdeaInput;
}

/** Transparency receipt returned by link. */
export interface LinkReceipt {
  memories: Array<{
    id: string;
    title: string;
    content: string;
    status: MemoryStatus;
    confidence: MemoryConfidence;
    tags: string[];
  }>;
  edges: Array<{
    id: string;
    source_id: string;
    target_id: string;
    relation: EdgeRelation;
    weight: number;
    note: string | null;
  }>;
}

/** Result of `brain_link`. */
export interface LinkResult {
  memories: TaggedMemory[];
  edges: EdgeRecord[];
  synthesized: TaggedMemory | null;
  receipt: LinkReceipt;
}

/** Input for `brain_apply`. */
export interface ApplyInput {
  session_id: string;
  memory_id?: string;
  memory_ids?: string[];
  applied_to_id?: string;
  problem?: string;
  synthesize?: SynthesizeIdeaInput;
}

/** Applied memory plus citation diagnostics and tags. */
export interface AppliedMemory extends TaggedMemory {
  citations: LinkedCitation[];
  authoritative_citation_count: number;
}

/** Result of `brain_apply`. */
export interface ApplyResult {
  memories: AppliedMemory[];
  edges: EdgeRecord[];
  synthesized: TaggedMemory | null;
  warnings: string[];
}

/** Input for `brain_forget`. */
export interface ForgetInput {
  memory_id?: string;
  memory_ids?: string[];
  all?: boolean;
  confirm_all?: boolean;
  scope?: string;
  hard?: boolean;
  reason?: string;
  force?: boolean;
}

/** Transparency receipt row returned by forget. */
export interface ForgetReceiptItem {
  id: string;
  title: string;
  content: string;
  mode: ForgetMode;
  reason: string | null;
  tags: string[];
}

/** Result of `brain_forget`. */
export interface ForgetResult {
  receipt: ForgetReceiptItem[];
  skipped_pinned: Array<{ id: string; title: string; content: string }>;
}

/** Result of `brain_save`. */
export interface SaveResult {
  memory: TaggedMemory;
  citations: LinkedCitation[];
  tags: string[];
  superseded: MemoryRecord | null;
  edges: EdgeRecord[];
}

/** Structured rejection returned when `brain_save` blocks thin content. */
export interface SaveRejection {
  saved: false;
  rejected: true;
  reason: "content_too_short";
  measured_non_url_chars: number;
  min_content_chars: number;
  has_link: boolean;
  message: string;
}
