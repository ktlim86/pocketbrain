import { randomUUID } from "node:crypto";
import type { Client, InValue } from "@libsql/client";
import {
  CANDIDATE_STATUS,
  COLD_START_MAX_VISIT_COUNT,
  COUNTER_INCREMENT_PER_SESSION,
  CROSS_DOMAIN_MAX_HOPS,
  CROSS_DOMAIN_MIN_HOPS,
  CROSS_DOMAIN_RELATIONS,
  DEFAULT_CONFIDENCE,
  DEFAULT_EDGE_WEIGHT,
  DEFAULT_SCOPE,
  DEFAULT_STATUS,
  IDEA_KIND,
  MECHANISM_KIND,
  PINNED_TRUE,
} from "./constants.js";
import {
  assertVerifiedAllowed,
  attachCitations,
  countAuthoritativeCitations,
  deleteCitationsForMemory,
  incomingHasAuthoritativeCitation,
  loadCitationsForMemories,
  loadCitationsForMemory,
} from "./citations.js";
import { loadConfig } from "./config.js";
import {
  attachTags,
  deleteTagsForMemory,
  loadTagsForMemories,
  loadTagsForMemory,
  memoryHasAllTags,
  normalizeTags,
  normalizeTagsWithinLimit,
  replaceTags,
} from "./tags.js";
import {
  assertSaveContentRichEnough,
  resolveMinContentChars,
} from "./save-guard.js";
import { openDatabase, rowToEdge, rowToMemory } from "./db.js";
import { toFtsMatchQuery } from "./fts.js";
import {
  blendedScore,
  bm25Relevance,
  candidateSqlLimit,
  inheritedBridgeScore,
  relevanceTied,
} from "./ranking.js";
import {
  computeMedianStrength,
  computeRelativeStrength,
  computeStrength,
} from "./strength.js";
import type {
  ApplyInput,
  ApplyResult,
  AppliedMemory,
  BridgeExplanation,
  CitationInput,
  DigestInput,
  DigestResult,
  EdgeInput,
  EdgeRecord,
  ForgetInput,
  ForgetResult,
  LinkedCitation,
  LinkInput,
  LinkResult,
  MemoryCounter,
  MemoryRecord,
  PocketBrainConfig,
  RecallInput,
  RecallResult,
  RecalledMemory,
  SaveMemoryInput,
  SaveResult,
  SynthesizeIdeaInput,
  TaggedMemory,
} from "./types.js";
import {
  normalizePinned,
  optionalIsoTimestamp,
  requireConfidence,
  requireKind,
  requireNonEmptyString,
  requireRelation,
  requireStatus,
} from "./validate.js";

/**
 * PocketBrain service: save, recall, digest, link, apply, and forget memories.
 */
export class PocketBrain {
  readonly config: PocketBrainConfig;
  readonly client: Client;

  /**
   * @param config - Resolved configuration.
   * @param client - Open libsql client with schema already applied.
   */
  constructor(config: PocketBrainConfig, client: Client) {
    this.config = config;
    this.client = client;
  }

  /**
   * Open a PocketBrain instance from config (file, env, or explicit object).
   *
   * @param config - Optional explicit config; otherwise loaded from disk/env.
   * @returns Ready-to-use PocketBrain instance.
   */
  static async open(config?: PocketBrainConfig): Promise<PocketBrain> {
    const resolved = config ?? loadConfig();
    const client = await openDatabase(resolved);
    return new PocketBrain(resolved, client);
  }

  /**
   * Close the underlying database client.
   */
  close(): void {
    this.client.close();
  }

  /**
   * Save a new memory, optionally superseding an older row and creating edges.
   *
   * @param input - Memory fields, optional citations, and optional graph links.
   * @returns Saved memory, linked citations, superseded predecessor, and edges.
   */
  async save(input: SaveMemoryInput): Promise<SaveResult> {
    const now = nowIso();
    const id = input.id?.trim() || randomUUID();
    const title = requireNonEmptyString(input.title, "title");
    const content = requireNonEmptyString(input.content, "content");
    assertSaveContentRichEnough(
      { ...input, content },
      resolveMinContentChars(this.config.save?.min_content_chars),
    );
    const kind = requireKind(input.kind);
    const status = input.status ? requireStatus(input.status) : DEFAULT_STATUS;
    const confidence = input.confidence
      ? requireConfidence(input.confidence)
      : DEFAULT_CONFIDENCE;
    const scope = input.scope?.trim() || DEFAULT_SCOPE;
    const pinned = normalizePinned(input.pinned);
    const summary = optionalTrimmed(input.summary);
    const domain = optionalTrimmed(input.domain);
    const metadataJson = serializeMetadata(input.metadata_json);
    const supersedesId = optionalTrimmed(input.supersedes_id);
    const validTo = optionalIsoTimestamp(input.valid_to, "valid_to");

    if (confidence === "verified") {
      await assertVerifiedAllowed(this.client, null, input.citations);
    }

    let superseded: MemoryRecord | null = null;
    if (supersedesId) {
      superseded = await this.getMemory(supersedesId);
      if (!superseded) {
        throw new Error(`supersedes_id ${supersedesId} was not found.`);
      }
    }

    await this.client.execute({
      sql: `INSERT INTO memories (
        id, title, content, summary, kind, domain, scope, status, confidence, pinned,
        visit_count, digested_count, applied_count, valid_from, valid_to, supersedes_id,
        created_at, updated_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)`,
      args: [
        id,
        title,
        content,
        summary,
        kind,
        domain,
        scope,
        status,
        confidence,
        pinned,
        now,
        validTo,
        supersedesId,
        now,
        now,
        metadataJson,
      ],
    });

    const citations = await attachCitations(this.client, id, input.citations, now);
    const tags = await attachTags(
      this.client,
      id,
      normalizeTagsWithinLimit(input.tags, this.config.save.max_tags),
      now,
    );

    const createdEdges: EdgeRecord[] = [];
    if (supersedesId && superseded) {
      await this.client.execute({
        sql: `UPDATE memories
              SET status = 'superseded', valid_to = ?, updated_at = ?
              WHERE id = ?`,
        args: [now, now, supersedesId],
      });
      createdEdges.push(
        await this.insertEdge({
          source_id: id,
          target_id: supersedesId,
          relation: "supersedes",
          note: "Preference or fact evolution",
        }),
      );
      superseded = await this.getMemory(supersedesId);
    }

    for (const edge of input.edges ?? []) {
      createdEdges.push(
        await this.insertEdge({
          ...edge,
          source_id: edge.source_id ?? id,
        }),
      );
      if (edge.relation === "contradicts") {
        await this.markRefuted(edge.target_id, now);
      }
    }

    const memory = await this.withTags(await this.requireMemory(id));
    return { memory, citations, tags, superseded, edges: createdEdges };
  }

