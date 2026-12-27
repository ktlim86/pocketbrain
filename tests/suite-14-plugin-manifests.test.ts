import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const EXPECTED_VERSION = "1.2.0";
const SKILL_DIRS = [
  "skills/pocketbrain/SKILL.md",
  "skills/apply/SKILL.md",
  "skills/config/SKILL.md",
] as const;

const JSON_MANIFESTS = [
  "plugin.json",
  ".cursor-plugin/plugin.json",
  ".cursor-plugin/marketplace.json",
  ".claude-plugin/plugin.json",
  ".claude-plugin/marketplace.json",
  ".mcp.json",
  "mcp.json",
  "package.json",
  "pocketbrain.config.json",
] as const;

/**
 * Read and parse a JSON file from the repository root.
 *
 * @param relativePath - Path relative to the repository root.
 * @returns Parsed JSON value.
 */
function readJson(relativePath: string): unknown {
  const text = readFileSync(join(ROOT, relativePath), "utf8");
  return JSON.parse(text) as unknown;
}

/**
 * Read a UTF-8 text file from the repository root.
 *
 * @param relativePath - Path relative to the repository root.
 * @returns File contents.
 */
function readText(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

/**
 * Resolve a manifest path that may start with `./`.
 *
 * @param relativePath - Manifest path.
 * @returns Absolute filesystem path.
 */
function resolveRepoPath(relativePath: string): string {
  return join(ROOT, relativePath.replace(/^\.\//, ""));
}

describe("Suite 14 — Plugin manifests, versions, and skill paths", () => {
  it("parses every plugin JSON manifest as valid JSON", () => {
    for (const relativePath of JSON_MANIFESTS) {
      expect(existsSync(join(ROOT, relativePath)), relativePath).toBe(true);
      expect(() => readJson(relativePath), relativePath).not.toThrow();
    }
  });

  it("keeps plugin, package, and marketplace version numbers consistent", () => {
    const packageJson = readJson("package.json") as { version: string };
    const rootPlugin = readJson("plugin.json") as { version: string };
    const cursorPlugin = readJson(".cursor-plugin/plugin.json") as { version: string };
    const claudePlugin = readJson(".claude-plugin/plugin.json") as { version: string };
    const cursorMarket = readJson(".cursor-plugin/marketplace.json") as {
      metadata?: { version?: string };
      plugins: Array<{ version?: string }>;
    };
    const claudeMarket = readJson(".claude-plugin/marketplace.json") as {
      metadata?: { version?: string };
      plugins: Array<{ version?: string }>;
    };

    expect(packageJson.version).toBe(EXPECTED_VERSION);
    expect(rootPlugin.version).toBe(EXPECTED_VERSION);
    expect(cursorPlugin.version).toBe(EXPECTED_VERSION);
    expect(claudePlugin.version).toBe(EXPECTED_VERSION);
    expect(cursorMarket.metadata?.version).toBe(EXPECTED_VERSION);
    expect(cursorMarket.plugins[0]?.version).toBe(EXPECTED_VERSION);
    expect(claudeMarket.metadata?.version).toBe(EXPECTED_VERSION);
    expect(claudeMarket.plugins[0]?.version).toBe(EXPECTED_VERSION);
  });

  it("points plugin manifests at existing skills and MCP config paths", () => {
    const manifests = [
      readJson("plugin.json"),
      readJson(".cursor-plugin/plugin.json"),
      readJson(".claude-plugin/plugin.json"),
    ] as Array<{ skills?: string; mcpServers?: string }>;

    for (const manifest of manifests) {
      expect(manifest.skills).toBe("./skills/");
      expect(manifest.mcpServers).toBe("./.mcp.json");
      expect(existsSync(resolveRepoPath(manifest.skills ?? ""))).toBe(true);
      expect(existsSync(resolveRepoPath(manifest.mcpServers ?? ""))).toBe(true);
    }

    for (const skillPath of SKILL_DIRS) {
      expect(existsSync(join(ROOT, skillPath)), skillPath).toBe(true);
    }
    expect(existsSync(join(ROOT, "SKILL.md"))).toBe(false);
    expect(existsSync(join(ROOT, "mcp.json"))).toBe(true);
    expect(existsSync(join(ROOT, "skills/pocketbrain-init"))).toBe(false);
    expect(existsSync(join(ROOT, "skills/pocketbrain-config"))).toBe(false);
  });

  it("registers the pocketbrain, apply, and config skills with frontmatter", () => {
    const expectedNames = ["pocketbrain", "apply", "config"];
    for (const [index, skillPath] of SKILL_DIRS.entries()) {
      const text = readText(skillPath);
      expect(text.startsWith("---\n")).toBe(true);
      expect(text).toContain(`name: ${expectedNames[index]}`);
      expect(text).toMatch(/^description: .+/m);
      expect(text).toMatch(/^Version: \d+\.\d+/m);
      expect(text).toContain("## Change log");
    }
    const pocketbrain = readText("skills/pocketbrain/SKILL.md");
    expect(pocketbrain).toContain("brain_forget");
    expect(pocketbrain).toContain("Forget specific records");
    expect(pocketbrain).toContain("Forget all records");
    expect(pocketbrain).toContain("confirm_all");
  });

  it("exposes clean bin entrypoints and packages plugin files", () => {
    const packageJson = readJson("package.json") as {
      bin: Record<string, string>;
      files: string[];
    };
    expect(packageJson.bin.pocketbrain).toBe("./dist/cli.js");
    expect(packageJson.bin["pocketbrain-mcp"]).toBe("./dist/cli.js");
    expect(packageJson.bin["pocketbrain-http"]).toBe("./dist/http.js");
    const scripts = (readJson("package.json") as { scripts: Record<string, string> })
      .scripts;
    expect(scripts.setup).toContain("install");
    expect(existsSync(join(ROOT, "src/cli-install.ts"))).toBe(true);
    for (const entry of [
      "dist",
      "skills",
      "pocketbrain.config.json",
      "plugin.json",
      ".mcp.json",
      "mcp.json",
      ".cursor-plugin",
      ".claude-plugin",
    ]) {
      expect(packageJson.files).toContain(entry);
    }
    expect(packageJson.files).not.toContain("SKILL.md");
  });

  it("keeps the stdio MCP config free of hardcoded Turso tokens", () => {
    for (const relativePath of [".mcp.json", "mcp.json"] as const) {
      const mcp = readJson(relativePath) as {
        mcpServers: {
          pocketbrain: { command: string; args: string[]; type?: string };
        };
      };
      const server = mcp.mcpServers.pocketbrain;
      expect(server.command).toBe("npx");
      expect(server.args).toContain("pocketbrain-mcp");
      expect(JSON.stringify(mcp)).not.toMatch(/POCKETBRAIN_AUTH_TOKEN"\s*:\s*"[^"]+"/);
    }
  });

  it("keeps pocketbrain.config.json on the locked defaults", () => {
    const config = readJson("pocketbrain.config.json") as {
      database: { url: string; authToken?: string };
      weights: { w_apply: number; w_digest: number; w_visit: number };
      recall: { top_k: number; strength_boost: number; candidate_limit: number };
      save: { min_content_chars: number; max_tags: number };
    };
    expect(config.database.url).toBe("file:./pocketbrain.db");
    expect(config.database.authToken).toBeUndefined();
    expect(config.weights).toEqual({ w_apply: 4.0, w_digest: 3.0, w_visit: 1.0 });
    expect(config.recall).toEqual({
      top_k: 10,
      strength_boost: 0.25,
      candidate_limit: 100,
    });
    expect(config.save).toEqual({ min_content_chars: 200, max_tags: 5 });
  });
});
