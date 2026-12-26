import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { DEFAULT_CONFIG, parseConfig } from "../src/config.js";
import { PocketBrain } from "../src/brain.js";
import { startHttpServer, type HttpServerHandle } from "../src/http.js";
import {
  measureNonUrlContentLength,
  ThinContentError,
} from "../src/save-guard.js";
import { createBrainFixture, type BrainFixture } from "./helpers.js";

const RICH_CONTENT =
  "Spaced repetition strengthens memory by reviewing material at expanding intervals. The raw note records the mechanism, the practical schedule, and the takeaway that later digest can extract into a durable concept.";

const SHORT_STUB = "Remember this link later.";

/**
 * Count memories currently stored in the fixture database.
 *
 * @param fixture - Open test fixture.
 * @returns Row count from the memories table.
 */
async function memoryCount(fixture: BrainFixture): Promise<number> {
  const result = await fixture.brain.client.execute("SELECT COUNT(*) AS n FROM memories");
  return Number(result.rows[0]?.n ?? 0);
}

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

describe("Suite 20 — brain_save minimum raw content", () => {
  let fixture: BrainFixture | undefined;
  let httpHandle: HttpServerHandle | undefined;

  afterEach(async () => {
    await httpHandle?.close();
    httpHandle = undefined;
    fixture?.close();
    fixture = undefined;
  });

  it("defaults save.min_content_chars to 200 when the key is omitted", () => {
    const parsed = parseConfig({
      database: { url: "file:./pocketbrain.db" },
    });
    expect(parsed.save.min_content_chars).toBe(200);
    expect(DEFAULT_CONFIG.save.min_content_chars).toBe(200);
  });

  it("accepts a custom save.min_content_chars including 0 to disable the guard", () => {
    expect(parseConfig({ save: { min_content_chars: 40 } }).save.min_content_chars).toBe(40);
    expect(parseConfig({ save: { min_content_chars: 0 } }).save.min_content_chars).toBe(0);
  });

  it("rejects a negative save.min_content_chars value", () => {
    expect(() => parseConfig({ save: { min_content_chars: -1 } })).toThrow(
      /min_content_chars/,
    );
  });

  it("strips bare http(s) URLs before measuring content length", () => {
    const padded = `${SHORT_STUB} https://example.com/very/long/path/that/does/not/count/toward/the/minimum/content/length/check`;
    expect(measureNonUrlContentLength(padded)).toBe(SHORT_STUB.length);
    expect(measureNonUrlContentLength("https://example.com/only-a-url")).toBe(0);
  });

  it("blocks content shorter than 200 characters and writes nothing", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    await expect(
      fixture.brain.save({
        title: "Thin stub",
        content: SHORT_STUB,
        kind: "note",
      }),
    ).rejects.toBeInstanceOf(ThinContentError);
    expect(await memoryCount(fixture)).toBe(0);
  });

  it("blocks a URL-padded stub whose non-URL text is under 200 characters", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    const padded = `${SHORT_STUB} https://example.com/articles/pocketbrain-raw-content-must-not-count-this-very-long-url-as-memory-text-even-when-the-path-keeps-going-past-two-hundred-characters-so-the-guard-cannot-be-bypassed`;
    expect(padded.length).toBeGreaterThan(200);
    expect(measureNonUrlContentLength(padded)).toBeLessThan(200);

    try {
      await fixture.brain.save({
        title: "URL padded stub",
        content: padded,
        kind: "note",
        citations: [
          {
            source_type: "web",
            source_url: "https://example.com/articles/pocketbrain",
            source_title: "PocketBrain article",
          },
        ],
      });
      throw new Error("expected thin URL-padded save to be blocked");
    } catch (error) {
      expect(error).toBeInstanceOf(ThinContentError);
      const rejection = (error as ThinContentError).rejection;
      expect(rejection.saved).toBe(false);
      expect(rejection.measured_non_url_chars).toBe(SHORT_STUB.length);
      expect(rejection.min_content_chars).toBe(200);
      expect(rejection.message).toContain("Fetch/read the link");
      expect(rejection.message).toContain("brain_digest");
      expect(rejection.message).toContain("allow_short: true");
    }
    expect(await memoryCount(fixture)).toBe(0);
  });

  it("allows content with at least 200 non-URL characters", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    expect(measureNonUrlContentLength(RICH_CONTENT)).toBeGreaterThanOrEqual(200);
    const saved = await fixture.brain.save({
      title: "Rich raw note",
      content: RICH_CONTENT,
      kind: "concept",
    });
    expect(saved.memory.content).toBe(RICH_CONTENT);
    expect(await memoryCount(fixture)).toBe(1);
  });

  it("allows short content when allow_short is true", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    const saved = await fixture.brain.save({
      title: "Explicit short note",
      content: SHORT_STUB,
      kind: "note",
      allow_short: true,
    });
    expect(saved.memory.content).toBe(SHORT_STUB);
    expect(await memoryCount(fixture)).toBe(1);
  });

  it("respects a custom save.min_content_chars threshold", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 40 } });
    await expect(
      fixture.brain.save({
        title: "Below custom threshold",
        content: "too short for forty chars",
        kind: "note",
      }),
    ).rejects.toBeInstanceOf(ThinContentError);
    const saved = await fixture.brain.save({
      title: "Meets custom threshold",
      content: "This custom note is definitely longer than forty characters.",
      kind: "note",
    });
    expect(saved.memory.title).toBe("Meets custom threshold");
  });

  it("disables the length guard when save.min_content_chars is 0", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 0 } });
    const saved = await fixture.brain.save({
      title: "Guard disabled",
      content: SHORT_STUB,
      kind: "note",
    });
    expect(saved.memory.content).toBe(SHORT_STUB);
  });

  it("tells the caller to prompt the user when no link is present", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    try {
      await fixture.brain.save({
        title: "No link stub",
        content: SHORT_STUB,
        kind: "note",
      });
      throw new Error("expected thin save without a link to be blocked");
    } catch (error) {
      expect(error).toBeInstanceOf(ThinContentError);
      const rejection = (error as ThinContentError).rejection;
      expect(rejection.has_link).toBe(false);
      expect(rejection.message).toContain("Prompt the user for more description");
      expect(rejection.message).toContain("richer raw content");
      expect(rejection.message).toContain("brain_digest");
    }
    expect(await memoryCount(fixture)).toBe(0);
  });

  it("returns a structured MCP rejection and advertises the fetch-link rule", async () => {
    fixture = await createBrainFixture({ save: { min_content_chars: 200 } });
    httpHandle = await startHttpServer({ port: 0, brain: fixture.brain });
    const client = new Client({ name: "pocketbrain-save-guard-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${httpHandle.port}/mcp`),
    );
    await client.connect(transport);

    const tools = await client.listTools();
    const saveTool = tools.tools.find((tool) => tool.name === "brain_save");
    expect(saveTool?.description).toMatch(/Fetch\/read any user-provided link/i);
    expect(saveTool?.description).toMatch(/brain_digest/);
    expect(saveTool?.description).toMatch(/allow_short/);

    const rejected = parseToolJson(
      await client.callTool({
        name: "brain_save",
        arguments: {
          title: "MCP thin stub",
          content: "See https://example.com/unread-article",
          kind: "note",
          citations: [
            {
              source_type: "web",
              source_url: "https://example.com/unread-article",
            },
          ],
        },
      }),
    ) as {
      saved: boolean;
      rejected: boolean;
      measured_non_url_chars: number;
      min_content_chars: number;
      message: string;
    };

    expect(rejected.saved).toBe(false);
    expect(rejected.rejected).toBe(true);
    expect(rejected.min_content_chars).toBe(200);
    expect(rejected.measured_non_url_chars).toBeLessThan(200);
    expect(rejected.message).toContain("Fetch/read the link");
    expect(rejected.message).toContain("prompt the user for more description");
    expect(rejected.message).toContain("brain_digest");
    expect(await memoryCount(fixture)).toBe(0);

    await client.close();
    await transport.close();
  });
});