  /**
   * Recall memories with FTS5 search, live strength ranking, and optional
   * cross-domain graph traversal.
   *
   * @param input - Query, filters, session, and recall flags.
   * @returns Ranked memories plus live median strength.
   */
  async recall(input: RecallInput): Promise<RecallResult> {
    const sessionId = requireNonEmptyString(input.session_id, "session_id");
    const query = input.query?.trim() ?? "";
    const requiredTags = normalizeTags(input.tags);
    const topK = input.top_k ?? this.config.recall.top_k;
    if (!Number.isInteger(topK) || topK <= 0) {
      throw new Error("top_k must be a positive integer.");
    }

    const now = nowIso();
    const medianStrength = await this.liveMedianStrength();
    const candidates = await this.searchCandidates(query, input, topK, requiredTags);
    const visible = candidates.filter((memory) =>
      this.isVisible(
        memory,
        input.include_history === true,
        input.include_refuted === true,
        input.verified_only === true,
        now,
      ),
    );
    const hasTextQuery = toFtsMatchQuery(query).length > 0;

    const ranked = visible
      .map((memory) => {
        const strength = computeStrength(memory, this.config.weights);
        const ftsRank = memoryFtsRank(memory);
        return {
          memory,
          strength,
          fts_rank: ftsRank,
          score: this.rankScore(hasTextQuery, ftsRank, strength),
          hops: 0,
          seedScore: 0,
          seedId: "",
        };
      })
      .sort((left, right) => compareRanked(left, right));

    const selected = selectWithColdStartAndPinned(ranked, topK);
    const bridgesById = new Map<string, BridgeExplanation[]>();

    if (input.cross_domain === true) {
      const expanded = await this.expandCrossDomain(
        selected.map((item) => ({ memory: item.memory, score: item.score })),
      );
      for (const extra of expanded.memories) {
        if (!selected.some((item) => item.memory.id === extra.memory.id)) {
          if (
            this.isVisible(
              extra.memory,
              input.include_history === true,
              input.include_refuted === true,
              input.verified_only === true,
              now,
            ) &&
            (await this.memoryMatchesTags(extra.memory.id, requiredTags))
          ) {
            const strength = computeStrength(extra.memory, this.config.weights);
            selected.push({
              memory: extra.memory,
              strength,
              fts_rank: null,
              score: extra.score,
              hops: extra.hops,
              seedScore: extra.seedScore,
              seedId: extra.seedId,
            });
          }
        }
      }
      for (const [id, bridges] of expanded.bridges) {
        bridgesById.set(id, bridges);
      }
    }

    const memories: Array<RecalledMemory & { score: number }> = [];
    const bumpedById = new Map<string, { memory: MemoryRecord; strength: number }>();
    for (const item of selected) {
      const bumped = await this.bumpCounter(item.memory.id, "visit", sessionId, now);
      const strength = computeStrength(bumped, this.config.weights);
      bumpedById.set(bumped.id, { memory: bumped, strength });
    }

    const seedScoreById = new Map<string, number>();
    for (const item of selected) {
      if (item.hops > 0) {
        continue;
      }
      const bumped = bumpedById.get(item.memory.id);
      if (!bumped) {
        continue;
      }
      seedScoreById.set(
        item.memory.id,
        this.rankScore(hasTextQuery, item.fts_rank, bumped.strength),
      );
    }

    const selectedIds = selected.map((item) => item.memory.id);
    const citationsById = await loadCitationsForMemories(this.client, selectedIds);
    const tagsById = await loadTagsForMemories(this.client, selectedIds);

    for (const item of selected) {
      const bumped = bumpedById.get(item.memory.id);
      if (!bumped) {
        continue;
      }
      const score =
        item.hops > 0
          ? inheritedBridgeScore(
              seedScoreById.get(item.seedId) ?? item.seedScore,
              item.hops,
              bumped.strength,
              this.config.recall.strength_boost,
            )
          : this.rankScore(hasTextQuery, item.fts_rank, bumped.strength);
      const citations = citationsById.get(bumped.memory.id) ?? [];
      memories.push({
        ...bumped.memory,
        tags: tagsById.get(bumped.memory.id) ?? [],
        strength: bumped.strength,
        relative_strength: computeRelativeStrength(bumped.strength, medianStrength),
        fts_rank: item.fts_rank,
        bridges: bridgesById.get(bumped.memory.id) ?? [],
        citations,
        authoritative_citation_count: citations.filter((citation) => citation.authoritative)
          .length,
        score,
      });
    }

    memories.sort((left, right) => compareRanked(left, right));

    return {
      query,
      top_k: topK,
      median_strength: medianStrength,
      memories: memories.map((item) => omitScore(item)),
    };
  }

