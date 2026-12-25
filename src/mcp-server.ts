import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { PocketBrain } from "./brain.js";
import {
  DIGEST_MODES,
  EDGE_RELATIONS,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MEMORY_CONFIDENCES,
  MEMORY_KINDS,
  MEMORY_STATUSES,
} from "./constants.js";
import type { DigestInput, RecallInput, SaveMemoryInput } from "./types.js";

const edgeSchema = z.object({
  source_id: z.string().optional(),
  target_id: z.string(),
  relation: z.enum(EDGE_RELATIONS),
  weight: z.number().optional(),
  note: z.string().optional(),
});

/**
 * Create an MCP server that exposes the three PocketBrain tools.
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
        "Save a new memory (concept, preference, mechanism, idea, task, note, or rule). Optional supersedes_id evolves a preference or fact.",
      inputSchema: {
        title: z.string().describe("Short human-readable title"),
        content: z.string().describe("Full memory content"),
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
        id: z.string().optional(),
      },
    },
    async (args) => jsonResult(await brain.save(args as SaveMemoryInput)),
  );

  server.registerTool(
    "brain_recall",
    {
      description:
        "Recall memories with full-text search, live strength ranking, scope/kind/domain filters, and optional cross-domain bridging.",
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
        cross_domain: z
          .boolean()
          .optional()
          .describe("When true, traverse 1-2 hops across mechanism and analogy edges"),
      },
    },
    async (args) => jsonResult(await brain.recall(args as RecallInput)),
  );

  server.registerTool(
    "brain_digest",
    {
      description:
        "Process memories. mode=digest writes takeaways, links, and verification. mode=apply records problem-solving use and optional idea synthesis.",
      inputSchema: {
        mode: z.enum(DIGEST_MODES),
        session_id: z.string(),
        memory_id: z.string().optional(),
        memory_ids: z.array(z.string()).optional(),
        summary: z.string().optional(),
        takeaways: z.string().optional(),
        confidence: z.enum(MEMORY_CONFIDENCES).optional(),
        edges: z.array(edgeSchema).optional(),
        applied_to_id: z.string().optional(),
        problem: z.string().optional(),
        synthesize: z
          .object({
            title: z.string(),
            content: z.string(),
            summary: z.string().optional(),
            domain: z.string().optional(),
            scope: z.string().optional(),
            parent_ids: z.array(z.string()),
          })
          .optional(),
      },
    },
    async (args) => jsonResult(await brain.digest(args as DigestInput)),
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
