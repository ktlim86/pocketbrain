#!/usr/bin/env node
/**
 * Stdio MCP entry point for Cursor, Claude Code, Grok Build, Antigravity,
 * and Databricks Genie Code CLI.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { PocketBrain } from "./brain.js";
import { createPocketBrainMcpServer } from "./mcp-server.js";

/**
 * Start the stdio MCP server and keep it alive until the client disconnects.
 */
async function main(): Promise<void> {
  const brain = await PocketBrain.open();
  const server = createPocketBrainMcpServer(brain);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`pocketbrain-mcp failed: ${message}`);
  process.exit(1);
});