  /**
   * Distill raw saved memories into takeaways, optional content, and citations.
   *
   * @param input - Digest payload.
   * @returns Updated memories and a transparency receipt.
   */
  async digest(input: DigestInput): Promise<DigestResult> {
    const sessionId = requireNonEmptyString(input.session_id, "session_id");
    const ids = collectMemoryIds(input);
    if (ids.length === 0) {
      throw new Error("memory_id or memory_ids is required.");
    }

    const now = nowIso();
    const confidence = input.confidence ? requireConfidence(input.confidence) : undefined;

    for (const id of ids) {
      await this.requireMemory(id);
      await attachCitations(this.client, id, input.citations, now);
      if (input.tags !== undefined) {
        await replaceTags(
          this.client,
          id,
          normalizeTagsWithinLimit(input.tags, this.config.save.max_tags),
          now,
        );
      }
      if (confidence === "verified") {
        await assertVerifiedAllowed(this.client, id, input.citations);
      }
      await this.applyDigestUpdates(id, input, now);
      if (confidence) {
        await this.client.execute({
          sql: `UPDATE memories SET confidence = ?, updated_at = ? WHERE id = ?`,
          args: [confidence, now, id],
        });
      }
      await this.bumpCounter(id, "digest", sessionId, now);
    }

    const memories: TaggedMemory[] = [];
    const receipt: DigestResult["receipt"] = [];
    for (const id of ids) {
      const memory = await this.withTags(await this.requireMemory(id));
      memories.push(memory);
      receipt.push({
        id: memory.id,
        title: memory.title,
        content: memory.content,
        summary: memory.summary,
        confidence: memory.confidence,
        authoritative_citation_count: await countAuthoritativeCitations(this.client, id),
        tags: memory.tags,
      });
    }

    return { memories, receipt };
  }

  /**
   * Link existing memories with edges and optionally propose a candidate idea.
   *
   * @param input - Link payload.
   * @returns Linked memories, created edges, optional synthesis, and receipt.
   */
  async link(input: LinkInput): Promise<LinkResult> {
    const ids = collectMemoryIds(input);
    if (ids.length === 0 && !input.synthesize) {
      throw new Error("memory_id, memory_ids, or synthesize is required.");
    }

    const now = nowIso();
    for (const id of ids) {
      await this.requireMemory(id);
    }

    const createdEdges: EdgeRecord[] = [];
    for (const edge of input.edges ?? []) {
      const sourceId = edge.source_id ?? ids[0];
      if (!sourceId) {
        throw new Error("edge source_id is required when no memory_id is set.");
      }
      createdEdges.push(await this.insertEdge({ ...edge, source_id: sourceId }));
      if (edge.relation === "contradicts") {
        await this.markRefuted(edge.target_id, now);
      }
    }

    let synthesized: TaggedMemory | null = null;
    if (input.synthesize) {
      synthesized = await this.synthesizeIdea(input.synthesize, ids, createdEdges);
    }

    const receiptMemories: TaggedMemory[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const memory = await this.withTags(await this.requireMemory(id));
      receiptMemories.push(memory);
      seen.add(id);
    }
    for (const edge of createdEdges) {
      for (const relatedId of [edge.source_id, edge.target_id]) {
        if (seen.has(relatedId)) {
          continue;
        }
        receiptMemories.push(await this.withTags(await this.requireMemory(relatedId)));
        seen.add(relatedId);
      }
    }
    if (synthesized && !seen.has(synthesized.id)) {
      receiptMemories.push(synthesized);
    }

    return {
      memories: receiptMemories,
      edges: createdEdges,
      synthesized,
      receipt: {
        memories: receiptMemories.map((memory) => ({
          id: memory.id,
          title: memory.title,
          content: memory.content,
          status: memory.status,
          confidence: memory.confidence,
          tags: memory.tags,
        })),
        edges: createdEdges.map((edge) => ({
          id: edge.id,
          source_id: edge.source_id,
          target_id: edge.target_id,
          relation: edge.relation,
          weight: edge.weight,
          note: edge.note,
        })),
      },
    };
  }

