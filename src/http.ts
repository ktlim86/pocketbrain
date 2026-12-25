#!/usr/bin/env node
/**
 * Stateless HTTP MCP server for Databricks Genie Code Workspace UI and
 * remote Streamable HTTP clients. POST /mcp is the MCP endpoint.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { PocketBrain } from "./brain.js";
import { DEFAULT_HTTP_PORT, ENV_HTTP_PORT } from "./constants.js";
import { createPocketBrainMcpServer } from "./mcp-server.js";

/** Handle returned by {@link startHttpServer}. */
export interface HttpServerHandle {
  server: Server;
  port: number;
  brain: PocketBrain;
  close: () => Promise<void>;
}

/**
 * Start a stateless Streamable HTTP MCP server.
 *
 * @param options - Optional port and PocketBrain instance.
 * @returns Listening server handle.
 */
export async function startHttpServer(options?: {
  port?: number;
  brain?: PocketBrain;
}): Promise<HttpServerHandle> {
  const brain = options?.brain ?? (await PocketBrain.open());
  const ownsBrain = options?.brain === undefined;
  const port = options?.port ?? readHttpPort();

  const server = createServer((req, res) => {
    void handleHttpRequest(req, res, brain);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });

  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;

  return {
    server,
    port: boundPort,
    brain,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      if (ownsBrain) {
        brain.close();
      }
    },
  };
}

/**
 * Route HTTP traffic: health on GET /health, MCP on POST /mcp.
 */
async function handleHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  brain: PocketBrain,
): Promise<void> {
  const url = req.url ?? "/";
  if (req.method === "GET" && (url === "/health" || url === "/")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "pocketbrain" }));
    return;
  }

  if (url !== "/mcp" && !url.startsWith("/mcp?")) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
    return;
  }

  if (req.method === "GET" || req.method === "DELETE") {
    res.writeHead(405, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      }),
    );
    return;
  }

  if (req.method !== "POST") {
    res.writeHead(405, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "method_not_allowed" }));
    return;
  }

  const body = await readJsonBody(req);
  const mcp = createPocketBrainMcpServer(brain);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32603, message },
          id: null,
        }),
      );
    }
  }
}

/**
 * Read and parse a JSON request body.
 *
 * @param req - Incoming HTTP request.
 * @returns Parsed JSON value, or undefined when the body is empty.
 */
async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  if (chunks.length === 0) {
    return undefined;
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.trim().length === 0) {
    return undefined;
  }
  return JSON.parse(text) as unknown;
}

/**
 * Read the HTTP port from the environment or the default.
 *
 * @returns TCP port.
 */
function readHttpPort(): number {
  const raw = process.env[ENV_HTTP_PORT];
  if (!raw) {
    return DEFAULT_HTTP_PORT;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${ENV_HTTP_PORT} must be a positive integer.`);
  }
  return parsed;
}

/**
 * CLI entry: start the HTTP server and keep the process alive.
 */
async function main(): Promise<void> {
  const handle = await startHttpServer();
  console.error(`pocketbrain HTTP MCP listening on http://127.0.0.1:${handle.port}/mcp`);
}

const isDirectRun = process.argv[1]?.includes("http");
if (isDirectRun) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`pocketbrain-http failed: ${message}`);
    process.exit(1);
  });
}
