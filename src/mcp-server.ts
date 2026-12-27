import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { PocketBrain } from "./brain.js";
import {
  CITATION_SOURCE_TYPES,
  EDGE_RELATIONS,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MEMORY_CONFIDENCES,
  MEMORY_KINDS,
  MEMORY_STATUSES,
} from "./constants.js";
import { ThinContentError } from "./save-guard.js";
import type {
  ApplyInput,
  DigestInput,
  ForgetInput,
  LinkInput,
  RecallInput,
  SaveMemoryInput,
} from "./types.js";

const edgeSchema = z.object({
  source_id: z.string().optional(),
  target_id: z.string(),
  relation: z.enum(EDGE_RELATIONS),
  weight: z.number().optional(),
  note: z.string().optional(),
});

const citationSchema = z.object({
  source_url: z.string().optional(),
  source_title: z.string().optional(),
  source_type: z.enum(CITATION_SOURCE_TYPES),
  author: z.string().optional(),
  published_at: z.string().optional(),
  quote: z.string().optional(),
  retrieved_at: z.string().optional(),
});

const synthesizeSchema = z.object({
  title: z.string(),
  content: z.string(),
  summary: z.string().optional(),
  domain: z.string().optional(),
  scope: z.string().optional(),
  parent_ids: z.array(z.string()),
  citations: z.array(citationSchema).optional(),
  tags: z.array(z.string()).optional(),
  approved: z.boolean().optional(),
});

/**
 * Create an MCP server that exposes the six PocketBrain tools.
 *
 * @param brain - Open PocketBrain instance.
 * @returns Configured MCP server.
 */