  /**
   * Record that processed memories were applied to a real problem.
   *
   * @param input - Apply payload.
   * @returns Affected memories, edges, optional synthesis, and warnings.
   */
  async apply(input: ApplyInput): Promise<ApplyResult> {
    const sessionId = requireNonEmptyString(input.session_id, "session_id");
    const ids = collectMemoryIds(input);
    if (ids.length === 0) {
      throw new Error("memory_id or memory_ids is required.");
    }

    const now = nowIso();
    const createdEdges: EdgeRecord[] = [];
    for (const id of ids) {
      await this.requireMemory(id);
      await this.bumpCounter(id, "apply", sessionId, now);
    }

    if (input.applied_to_id) {
      const sourceId = ids[0];
      if (!sourceId) {
        throw new Error("memory_id is required to record an applied_to edge.");
      }
      await this.requireMemory(input.applied_to_id);
      createdEdges.push(
        await this.insertEdge({
          source_id: sourceId,
          target_id: input.applied_to_id,
          relation: "applied_to",
          note: input.problem ?? "Applied to solve a problem",
        }),
      );
    }

    let synthesized: TaggedMemory | null = null;
    if (input.synthesize) {
      synthesized = await this.synthesizeIdea(input.synthesize, ids, createdEdges);
    }

    const citationsById = await loadCitationsForMemories(this.client, ids);
    const tagsById = await loadTagsForMemories(this.client, ids);
    const memories: AppliedMemory[] = [];
    const warnings: string[] = [];
    for (const id of ids) {
      const memory = await this.requireMemory(id);
      const citations = citationsById.get(id) ?? [];
      const authoritative = citations.filter((citation) => citation.authoritative).length;
      memories.push({
        ...memory,
        tags: tagsById.get(id) ?? [],
        citations,
        authoritative_citation_count: authoritative,
      });
      if (memory.confidence === "unverified" || authoritative === 0) {
        warnings.push(
          `Memory ${memory.id} ("${memory.title}") is unverified or has zero authoritative citations.`,
        );
      }
    }

    return { memories, edges: createdEdges, synthesized, warnings };
  }

  /**
   * Manually forget memories by soft-archiving or hard-deleting them.
   * There is no automatic background pruning.
   *
   * @param input - Targeted ids or confirmed all-records forget.
   * @returns Receipt of every forgotten memory and any skipped pinned rows.
   */
  async forget(input: ForgetInput): Promise<ForgetResult> {
    const hard = input.hard === true;
    const force = input.force === true;
    const reason = optionalTrimmed(input.reason);
    const mode = hard ? "hard" : "soft";
    const targets = await this.resolveForgetTargets(input);

    const skippedPinned: ForgetResult["skipped_pinned"] = [];
    const forgotten: MemoryRecord[] = [];

    for (const memory of targets) {
      if (memory.pinned === PINNED_TRUE && !force) {
        if (input.all === true) {
          skippedPinned.push({
            id: memory.id,
            title: memory.title,
            content: memory.content,
          });
          continue;
        }
        throw new Error(
          `Memory ${memory.id} is pinned. Pass force: true to forget a pinned memory.`,
        );
      }
      forgotten.push(memory);
    }

    const now = nowIso();
    const receipt: ForgetResult["receipt"] = [];
    for (const memory of forgotten) {
      receipt.push({
        id: memory.id,
        title: memory.title,
        content: memory.content,
        mode,
        reason,
        tags: await loadTagsForMemory(this.client, memory.id),
      });
      if (hard) {
        await this.hardDeleteMemory(memory.id);
      } else {
        await this.softForgetMemory(memory, reason, now);
      }
    }

    return { receipt, skipped_pinned: skippedPinned };
  }

  /**
   * Load one memory by id.
   *
   * @param id - Memory id.
   * @returns Memory or null.
   */
  async getMemory(id: string): Promise<MemoryRecord | null> {
    const result = await this.client.execute({
      sql: "SELECT * FROM memories WHERE id = ?",
      args: [id],
    });
    const row = result.rows[0];
    return row ? rowToMemory(row) : null;
  }

  /**
   * Load all edges incident to a memory.
   *
   * @param memoryId - Memory id.
   * @returns Edges where the memory is source or target.
   */
  async getEdgesFor(memoryId: string): Promise<EdgeRecord[]> {
    const result = await this.client.execute({
      sql: "SELECT * FROM edges WHERE source_id = ? OR target_id = ?",
      args: [memoryId, memoryId],
    });
    return result.rows.map(rowToEdge);
  }

  /**
   * Load citations linked to one memory.
   *
   * @param memoryId - Memory id.
   * @returns Linked citations.
   */
  async getCitationsFor(memoryId: string): Promise<LinkedCitation[]> {
    return loadCitationsForMemory(this.client, memoryId);
  }

  /**
   * Compute live median strength across currently active memories.
   *
   * @returns Median strength, or 0 when no active memories exist.
   */
  async liveMedianStrength(): Promise<number> {
    const result = await this.client.execute(
      "SELECT visit_count, digested_count, applied_count FROM memories WHERE status = 'active'",
    );
    const strengths = result.rows.map((row) =>
      computeStrength(
        {
          visit_count: Number(row.visit_count),
          digested_count: Number(row.digested_count),
          applied_count: Number(row.applied_count),
        },
        this.config.weights,
      ),
    );
    return computeMedianStrength(strengths);
  }

