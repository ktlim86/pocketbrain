import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseInstallArgs,
  resolveAgentTargets,
  runInstall,
  type InstallRuntime,
} from "../src/cli-install.js";

const PACKAGE_ROOT = process.cwd();

interface TempWorld {
  root: string;
  homeDir: string;
  cwd: string;
}

/**
 * Create an isolated home directory and project directory for installer tests.
 *
 * @returns Paths that tests can pass into the installer runtime.
 */
function createTempWorld(): TempWorld {
  const root = mkdtempSync(join(tmpdir(), "pocketbrain-install-"));
  const homeDir = join(root, "home");
  const cwd = join(root, "project");
  mkdirSync(homeDir, { recursive: true });
  mkdirSync(cwd, { recursive: true });
  writeFileSync(
    join(cwd, "pocketbrain.config.json"),
    `${JSON.stringify(
      {
        database: { url: "file:./pocketbrain.db" },
        weights: { w_apply: 4.0, w_digest: 3.0, w_visit: 1.0 },
        recall: { top_k: 10, strength_boost: 0.25, candidate_limit: 100 },
      },
      null,
      2,
    )}\n`,
  );
  return { root, homeDir, cwd };
}

/**
 * Build a runtime that never touches the real home directory.
 *
 * @param world - Isolated directories.
 * @param extras - Optional runtime overrides.
 * @returns Installer runtime.
 */
function runtimeFor(
  world: TempWorld,
  extras?: Partial<InstallRuntime>,
): InstallRuntime {
  return {
    cwd: world.cwd,
    homeDir: world.homeDir,
    platform: "linux",
    packageRoot: PACKAGE_ROOT,
    env: {},
    stdout: () => undefined,
    stderr: () => undefined,
    ...extras,
  };
}

/**
 * Recursively list every file under a directory.
 *
 * @param dir - Directory to walk.
 * @returns Absolute file paths.
 */
function listFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...listFiles(full));
    } else {
      files.push(full);
    }
  }
  return files.sort();
}

/**
 * Read and parse a JSON file.
 *
 * @param path - Absolute file path.
 * @returns Parsed object.
 */
function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

