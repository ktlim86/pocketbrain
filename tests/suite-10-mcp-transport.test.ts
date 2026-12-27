import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createClient } from "@libsql/client";
import { PocketBrain } from "../src/brain.js";
import { startHttpServer, type HttpServerHandle } from "../src/http.js";

describe("Suite 10 — Dual MCP transport end-to-end smoke tests", () => {
  let tempDir: string | undefined;
  let httpHandle: HttpServerHandle | undefined;
  let stdioClient: Client | undefined;
  let stdioTransport: StdioClientTransport | undefined;

  afterEach(async () => {
    await stdioClient?.close();
    await stdioTransport?.close();
    await httpHandle?.close();
    stdioClient = undefined;
    stdioTransport = undefined;
    httpHandle = undefined;
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  it("runs the human-brain lifecycle over stdio against a real SQLite file", async () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-stdio-"));
    const dbUrl = `file:${join(tempDir, "stdio.db")}`;
    stdioTransport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", join(process.cwd(), "src/cli.ts")],
      env: {
        ...process.env,
        POCKETBRAIN_DB_URL: dbUrl,
      },
      stderr: "pipe",
    });
    stdioClient = new Client({ name: "pocketbrain-stdio-test", version: "1.0.0" });
    await stdioClient.connect(stdioTransport);

    const tools = await stdioClient.listTools();
    const names = tools.tools.map((tool) => tool.name).sort();
    expect(names).toEqual([
      "brain_apply",
      "brain_digest",
      "brain_forget",
      "brain_link",
      "brain_recall",
      "brain_save",
    ]);

    const lifecycle = await runLifecycle(stdioClient, "stdio");
    expect(lifecycle.savedTitle).toBe("stdio lifecycle concept");
    expect(lifecycle.recalled).toBe(true);
    expect(lifecycle.digestedSummary).toContain("stdio processed takeaway");
    expect(lifecycle.appliedCount).toBeGreaterThanOrEqual(1);
    expect(lifecycle.crossDomainHit).toBe(true);

    const db = createClient({ url: dbUrl });
    const rows = await db.execute("SELECT title, digested_count, applied_count FROM memories");
    expect(rows.rows.length).toBeGreaterThanOrEqual(3);
    db.close();
  });

  it("runs the human-brain lifecycle over stateless HTTP /mcp against a real SQLite file", async () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-http-"));
    const dbUrl = `file:${join(tempDir, "http.db")}`;
    const brain = await PocketBrain.open({
      database: { url: dbUrl },
      weights: { w_apply: 4.0, w_digest: 3.0, w_visit: 1.0 },
      recall: { top_k: 10, strength_boost: 0.25, candidate_limit: 100 },
      save: { min_content_chars: 200, max_tags: 5 },
    });
    httpHandle = await startHttpServer({ port: 0, brain });

    const httpClient = new Client({ name: "pocketbrain-http-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${httpHandle.port}/mcp`),
    );
    await httpClient.connect(transport);

    const tools = await httpClient.listTools();
    expect(tools.tools).toHaveLength(6);

    const lifecycle = await runLifecycle(httpClient, "http");
    expect(lifecycle.recalled).toBe(true);
    expect(lifecycle.digestedSummary).toContain("http processed takeaway");
    expect(lifecycle.appliedCount).toBeGreaterThanOrEqual(1);
    expect(lifecycle.crossDomainHit).toBe(true);

    const persisted = await brain.getMemory(lifecycle.conceptId);
    expect(persisted?.summary).toContain("http processed takeaway");
    expect(persisted?.applied_count).toBeGreaterThanOrEqual(1);

    await httpClient.close();
    await transport.close();
    brain.close();
  });
});

/**
 * Parse a JSON MCP tool result.
 *
 * @param result - MCP callTool result.
 * @returns Parsed JSON payload.
 */
function parseToolJson(result: { content?: Array<{ type: string; text?: string }> }): unknown {
  const text = result.content?.find((item) => item.type === "text")?.text;
  if (!text) {
    throw new Error("MCP tool returned no text content.");
  }
  return JSON.parse(text) as unknown;
}