  /**
   * Search FTS or list memories when the query is empty, applying filters.
   */
  private async searchCandidates(
    query: string,
    input: RecallInput,
    topK: number,
    requiredTags: string[],
  ): Promise<Array<MemoryRecord & { fts_rank?: number | null }>> {
    const filters: string[] = [];
    const args: InValue[] = [];
    if (input.scope) {
      filters.push("(m.scope = ? OR m.scope = ?)");
      args.push(input.scope, DEFAULT_SCOPE);
    }
    if (input.kind) {
      filters.push("m.kind = ?");
      args.push(requireKind(input.kind));
    }
    if (input.domain) {
      filters.push("m.domain = ?");
      args.push(input.domain);
    }
    if (requiredTags.length > 0) {
      const placeholders = requiredTags.map(() => "?").join(", ");
      filters.push(`(
        SELECT COUNT(DISTINCT t.name)
        FROM memory_tags mt
        JOIN tags t ON t.id = mt.tag_id
        WHERE mt.memory_id = m.id AND t.name IN (${placeholders})
      ) = ?`);
      args.push(...requiredTags, requiredTags.length);
    }
    const where = filters.length > 0 ? `AND ${filters.join(" AND ")}` : "";
    const match = toFtsMatchQuery(query);

    if (match.length === 0) {
      const result = await this.client.execute({
        sql: `SELECT m.*, NULL AS fts_rank FROM memories m WHERE 1 = 1 ${where}`,
        args,
      });
      return result.rows.map((row) =>
        Object.assign(rowToMemory(row), { fts_rank: null }),
      );
    }

    const limit = candidateSqlLimit(this.config.recall.candidate_limit, topK);
    const result = await this.client.execute({
      sql: `SELECT m.*, bm25(memories_fts) AS fts_rank
            FROM memories_fts
            JOIN memories m ON m.rowid = memories_fts.rowid
            WHERE memories_fts MATCH ? ${where}
            ORDER BY bm25(memories_fts) ASC
            LIMIT ?`,
      args: [match, ...args, limit],
    });
    return result.rows.map((row) =>
      Object.assign(rowToMemory(row), {
        fts_rank: row.fts_rank === null ? null : Number(row.fts_rank),
      }),
    );
  }

  /**
   * Decide whether a memory may appear in recall results.
   */
  private isVisible(
    memory: MemoryRecord,
    includeHistory: boolean,
    includeRefuted: boolean,
    verifiedOnly: boolean,
    now: string,
  ): boolean {
    if (!includeHistory && (memory.status === "superseded" || memory.status === "archived")) {
      return false;
    }
    if (!includeHistory && memory.valid_to !== null && memory.valid_to <= now) {
      return false;
    }
    if (!includeRefuted && memory.confidence === "refuted") {
      return false;
    }
    if (verifiedOnly && memory.confidence !== "verified") {
      return false;
    }
    return true;
  }

  /**
   * Traverse 1–2 hops across mechanism nodes and cross-domain relations.
   */
  private async expandCrossDomain(
    seeds: Array<{ memory: MemoryRecord; score: number }>,
  ): Promise<{
    memories: Array<{
      memory: MemoryRecord;
      score: number;
      hops: number;
      seedScore: number;
      seedId: string;
    }>;
    bridges: Map<string, BridgeExplanation[]>;
  }> {
    const found = new Map<
      string,
      {
        memory: MemoryRecord;
        score: number;
        hops: number;
        seedScore: number;
        seedId: string;
      }
    >();
    const bridges = new Map<string, BridgeExplanation[]>();
    const seedIds = new Set(seeds.map((seed) => seed.memory.id));
    let frontier: Array<{
      memory: MemoryRecord;
      seedScore: number;
      hops: number;
      seedId: string;
    }> = seeds.map((seed) => ({
      memory: seed.memory,
      seedScore: seed.score,
      hops: 0,
      seedId: seed.memory.id,
    }));

    for (let hop = CROSS_DOMAIN_MIN_HOPS; hop <= CROSS_DOMAIN_MAX_HOPS; hop += 1) {
      const nextFrontier: Array<{
        memory: MemoryRecord;
        seedScore: number;
        hops: number;
        seedId: string;
      }> = [];
      for (const node of frontier) {
        const neighbors = await this.crossDomainNeighbors(node.memory);
        for (const neighbor of neighbors) {
          if (seedIds.has(neighbor.memory.id) && hop === 1) {
            // Still record the bridge explanation on the seed when useful.
          }
          const explanation = buildBridgeExplanation(node.memory, neighbor, hop);
          const existing = bridges.get(neighbor.memory.id) ?? [];
          existing.push(explanation);
          bridges.set(neighbor.memory.id, existing);

          const extraStrength = computeStrength(neighbor.memory, this.config.weights);
          const inherited = inheritedBridgeScore(
            node.seedScore,
            hop,
            extraStrength,
            this.config.recall.strength_boost,
          );
          const previous = found.get(neighbor.memory.id);
          if (!seedIds.has(neighbor.memory.id)) {
            if (!previous || inherited > previous.score) {
              found.set(neighbor.memory.id, {
                memory: neighbor.memory,
                score: inherited,
                hops: hop,
                seedScore: node.seedScore,
                seedId: node.seedId,
              });
            }
          }

          const alreadyQueued = nextFrontier.some(
            (item) => item.memory.id === neighbor.memory.id,
          );
          if (!seedIds.has(neighbor.memory.id) && !previous) {
            nextFrontier.push({
              memory: neighbor.memory,
              seedScore: node.seedScore,
              hops: hop,
              seedId: node.seedId,
            });
          } else if (
            neighbor.memory.kind === MECHANISM_KIND &&
            !alreadyQueued
          ) {
            nextFrontier.push({
              memory: neighbor.memory,
              seedScore: node.seedScore,
              hops: hop,
              seedId: node.seedId,
            });
            if (!seedIds.has(neighbor.memory.id) && !found.has(neighbor.memory.id)) {
              found.set(neighbor.memory.id, {
                memory: neighbor.memory,
                score: inherited,
                hops: hop,
                seedScore: node.seedScore,
                seedId: node.seedId,
              });
            }
          }
        }
      }
      frontier = nextFrontier;
    }

    return { memories: [...found.values()], bridges };
  }

