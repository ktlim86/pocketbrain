/**
 * SQLite schema for PocketBrain 1.1.0.
 * Core v1 tables stay intact: memories, memories_fts, edges.
 * 1.1.0 adds citations and memory_citations without rewriting existing rows.
 * FTS5 stays in sync through AFTER INSERT / UPDATE / DELETE triggers.
 */

/** Idempotent DDL statements applied on every open. */
export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    summary TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('concept','note','preference','task','idea','mechanism','rule')),
    domain TEXT,
    scope TEXT NOT NULL DEFAULT 'global',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','superseded','archived','candidate')),
    confidence TEXT NOT NULL DEFAULT 'unverified' CHECK (confidence IN ('unverified','verified','refuted')),
    pinned INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    visit_count INTEGER NOT NULL DEFAULT 0,
    digested_count INTEGER NOT NULL DEFAULT 0,
    applied_count INTEGER NOT NULL DEFAULT 0,
    last_visit_session_id TEXT,
    last_digest_session_id TEXT,
    last_apply_session_id TEXT,
    valid_from TEXT,
    valid_to TEXT,
    supersedes_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    last_visited_at TEXT,
    last_digested_at TEXT,
    last_applied_at TEXT,
    metadata_json TEXT,
    embedding BLOB
  )`,
  `CREATE INDEX IF NOT EXISTS idx_memories_scope ON memories(scope)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_kind ON memories(kind)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_domain ON memories(domain)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_status ON memories(status)`,
  `CREATE INDEX IF NOT EXISTS idx_memories_confidence ON memories(confidence)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
    title,
    content,
    summary,
    domain,
    kind,
    content='memories',
    content_rowid='rowid',
    tokenize = 'porter unicode61'
  )`,
  `CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
    INSERT INTO memories_fts(rowid, title, content, summary, domain, kind)
    VALUES (new.rowid, new.title, new.content, new.summary, new.domain, new.kind);
  END`,
  `CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content, summary, domain, kind)
    VALUES ('delete', old.rowid, old.title, old.content, old.summary, old.domain, old.kind);
  END`,
  `CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
    INSERT INTO memories_fts(memories_fts, rowid, title, content, summary, domain, kind)
    VALUES ('delete', old.rowid, old.title, old.content, old.summary, old.domain, old.kind);
    INSERT INTO memories_fts(rowid, title, content, summary, domain, kind)
    VALUES (new.rowid, new.title, new.content, new.summary, new.domain, new.kind);
  END`,
  `CREATE TABLE IF NOT EXISTS edges (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    relation TEXT NOT NULL CHECK (relation IN (
      'relates_to','mechanism_bridge','analogous_to','inspires',
      'supports','contradicts','supersedes','applied_to'
    )),
    weight REAL NOT NULL DEFAULT 1.0,
    note TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (source_id) REFERENCES memories(id),
    FOREIGN KEY (target_id) REFERENCES memories(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source_id)`,
  `CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target_id)`,
  `CREATE INDEX IF NOT EXISTS idx_edges_relation ON edges(relation)`,
  `CREATE TABLE IF NOT EXISTS citations (
    id TEXT PRIMARY KEY,
    source_url TEXT,
    source_title TEXT,
    source_type TEXT NOT NULL CHECK (source_type IN (
      'web','paper','official_docs','repo_code','conversation','image_paste','user_stated'
    )),
    author TEXT,
    published_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_citations_source_url
     ON citations(source_url) WHERE source_url IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS memory_citations (
    id TEXT PRIMARY KEY,
    memory_id TEXT NOT NULL,
    citation_id TEXT NOT NULL,
    quote TEXT,
    retrieved_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (memory_id, citation_id),
    FOREIGN KEY (memory_id) REFERENCES memories(id),
    FOREIGN KEY (citation_id) REFERENCES citations(id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_memory_citations_memory ON memory_citations(memory_id)`,
  `CREATE INDEX IF NOT EXISTS idx_memory_citations_citation ON memory_citations(citation_id)`,
];