/**
 * Execute save -> recall -> digest -> apply -> cross-domain recall through MCP.
 *
 * @param client - Connected MCP client.
 * @param label - Transport label used in unique tokens.
 * @returns Lifecycle observations.
 */
async function runLifecycle(
  client: Client,
  label: string,
): Promise<{
  conceptId: string;
  savedTitle: string;
  recalled: boolean;
  digestedSummary: string;
  appliedCount: number;
  crossDomainHit: boolean;
}> {
  const saved = parseToolJson(
    await client.callTool({
      name: "brain_save",
      arguments: {
        title: `${label} lifecycle concept`,
        content: `${label}token raw concept about portable memory. This lifecycle capture stores the mechanism, the source facts, and the practical takeaway so PocketBrain can digest the raw note later. The extra sentences keep the non-URL content above the default save.min_content_chars threshold.`,
        kind: "concept",
        domain: "learning",
      },
    }),
  ) as { memory: { id: string; title: string } };

  const mechanism = parseToolJson(
    await client.callTool({
      name: "brain_save",
      arguments: {
        title: `${label} lifecycle mechanism`,
        content: `${label}token shared portable mechanism. Low-power portable hardware is the shared mechanism that lets a pocket device run useful work away from a desk. This raw note records the mechanism, why it matters, and how later digest can extract the takeaway.`,
        kind: "mechanism",
        domain: "hardware",
      },
    }),
  ) as { memory: { id: string } };

  const sibling = parseToolJson(
    await client.callTool({
      name: "brain_save",
      arguments: {
        title: `${label} sibling concept`,
        content: `${label}sibling unrelated domain concept. Handheld play is a separate domain that can still reuse the same portable hardware mechanism. This raw note keeps enough surrounding detail for later digest, link, and cross-domain recall checks.`,
        kind: "concept",
        domain: "gaming",
      },
    }),
  ) as { memory: { id: string } };

  const recalled = parseToolJson(
    await client.callTool({
      name: "brain_recall",
      arguments: {
        query: `${label}token raw concept`,
        session_id: `${label}-recall-1`,
      },
    }),
  ) as { memories: Array<{ id: string }> };

  const digested = parseToolJson(
    await client.callTool({
      name: "brain_digest",
      arguments: {
        session_id: `${label}-digest-1`,
        memory_id: saved.memory.id,
        summary: `${label} processed takeaway`,
        citations: [
          {
            source_type: "web",
            source_url: `https://example.com/pocketbrain/${label}-lifecycle`,
            source_title: `${label} lifecycle source`,
          },
        ],
        confidence: "verified",
      },
    }),
  ) as { memories: Array<{ summary: string | null }>; receipt: Array<{ id: string; title: string; content: string }> };

  await client.callTool({
    name: "brain_link",
    arguments: {
      memory_id: saved.memory.id,
      edges: [
        {
          target_id: mechanism.memory.id,
          relation: "mechanism_bridge",
        },
      ],
    },
  });

  await client.callTool({
    name: "brain_link",
    arguments: {
      memory_id: sibling.memory.id,
      edges: [
        {
          target_id: mechanism.memory.id,
          relation: "mechanism_bridge",
        },
      ],
    },
  });

  const applied = parseToolJson(
    await client.callTool({
      name: "brain_apply",
      arguments: {
        session_id: `${label}-apply-1`,
        memory_id: saved.memory.id,
        applied_to_id: sibling.memory.id,
        problem: `${label} apply portable memory to a game loop`,
      },
    }),
  ) as { memories: Array<{ applied_count: number }> };

  const cross = parseToolJson(
    await client.callTool({
      name: "brain_recall",
      arguments: {
        query: `${label}token raw concept`,
        session_id: `${label}-recall-cross`,
        cross_domain: true,
      },
    }),
  ) as { memories: Array<{ id: string }> };

  return {
    conceptId: saved.memory.id,
    savedTitle: saved.memory.title,
    recalled: recalled.memories.some((memory) => memory.id === saved.memory.id),
    digestedSummary: digested.memories[0]?.summary ?? "",
    appliedCount: applied.memories[0]?.applied_count ?? 0,
    crossDomainHit: cross.memories.some((memory) => memory.id === sibling.memory.id),
  };
}