  /**
   * Rank score for a candidate: blended relevance when a text query is present,
   * otherwise live strength alone.
   */
  private rankScore(
    hasTextQuery: boolean,
    ftsRank: number | null,
    strength: number,
  ): number {
    if (!hasTextQuery) {
      return strength;
    }
    return blendedScore(
      bm25Relevance(ftsRank),
      strength,
      this.config.recall.strength_boost,
    );
  }

  /**
   * Find neighbors reachable through mechanism nodes or cross-domain edges.
   */
  private async crossDomainNeighbors(node: MemoryRecord): Promise<
    Array<{
      memory: MemoryRecord;
      relation: EdgeRecord["relation"] | "mechanism";
      edge: EdgeRecord;
    }>
  > {
    const edges = await this.getEdgesFor(node.id);
    const neighbors: Array<{
      memory: MemoryRecord;
      relation: EdgeRecord["relation"] | "mechanism";
      edge: EdgeRecord;
    }> = [];

    for (const edge of edges) {
      const otherId = edge.source_id === node.id ? edge.target_id : edge.source_id;
      const other = await this.getMemory(otherId);
      if (!other) {
        continue;
      }
      const crossRelation = CROSS_DOMAIN_RELATIONS.includes(
        edge.relation as (typeof CROSS_DOMAIN_RELATIONS)[number],
      );
      const mechanismHop =
        node.kind === MECHANISM_KIND || other.kind === MECHANISM_KIND;
      if (!crossRelation && !mechanismHop) {
        continue;
      }
      neighbors.push({
        memory: other,
        relation: mechanismHop && !crossRelation ? "mechanism" : edge.relation,
        edge,
      });
    }
    return neighbors;
  }

  /**
   * Apply digest-mode summary / takeaway / content updates.
   */
  private async applyDigestUpdates(
    id: string,
    input: DigestInput,
    now: string,
  ): Promise<void> {
    const summary = optionalTrimmed(input.summary) ?? optionalTrimmed(input.takeaways);
    const content = optionalTrimmed(input.content);
    if (!summary && !content) {
      return;
    }
    if (summary && content) {
      await this.client.execute({
        sql: `UPDATE memories SET summary = ?, content = ?, updated_at = ? WHERE id = ?`,
        args: [summary, content, now, id],
      });
      return;
    }
    if (summary) {
      await this.client.execute({
        sql: `UPDATE memories SET summary = ?, updated_at = ? WHERE id = ?`,
        args: [summary, now, id],
      });
      return;
    }
    await this.client.execute({
      sql: `UPDATE memories SET content = ?, updated_at = ? WHERE id = ?`,
      args: [content, now, id],
    });
  }

  /**
   * Persist a synthesized idea. Hypotheses default to candidate + unverified.
   */
  private async synthesizeIdea(
    spec: SynthesizeIdeaInput,
    sourceIds: string[],
    createdEdges: EdgeRecord[],
  ): Promise<TaggedMemory> {
    const approved = spec.approved === true;
    const citations = spec.citations;
    const canVerify = approved && incomingHasAuthoritativeCitation(citations);
    const saved = await this.save({
      title: spec.title,
      content: spec.content,
      summary: spec.summary,
      kind: IDEA_KIND,
      status: canVerify ? DEFAULT_STATUS : CANDIDATE_STATUS,
      domain: spec.domain,
      scope: spec.scope,
      confidence: canVerify ? "verified" : "unverified",
      citations,
      tags: spec.tags,
      allow_short: true,
    });

    const parentIds = spec.parent_ids.length > 0 ? spec.parent_ids : sourceIds;
    for (const parentId of parentIds) {
      const parent = await this.requireMemory(parentId);
      const relation =
        parent.kind === MECHANISM_KIND ? "mechanism_bridge" : "inspires";
      createdEdges.push(
        await this.insertEdge({
          source_id: parentId,
          target_id: saved.memory.id,
          relation,
          note: "Cross-domain synthesis",
        }),
      );
    }
    return saved.memory;
  }

  /**
   * Attach normalized tags to a memory row.
   *
   * @param memory - Memory record loaded from SQLite.
   * @returns Memory plus its current tags.
   */
  private async withTags(memory: MemoryRecord): Promise<TaggedMemory> {
    return {
      ...memory,
      tags: await loadTagsForMemory(this.client, memory.id),
    };
  }

  /**
   * Return true when a memory has every requested normalized tag.
   *
   * @param memoryId - Memory id.
   * @param requiredTags - Normalized tags that must all be present.
   * @returns Whether the memory matches the AND tag filter.
   */
  private async memoryMatchesTags(
    memoryId: string,
    requiredTags: string[],
  ): Promise<boolean> {
    if (requiredTags.length === 0) {
      return true;
    }
    return memoryHasAllTags(await loadTagsForMemory(this.client, memoryId), requiredTags);
  }