export function createPocketBrainMcpServer(brain: PocketBrain): McpServer {
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });

  server.registerTool(
    "brain_save",
    {
      description:
        "Save raw information. Fetch/read any user-provided link and extract detailed raw content (key facts, definitions, mechanisms, data, takeaways) into content, with the link in citations. Never save a short stub or bare URL. If content is too thin, prompt the user for more description so brain_digest can work better. Thin saves are blocked unless allow_short is true after the user explicitly confirms. Optional citations[], tags[], and valid_to. Tags are normalized (trim, lowercase, whitespace to hyphens, deduplicated) and limited by save.max_tags (default 5). domain stays the single primary home discipline. confidence=verified requires an authoritative http(s) citation.",
      inputSchema: {
        title: z.string().describe("Short human-readable title"),
        content: z
          .string()
          .describe(
            "Full raw memory content. Fetch/read any shared link and extract the substantive text here. Bare URLs do not count toward the minimum length.",
          ),
        summary: z.string().optional().describe("Optional short summary"),
        kind: z.enum(MEMORY_KINDS).describe("Memory kind"),
        domain: z.string().optional().describe("Knowledge domain"),
        scope: z
          .string()
          .optional()
          .describe("Scope such as user:<id>, agent:<id>, session:<id>, project:<id>, or global"),
        status: z.enum(MEMORY_STATUSES).optional(),
        confidence: z.enum(MEMORY_CONFIDENCES).optional(),
        pinned: z.boolean().optional(),
        supersedes_id: z
          .string()
          .optional()
          .describe("Existing memory id that this save supersedes"),
        metadata_json: z.string().optional(),
        edges: z.array(edgeSchema).optional(),
        citations: z.array(citationSchema).optional(),
        tags: z
          .array(z.string())
          .optional()
          .describe(
            "Optional labels. Normalized on write: trim, lowercase, collapse whitespace to hyphens, drop empties, deduplicate. Unique count must not exceed save.max_tags.",
          ),
        valid_to: z.string().optional().describe("Optional ISO-8601 expiry timestamp"),
        id: z.string().optional(),
        allow_short: z
          .boolean()
          .optional()
          .describe(
            "Set true only when the user explicitly confirms they want to save a short note as-is. Default false.",
          ),
      },
    },
    async (args) => {
      try {
        return jsonResult(await brain.save(args as SaveMemoryInput));
      } catch (error) {
        if (error instanceof ThinContentError) {
          return jsonResult(error.rejection);
        }
        throw error;
      }
    },
  );

  server.registerTool(
    "brain_recall",
    {
      description:
        "Recall memories with full-text search, live strength ranking, citations, tags, expiry hiding, and optional verified_only / cross-domain / tags filters. When tags is set, a memory matches only if it has every requested tag after the same normalization used on write (AND semantics).",
      inputSchema: {
        query: z.string().optional().describe("Full-text query"),
        session_id: z
          .string()
          .describe("Session id used for anti-cramming visit_count increments"),
        scope: z.string().optional(),
        kind: z.enum(MEMORY_KINDS).optional(),
        domain: z.string().optional(),
        top_k: z.number().int().positive().optional(),
        include_history: z.boolean().optional(),
        include_refuted: z.boolean().optional(),
        verified_only: z.boolean().optional(),
        cross_domain: z
          .boolean()
          .optional()
          .describe("When true, traverse 1-2 hops across mechanism and analogy edges"),
        tags: z
          .array(z.string())
          .optional()
          .describe(
            "Optional AND filter: keep memories that have every requested tag after normalization (trim, lowercase, whitespace to hyphens, drop empties, deduplicate).",
          ),
      },
    },
    async (args) => jsonResult(await brain.recall(args as RecallInput)),
  );

  server.registerTool(
    "brain_digest",
    {
      description:
        "Digest raw saved memories into takeaways. Attach citations, optionally replace tags, optionally update content/confidence, and return a full transparency receipt. When tags is provided, it replaces the memory's tag set after normalization.",
      inputSchema: {
        session_id: z.string(),
        memory_id: z.string().optional(),
        memory_ids: z.array(z.string()).optional(),
        summary: z.string().optional(),
        takeaways: z.string().optional(),
        content: z.string().optional(),
        citations: z.array(citationSchema).optional(),
        tags: z
          .array(z.string())
          .optional()
          .describe(
            "Optional replacement tag list. Normalized like brain_save. Omit to leave existing tags unchanged.",
          ),
        confidence: z.enum(MEMORY_CONFIDENCES).optional(),
      },
    },
    async (args) => jsonResult(await brain.digest(args as DigestInput)),
  );

  server.registerTool(
    "brain_link",
    {
      description:
        "Link existing memories with edges and optionally propose a candidate synthesized idea. Returns a receipt of every affected memory and edge.",
      inputSchema: {
        memory_id: z.string().optional(),
        memory_ids: z.array(z.string()).optional(),
        edges: z.array(edgeSchema).optional(),
        synthesize: synthesizeSchema.optional(),
      },
    },
    async (args) => jsonResult(await brain.link(args as LinkInput)),
  );

  server.registerTool(
    "brain_apply",
    {
      description:
        "Apply processed or linked concepts to a real problem. Increments applied_count and warns when a memory is unverified or uncited.",
      inputSchema: {
        session_id: z.string(),
        memory_id: z.string().optional(),
        memory_ids: z.array(z.string()).optional(),
        applied_to_id: z.string().optional(),
        problem: z.string().optional(),
        synthesize: synthesizeSchema.optional(),
      },
    },
    async (args) => jsonResult(await brain.apply(args as ApplyInput)),
  );

  server.registerTool(
    "brain_forget",
    {
      description:
        "Manually forget memories. Soft-archive by default, or hard-delete with hard: true. Supports targeted ids or all: true with confirm_all: true. Pinned memories require force: true.",
      inputSchema: {
        memory_id: z.string().optional(),
        memory_ids: z.array(z.string()).optional(),
        all: z.boolean().optional(),
        confirm_all: z.boolean().optional(),
        scope: z.string().optional(),
        hard: z.boolean().optional(),
        reason: z.string().optional(),
        force: z.boolean().optional(),
      },
    },
    async (args) => jsonResult(await brain.forget(args as ForgetInput)),
  );

  return server;
}

/**
 * Wrap a tool payload as an MCP text result.
 *
 * @param payload - JSON-serializable tool result.
 * @returns MCP tool response.
 */
function jsonResult(payload: unknown): {
  content: Array<{ type: "text"; text: string }>;
} {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}