describe("Suite 15 — CLI installer", () => {
  let world: TempWorld | undefined;

  afterEach(() => {
    if (world) {
      rmSync(world.root, { recursive: true, force: true });
      world = undefined;
    }
  });

  it("parses comma-separated and repeatable --agent flags", () => {
    const parsed = parseInstallArgs([
      "install",
      "--agent",
      "cursor,claude",
      "--agent",
      "opencode",
      "--scope",
      "project",
      "--backend",
      "sqlite",
      "--yes",
      "--skip-smoke-test",
    ]);
    expect(parsed.command).toBe("install");
    expect(parsed.agents).toEqual(["cursor", "claude", "opencode"]);
    expect(parsed.scope).toBe("project");
    expect(parsed.backend).toBe("sqlite");
    expect(parsed.yes).toBe(true);
    expect(parsed.skipSmokeTest).toBe(true);
  });

  it("merges Cursor mcpServers without dropping an existing server", async () => {
    world = createTempWorld();
    const mcpPath = join(world.cwd, ".cursor", "mcp.json");
    mkdirSync(join(world.cwd, ".cursor"), { recursive: true });
    writeFileSync(
      mcpPath,
      `${JSON.stringify(
        {
          mcpServers: {
            other: { command: "npx", args: ["-y", "other-mcp"] },
          },
        },
        null,
        2,
      )}\n`,
    );

    const result = await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    expect(result.ok).toBe(true);
    const mcp = readJson(mcpPath) as {
      mcpServers: Record<string, { command?: string }>;
    };
    expect(mcp.mcpServers.other?.command).toBe("npx");
    expect(mcp.mcpServers.pocketbrain).toBeDefined();
    expect(JSON.stringify(mcp)).not.toMatch(
      /POCKETBRAIN_AUTH_TOKEN"\s*:\s*"[^"$\{]+"/,
    );
  });

  it("merges Claude project .mcp.json and preserves other servers", async () => {
    world = createTempWorld();
    writeFileSync(
      join(world.cwd, ".mcp.json"),
      `${JSON.stringify(
        { mcpServers: { keep: { command: "keep-mcp" } } },
        null,
        2,
      )}\n`,
    );

    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "claude",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    const mcp = readJson(join(world.cwd, ".mcp.json")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(mcp.mcpServers.keep).toEqual({ command: "keep-mcp" });
    expect(mcp.mcpServers.pocketbrain).toBeDefined();
  });

  it("merges OpenCode mcp.servers and preserves other servers", async () => {
    world = createTempWorld();
    writeFileSync(
      join(world.cwd, "opencode.json"),
      `${JSON.stringify(
        {
          mcp: {
            servers: {
              other: { type: "local", command: ["other"] },
            },
          },
        },
        null,
        2,
      )}\n`,
    );

    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "opencode",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    const config = readJson(join(world.cwd, "opencode.json")) as {
      mcp: { servers: Record<string, { type?: string; command?: string[] }> };
    };
    expect(config.mcp.servers.other?.command).toEqual(["other"]);
    expect(config.mcp.servers.pocketbrain?.type).toBe("local");
    expect(Array.isArray(config.mcp.servers.pocketbrain?.command)).toBe(true);
  });

  it("merges VS Code Copilot servers in .vscode/mcp.json", async () => {
    world = createTempWorld();
    mkdirSync(join(world.cwd, ".vscode"), { recursive: true });
    writeFileSync(
      join(world.cwd, ".vscode", "mcp.json"),
      `${JSON.stringify(
        { servers: { other: { type: "stdio", command: "other" } } },
        null,
        2,
      )}\n`,
    );

    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "copilot",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    const mcp = readJson(join(world.cwd, ".vscode", "mcp.json")) as {
      servers: Record<string, { type?: string }>;
    };
    expect(mcp.servers.other?.type).toBe("stdio");
    expect(mcp.servers.pocketbrain?.type).toBe("stdio");
  });

  it("merges Antigravity mcpServers and preserves other servers", async () => {
    world = createTempWorld();
    const configDir = join(world.homeDir, ".gemini", "antigravity");
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, "mcp_config.json"),
      `${JSON.stringify(
        { mcpServers: { other: { command: "other" } } },
        null,
        2,
      )}\n`,
    );

    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "antigravity",
        "--scope",
        "global",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    const mcp = readJson(join(configDir, "mcp_config.json")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(mcp.mcpServers.other).toEqual({ command: "other" });
    expect(mcp.mcpServers.pocketbrain).toBeDefined();
  });

  it("installs pocketbrain, apply, and config skills to the Cursor project skills directory", async () => {
    world = createTempWorld();
    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world),
    );

    expect(
      existsSync(join(world.cwd, ".cursor", "skills", "pocketbrain", "SKILL.md")),
    ).toBe(true);
    expect(
      existsSync(join(world.cwd, ".cursor", "skills", "apply", "SKILL.md")),
    ).toBe(true);
    expect(
      existsSync(join(world.cwd, ".cursor", "skills", "config", "SKILL.md")),
    ).toBe(true);
    expect(
      readFileSync(
        join(world.cwd, ".cursor", "skills", "config", "SKILL.md"),
        "utf8",
      ),
    ).toContain("name: config");
  });

  it("writes the same MCP config when install is run twice", async () => {
    world = createTempWorld();
    const args = parseInstallArgs([
      "install",
      "--agent",
      "cursor",
      "--scope",
      "project",
      "--backend",
      "sqlite",
      "--yes",
      "--skip-smoke-test",
    ]);
    const runtime = runtimeFor(world);
    await runInstall(args, runtime);
    const first = readFileSync(join(world.cwd, ".cursor", "mcp.json"), "utf8");
    await runInstall(args, runtime);
    const second = readFileSync(join(world.cwd, ".cursor", "mcp.json"), "utf8");
    expect(second).toBe(first);
  });

  it("makes zero filesystem writes during --dry-run", async () => {
    world = createTempWorld();
    const before = listFiles(world.root);
    const lines: string[] = [];
    const result = await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "all",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--dry-run",
        "--yes",
      ]),
      runtimeFor(world, {
        stdout: (line) => {
          lines.push(line);
        },
      }),
    );

    expect(result.ok).toBe(true);
    expect(listFiles(world.root)).toEqual(before);
    expect(lines.join("\n")).toMatch(/dry-run/i);
    expect(lines.join("\n")).toContain(".cursor");
  });

  it("uninstalls only PocketBrain entries and leaves other servers intact", async () => {
    world = createTempWorld();
    mkdirSync(join(world.cwd, ".cursor"), { recursive: true });
    writeFileSync(
      join(world.cwd, ".cursor", "mcp.json"),
      `${JSON.stringify(
        {
          mcpServers: {
            other: { command: "npx", args: ["-y", "other-mcp"] },
          },
        },
        null,
        2,
      )}\n`,
    );

    const runtime = runtimeFor(world);
    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtime,
    );
    await runInstall(
      parseInstallArgs([
        "install",
        "--uninstall",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--yes",
      ]),
      runtime,
    );

    const mcp = readJson(join(world.cwd, ".cursor", "mcp.json")) as {
      mcpServers: Record<string, unknown>;
    };
    expect(mcp.mcpServers.other).toEqual({
      command: "npx",
      args: ["-y", "other-mcp"],
    });
    expect(mcp.mcpServers.pocketbrain).toBeUndefined();
    expect(
      existsSync(join(world.cwd, ".cursor", "skills", "pocketbrain")),
    ).toBe(false);
    expect(existsSync(join(world.cwd, ".cursor", "skills", "apply"))).toBe(
      false,
    );
    expect(existsSync(join(world.cwd, ".cursor", "skills", "config"))).toBe(
      false,
    );
  });

  it("resolves VS Code global mcp.json from the platform user directory", () => {
    world = createTempWorld();
    const linux = resolveAgentTargets("copilot", "global", runtimeFor(world));
    expect(linux.mcpPath).toBe(
      join(world.homeDir, ".config", "Code", "User", "mcp.json"),
    );

    const mac = resolveAgentTargets(
      "copilot",
      "global",
      runtimeFor(world, { platform: "darwin" }),
    );
    expect(mac.mcpPath).toBe(
      join(
        world.homeDir,
        "Library",
        "Application Support",
        "Code",
        "User",
        "mcp.json",
      ),
    );

    const windows = resolveAgentTargets(
      "copilot",
      "global",
      runtimeFor(world, {
        platform: "win32",
        env: { APPDATA: join(world.homeDir, "AppData", "Roaming") },
      }),
    );
    expect(windows.mcpPath).toBe(
      join(world.homeDir, "AppData", "Roaming", "Code", "User", "mcp.json"),
    );
  });

  it("runs an in-process save and recall smoke test", async () => {
    world = createTempWorld();
    const lines: string[] = [];
    const result = await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--backend",
        "sqlite",
        "--db-url",
        `file:${join(world.cwd, "smoke.db")}`,
        "--yes",
      ]),
      runtimeFor(world, {
        stdout: (line) => {
          lines.push(line);
        },
      }),
    );
    expect(result.ok).toBe(true);
    expect(result.smoke?.ok).toBe(true);
    expect(lines.join("\n")).toMatch(/smoke test: pass/i);
  });

  it("writes Turso credentials only to the home env file during install", async () => {
    world = createTempWorld();
    const envFile = join(world.homeDir, ".pocketbrain", ".env");
    await runInstall(
      parseInstallArgs([
        "install",
        "--agent",
        "cursor",
        "--scope",
        "project",
        "--backend",
        "turso",
        "--db-url",
        "libsql://pocketbrain-example.turso.io",
        "--yes",
        "--skip-smoke-test",
      ]),
      runtimeFor(world, {
        env: { POCKETBRAIN_AUTH_TOKEN: "install-token-not-a-secret" },
      }),
    );

    const mcpText = readFileSync(join(world.cwd, ".cursor", "mcp.json"), "utf8");
    const configText = readFileSync(join(world.cwd, "pocketbrain.config.json"), "utf8");
    expect(mcpText).not.toContain("POCKETBRAIN_AUTH_TOKEN");
    expect(mcpText).not.toContain("install-token-not-a-secret");
    expect(mcpText).not.toContain("libsql://pocketbrain-example.turso.io");
    expect(configText).not.toContain("POCKETBRAIN_AUTH_TOKEN");
    expect(configText).not.toContain("install-token-not-a-secret");
    expect(configText).not.toContain("libsql://");
    expect(existsSync(envFile)).toBe(true);
    const envText = readFileSync(envFile, "utf8");
    expect(envText).toContain("POCKETBRAIN_DB_URL=libsql://pocketbrain-example.turso.io");
    expect(envText).toContain("POCKETBRAIN_AUTH_TOKEN=install-token-not-a-secret");
  });
});