  /**
   * Resolve forget targets from explicit ids or a confirmed all-records request.
   */
  private async resolveForgetTargets(input: ForgetInput): Promise<MemoryRecord[]> {
    const ids = collectMemoryIds(input);
    if (input.all === true) {
      if (input.confirm_all !== true) {
        throw new Error(
          "brain_forget all: true requires confirm_all: true so the brain cannot be wiped accidentally.",
        );
      }
      if (ids.length > 0) {
        throw new Error("Pass either memory_id/memory_ids or all: true, not both.");
      }
      const scope = optionalTrimmed(input.scope);
      const result = scope
        ? await this.client.execute({
            sql: "SELECT * FROM memories WHERE scope = ?",
            args: [scope],
          })
        : await this.client.execute("SELECT * FROM memories");
      return result.rows.map(rowToMemory);
    }

    if (ids.length === 0) {
      throw new Error("memory_id, memory_ids, or all: true is required.");
    }
    const memories: MemoryRecord[] = [];
    for (const id of ids) {
      memories.push(await this.requireMemory(id));
    }
    return memories;
  }

  /**
   * Soft-forget a memory by archiving it and setting valid_to.
   */
  private async softForgetMemory(
    memory: MemoryRecord,
    reason: string | null,
    now: string,
  ): Promise<void> {
    const metadataJson = mergeForgetReason(memory.metadata_json, reason);
    await this.client.execute({
      sql: `UPDATE memories
            SET status = 'archived', valid_to = ?, metadata_json = ?, updated_at = ?
            WHERE id = ?`,
      args: [now, metadataJson, now, memory.id],
    });
  }

  /**
   * Permanently delete a memory and its edges, citations, and FTS row.
   */
  private async hardDeleteMemory(id: string): Promise<void> {
    await deleteCitationsForMemory(this.client, id);
    await deleteTagsForMemory(this.client, id);
    await this.client.execute({
      sql: "DELETE FROM edges WHERE source_id = ? OR target_id = ?",
      args: [id, id],
    });
    await this.client.execute({
      sql: "DELETE FROM memories WHERE id = ?",
      args: [id],
    });
  }

  /**
   * Increment a counter by at most +1 for the given session_id.
   */
  private async bumpCounter(
    id: string,
    counter: MemoryCounter,
    sessionId: string,
    now: string,
  ): Promise<MemoryRecord> {
    const memory = await this.requireMemory(id);
    const lastSession = lastSessionFor(memory, counter);
    if (lastSession === sessionId) {
      return memory;
    }

    const countColumn = countColumnFor(counter);
    const sessionColumn = sessionColumnFor(counter);
    const timestampColumn = timestampColumnFor(counter);
    await this.client.execute({
      sql: `UPDATE memories
            SET ${countColumn} = ${countColumn} + ?,
                ${sessionColumn} = ?,
                ${timestampColumn} = ?,
                updated_at = ?
            WHERE id = ?`,
      args: [COUNTER_INCREMENT_PER_SESSION, sessionId, now, now, id],
    });
    return this.requireMemory(id);
  }

  /**
   * Insert an edge row.
   */
  private async insertEdge(input: EdgeInput & { source_id: string }): Promise<EdgeRecord> {
    const sourceId = requireNonEmptyString(input.source_id, "source_id");
    const targetId = requireNonEmptyString(input.target_id, "target_id");
    const relation = requireRelation(input.relation);
    await this.requireMemory(sourceId);
    await this.requireMemory(targetId);
    const id = randomUUID();
    const createdAt = nowIso();
    const weight = input.weight ?? DEFAULT_EDGE_WEIGHT;
    const note = optionalTrimmed(input.note);
    await this.client.execute({
      sql: `INSERT INTO edges (id, source_id, target_id, relation, weight, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [id, sourceId, targetId, relation, weight, note, createdAt],
    });
    return {
      id,
      source_id: sourceId,
      target_id: targetId,
      relation,
      weight,
      note,
      created_at: createdAt,
    };
  }

  /**
   * Mark a memory as refuted after a contradiction.
   */
  private async markRefuted(id: string, now: string): Promise<void> {
    await this.requireMemory(id);
    await this.client.execute({
      sql: `UPDATE memories SET confidence = 'refuted', updated_at = ? WHERE id = ?`,
      args: [now, id],
    });
  }

  /**
   * Load a memory or throw when it is missing.
   */
  private async requireMemory(id: string): Promise<MemoryRecord> {
    const memory = await this.getMemory(id);
    if (!memory) {
      throw new Error(`Memory ${id} was not found.`);
    }
    return memory;
  }
}

/**
 * Current UTC timestamp in ISO-8601 form.
 *
 * @returns ISO timestamp.
 */
export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Trim an optional string, returning null when empty.
 */
function optionalTrimmed(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/**
 * Serialize optional metadata to JSON text.
 */
function serializeMetadata(
  value: string | Record<string, unknown> | undefined,
): string | null {
  if (value === undefined) {
    return null;
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

/**
 * Merge a forget reason into metadata_json without clobbering existing keys.
 */
function mergeForgetReason(
  metadataJson: string | null,
  reason: string | null,
): string | null {
  if (!reason) {
    return metadataJson;
  }
  let parsed: Record<string, unknown> = {};
  if (metadataJson) {
    try {
      const value = JSON.parse(metadataJson) as unknown;
      if (value !== null && typeof value === "object" && !Array.isArray(value)) {
        parsed = { ...(value as Record<string, unknown>) };
      } else {
        parsed = { previous_metadata: value };
      }
    } catch {
      parsed = { previous_metadata: metadataJson };
    }
  }
  parsed.forget_reason = reason;
  return JSON.stringify(parsed);
}

/**
 * Collect unique memory ids from a tool payload.
 */
function collectMemoryIds(input: {
  memory_id?: string;
  memory_ids?: string[];
}): string[] {
  const ids = new Set<string>();
  if (input.memory_id) {
    ids.add(input.memory_id);
  }
  for (const id of input.memory_ids ?? []) {
    ids.add(id);
  }
  return [...ids];
}

/**
 * Read the last session id for a counter.
 */
function lastSessionFor(memory: MemoryRecord, counter: MemoryCounter): string | null {
  if (counter === "visit") {
    return memory.last_visit_session_id;
  }
  if (counter === "digest") {
    return memory.last_digest_session_id;
  }
  return memory.last_apply_session_id;
}

/**
 * Map a counter name to its count column.
 */
function countColumnFor(counter: MemoryCounter): string {
  if (counter === "visit") {
    return "visit_count";
  }
  if (counter === "digest") {
    return "digested_count";
  }
  return "applied_count";
}

/**
 * Map a counter name to its last-session column.
 */
function sessionColumnFor(counter: MemoryCounter): string {
  if (counter === "visit") {
    return "last_visit_session_id";
  }
  if (counter === "digest") {
    return "last_digest_session_id";
  }
  return "last_apply_session_id";
}

/**
 * Map a counter name to its last-timestamp column.
 */
function timestampColumnFor(counter: MemoryCounter): string {
  if (counter === "visit") {
    return "last_visited_at";
  }
  if (counter === "digest") {
    return "last_digested_at";
  }
  return "last_applied_at";
}

/**
 * Drop the internal ranking score before returning a recalled memory.
 *
 * @param item - Recalled memory plus blended score.
 * @returns Public recalled memory.
 */
function omitScore(item: RecalledMemory & { score: number }): RecalledMemory {
  const { score: _score, ...memory } = item;
  void _score;
  return memory;
}

/**
 * Read an attached FTS rank from a search candidate.
 */
function memoryFtsRank(
  memory: MemoryRecord & { fts_rank?: number | null },
): number | null {
  return memory.fts_rank ?? null;
}

/**
 * Sort by blended score descending, then by FTS rank (lower bm25 is better).
 */
function compareRanked(
  left: { score: number; strength: number; fts_rank: number | null },
  right: { score: number; strength: number; fts_rank: number | null },
): number {
  if (left.fts_rank !== null && right.fts_rank !== null) {
    const leftRelevance = bm25Relevance(left.fts_rank);
    const rightRelevance = bm25Relevance(right.fts_rank);
    if (
      relevanceTied(leftRelevance, rightRelevance) &&
      right.strength !== left.strength
    ) {
      return right.strength - left.strength;
    }
  }
  if (right.score !== left.score) {
    return right.score - left.score;
  }
  if (right.strength !== left.strength) {
    return right.strength - left.strength;
  }
  const leftRank = left.fts_rank ?? 0;
  const rightRank = right.fts_rank ?? 0;
  return leftRank - rightRank;
}

/**
 * Take top_k ranked memories, then append matching cold-start and pinned
 * memories that would otherwise be hidden by the cutoff.
 */
function selectWithColdStartAndPinned<T extends { memory: MemoryRecord }>(
  ranked: T[],
  topK: number,
): T[] {
  const selected = ranked.slice(0, topK);
  const selectedIds = new Set(selected.map((item) => item.memory.id));
  for (const item of ranked) {
    if (selectedIds.has(item.memory.id)) {
      continue;
    }
    const coldStart = item.memory.visit_count <= COLD_START_MAX_VISIT_COUNT;
    const pinned = item.memory.pinned === PINNED_TRUE;
    if (coldStart || pinned) {
      selected.push(item);
      selectedIds.add(item.memory.id);
    }
  }
  return selected;
}

/**
 * Build a human-readable explanation of a cross-domain hop.
 */
function buildBridgeExplanation(
  from: MemoryRecord,
  neighbor: {
    memory: MemoryRecord;
    relation: EdgeRecord["relation"] | "mechanism";
  },
  hops: number,
): BridgeExplanation {
  const viaMechanism =
    from.kind === MECHANISM_KIND
      ? from
      : neighbor.memory.kind === MECHANISM_KIND
        ? neighbor.memory
        : null;
  const fromDomain = from.domain ?? "unknown";
  const toDomain = neighbor.memory.domain ?? "unknown";
  const viaText = viaMechanism
    ? `shared mechanism "${viaMechanism.title}"`
    : `relation ${neighbor.relation}`;
  return {
    hops,
    from_id: from.id,
    from_title: from.title,
    from_domain: from.domain,
    via_id: viaMechanism?.id ?? null,
    via_title: viaMechanism?.title ?? null,
    relation: neighbor.relation,
    explanation: `Mapped ${fromDomain} concept "${from.title}" to ${toDomain} concept "${neighbor.memory.title}" via ${viaText}.`,
  };
}

/** Re-export citation input type for callers that import from brain. */
export type { CitationInput };
