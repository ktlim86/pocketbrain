#!/usr/bin/env node
/**
 * Cross-platform PocketBrain installer for Cursor, Claude Code, OpenCode,
 * GitHub Copilot, and Antigravity. Uses only Node.js built-in modules.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { fileURLToPath } from "node:url";
import { PocketBrain } from "./brain.js";
import {
  DEFAULT_CONFIG,
  readSecretEnv,
  resolvePocketBrainEnvFilePath,
  writePocketBrainEnvFile,
} from "./config.js";
import type { PocketBrainConfig } from "./types.js";

/** Supported installer agent identifiers, plus the auto-detect alias. */
export const INSTALL_AGENTS = [
  "cursor",
  "claude",
  "opencode",
  "copilot",
  "antigravity",
] as const;

/** Agent id accepted by `--agent`. */
export type InstallAgent = (typeof INSTALL_AGENTS)[number];

/** Project-local or user-global install scope. */
export type InstallScope = "project" | "global";

/** Storage backend chosen during install. */
export type InstallBackend = "sqlite" | "turso";

/** JSON shape used by one agent's MCP config file. */
export type McpConfigFormat = "mcpServers" | "servers" | "opencode";

/** Parsed CLI flags for `pocketbrain install`. */
export interface ParsedInstallArgs {
  command: "install" | "uninstall";
  agents: Array<InstallAgent | "all">;
  scope?: InstallScope;
  backend?: InstallBackend;
  dbUrl?: string;
  dryRun: boolean;
  uninstall: boolean;
  yes: boolean;
  skipSmokeTest: boolean;
  help: boolean;
  customConfig?: PocketBrainConfig;
}

/** Host paths and I/O used by the installer. Tests inject a temp world. */
export interface InstallRuntime {
  cwd: string;
  homeDir: string;
  platform: NodeJS.Platform;
  packageRoot: string;
  env: NodeJS.ProcessEnv;
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

/** Resolved MCP config and skill directories for one agent. */
export interface AgentTargets {
  agent: InstallAgent;
  mcpPath: string;
  skillsDir: string | null;
  format: McpConfigFormat;
}

/** Result of the post-install save/recall smoke test. */
export interface SmokeResult {
  ok: boolean;
  detail: string;
}

/** Outcome of one install or uninstall run. */
export interface InstallResult {
  ok: boolean;
  agents: InstallAgent[];
  written: string[];
  smoke?: SmokeResult;
}

const SKILL_NAMES = ["pocketbrain", "apply", "config"] as const;

/**
 * Parse `pocketbrain install` flags, including comma-separated and repeatable `--agent`.
 *
 * @param argv - Argument vector, with or without the leading `install` token.
 * @returns Normalized installer arguments.
 */
export function parseInstallArgs(argv: string[]): ParsedInstallArgs {
  const tokens = argv[0] === "install" || argv[0] === "uninstall" ? argv.slice(1) : [...argv];
  const command: ParsedInstallArgs["command"] =
    argv[0] === "uninstall" ? "uninstall" : "install";
  const agents: Array<InstallAgent | "all"> = [];
  let scope: InstallScope | undefined;
  let backend: InstallBackend | undefined;
  let dbUrl: string | undefined;
  let dryRun = false;
  let uninstall = command === "uninstall";
  let yes = false;
  let skipSmokeTest = false;
  let help = false;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] ?? "";
    if (token === "--help" || token === "-h") {
      help = true;
      continue;
    }
    if (token === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (token === "--uninstall") {
      uninstall = true;
      continue;
    }
    if (token === "--yes" || token === "-y") {
      yes = true;
      continue;
    }
    if (token === "--skip-smoke-test") {
      skipSmokeTest = true;
      continue;
    }
    if (token === "--agent" || token.startsWith("--agent=")) {
      const value = readFlagValue(token, tokens, index, "--agent");
      if (token === "--agent") {
        index += 1;
      }
      for (const part of value.split(",")) {
        const agent = part.trim();
        if (agent.length === 0) {
          continue;
        }
        if (agent !== "all" && !isInstallAgent(agent)) {
          throw new Error(
            `Unknown --agent "${agent}". Use cursor, claude, opencode, copilot, antigravity, or all.`,
          );
        }
        agents.push(agent);
      }
      continue;
    }
    if (token === "--scope" || token.startsWith("--scope=")) {
      const value = readFlagValue(token, tokens, index, "--scope");
      if (token === "--scope") {
        index += 1;
      }
      if (value !== "project" && value !== "global") {
        throw new Error(`Unknown --scope "${value}". Use project or global.`);
      }
      scope = value;
      continue;
    }
    if (token === "--backend" || token.startsWith("--backend=")) {
      const value = readFlagValue(token, tokens, index, "--backend");
      if (token === "--backend") {
        index += 1;
      }
      if (value !== "sqlite" && value !== "turso") {
        throw new Error(`Unknown --backend "${value}". Use sqlite or turso.`);
      }
      backend = value;
      continue;
    }
    if (token === "--db-url" || token.startsWith("--db-url=")) {
      dbUrl = readFlagValue(token, tokens, index, "--db-url");
      if (token === "--db-url") {
        index += 1;
      }
      continue;
    }
    throw new Error(`Unknown argument "${token}". Pass --help for usage.`);
  }

  return {
    command: uninstall ? "uninstall" : "install",
    agents,
    scope,
    backend,
    dbUrl,
    dryRun,
    uninstall,
    yes,
    skipSmokeTest,
    help,
  };
}

/**
 * Resolve the MCP config path, skill directory, and JSON format for one agent.
 *
 * @param agent - Target agent.
 * @param scope - Project or global install.
 * @param runtime - Host paths.
 * @returns Absolute target paths.
 */
export function resolveAgentTargets(
  agent: InstallAgent,
  scope: InstallScope,
  runtime: InstallRuntime,
): AgentTargets {
  const home = runtime.homeDir;
  const cwd = runtime.cwd;

  if (agent === "cursor") {
    return {
      agent,
      format: "mcpServers",
      mcpPath:
        scope === "project"
          ? join(cwd, ".cursor", "mcp.json")
          : join(home, ".cursor", "mcp.json"),
      skillsDir:
        scope === "project"
          ? join(cwd, ".cursor", "skills")
          : join(home, ".cursor", "skills"),
    };
  }

  if (agent === "claude") {
    return {
      agent,
      format: "mcpServers",
      mcpPath:
        scope === "project" ? join(cwd, ".mcp.json") : join(home, ".claude.json"),
      skillsDir:
        scope === "project"
          ? join(cwd, ".claude", "skills")
          : join(home, ".claude", "skills"),
    };
  }

  if (agent === "opencode") {
    return {
      agent,
      format: "opencode",
      mcpPath:
        scope === "project"
          ? join(cwd, "opencode.json")
          : join(home, ".config", "opencode", "opencode.json"),
      skillsDir:
        scope === "project"
          ? join(cwd, ".opencode", "skills")
          : join(home, ".config", "opencode", "skills"),
    };
  }

  if (agent === "copilot") {
    return {
      agent,
      format: "servers",
      mcpPath:
        scope === "project"
          ? join(cwd, ".vscode", "mcp.json")
          : vscodeUserMcpPath(runtime),
      skillsDir:
        scope === "project" ? join(cwd, ".github", "skills") : join(home, ".copilot", "skills"),
    };
  }

  return {
    agent: "antigravity",
    format: "mcpServers",
    mcpPath:
      scope === "project"
        ? join(cwd, ".agents", "mcp_config.json")
        : join(home, ".gemini", "antigravity", "mcp_config.json"),
    skillsDir:
      scope === "project"
        ? join(cwd, ".agents", "skills")
        : join(home, ".gemini", "antigravity", "skills"),
  };
}

/**
 * Detect which supported agents appear to be installed on this machine.
 *
 * @param runtime - Host paths.
 * @returns Detected agent ids.
 */
export function detectInstalledAgents(runtime: InstallRuntime): InstallAgent[] {
  const detected: InstallAgent[] = [];
  if (
    existsSync(join(runtime.homeDir, ".cursor")) ||
    existsSync(join(runtime.cwd, ".cursor"))
  ) {
    detected.push("cursor");
  }
  if (
    existsSync(join(runtime.homeDir, ".claude")) ||
    existsSync(join(runtime.homeDir, ".claude.json")) ||
    existsSync(join(runtime.cwd, ".claude")) ||
    existsSync(join(runtime.cwd, ".mcp.json"))
  ) {
    detected.push("claude");
  }
  if (
    existsSync(join(runtime.homeDir, ".config", "opencode")) ||
    existsSync(join(runtime.cwd, "opencode.json")) ||
    existsSync(join(runtime.cwd, ".opencode"))
  ) {
    detected.push("opencode");
  }
  if (
    existsSync(vscodeUserDir(runtime)) ||
    existsSync(join(runtime.cwd, ".vscode")) ||
    existsSync(join(runtime.cwd, ".github"))
  ) {
    detected.push("copilot");
  }
  if (
    existsSync(join(runtime.homeDir, ".gemini", "antigravity")) ||
    existsSync(join(runtime.homeDir, ".gemini", "config")) ||
    existsSync(join(runtime.cwd, ".agents"))
  ) {
    detected.push("antigravity");
  }
  return detected;
}

/**
 * Install or uninstall PocketBrain for the selected agents.
 *
 * @param args - Parsed CLI flags.
 * @param runtime - Host paths and I/O.
 * @returns Install result, including optional smoke-test status.
 */
export async function runInstall(
  args: ParsedInstallArgs,
  runtime: InstallRuntime,
): Promise<InstallResult> {
  if (args.help) {
    printHelp(runtime);
    return { ok: true, agents: [], written: [] };
  }

  const resolved = await resolveInteractiveChoices(args, runtime);
  const agents = resolveAgentList(resolved, runtime);
  if (agents.length === 0) {
    runtime.stderr(
      "No agents selected. Pass --agent cursor,claude,opencode,copilot,antigravity, or all.",
    );
    return { ok: false, agents: [], written: [] };
  }

  const written: string[] = [];
  const dryRun = resolved.dryRun;
  if (dryRun) {
    runtime.stdout("PocketBrain installer dry-run: no files will be written.");
  }

  for (const agent of agents) {
    const targets = resolveAgentTargets(agent, resolved.scope ?? "project", runtime);
    if (resolved.uninstall) {
      written.push(...uninstallAgent(targets, runtime, dryRun));
    } else {
      written.push(...installAgent(targets, resolved, runtime, dryRun));
    }
  }

  if (!resolved.uninstall && !dryRun) {
    writeProjectConfig(resolved, runtime, written);
    if (resolved.backend === "turso") {
      written.push(writeTursoSecrets(resolved, runtime));
    }
  } else if (!resolved.uninstall && dryRun) {
    runtime.stdout(`Would write ${join(runtime.cwd, "pocketbrain.config.json")}`);
    if (resolved.backend === "turso") {
      runtime.stdout(
        `Would write Turso URL and token only to ${resolvePocketBrainEnvFilePath(runtime.homeDir, runtime.env)}`,
      );
    }
  }

  let smoke: SmokeResult | undefined;
  if (
    !resolved.uninstall &&
    !dryRun &&
    !resolved.skipSmokeTest
  ) {
    smoke = await runSmokeTest(resolved, runtime);
    runtime.stdout(
      smoke.ok ? `Smoke test: pass — ${smoke.detail}` : `Smoke test: fail — ${smoke.detail}`,
    );
    if (!smoke.ok) {
      return { ok: false, agents, written, smoke };
    }
  } else if (!resolved.uninstall && dryRun) {
    runtime.stdout("Would run brain_save + brain_recall smoke test.");
  }

  runtime.stdout(
    resolved.uninstall
      ? `PocketBrain uninstall complete for: ${agents.join(", ")}`
      : `PocketBrain install complete for: ${agents.join(", ")}`,
  );
  return { ok: true, agents, written, smoke };
}

/**
 * CLI entry used by `pocketbrain install` and `npm run setup`.
 *
 * @param argv - Argument vector after the node executable.
 * @returns Exit code.
 */
export async function runCliInstall(argv: string[] = process.argv.slice(2)): Promise<number> {
  const runtime = defaultRuntime();
  try {
    const args = parseInstallArgs(argv);
    const result = await runInstall(args, runtime);
    return result.ok ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    runtime.stderr(`pocketbrain install failed: ${message}`);
    return 1;
  }
}

/**
 * Build the default runtime from the current process.
 *
 * @returns Runtime bound to this machine.
 */
export function defaultRuntime(): InstallRuntime {
  return {
    cwd: process.cwd(),
    homeDir: homedir(),
    platform: process.platform,
    packageRoot: resolvePackageRoot(),
    env: process.env,
    stdout: (line) => {
      console.log(line);
    },
    stderr: (line) => {
      console.error(line);
    },
  };
}

/**
 * Read a `--flag value` or `--flag=value` argument.
 *
 * @param token - Current argv token.
 * @param tokens - Full token list.
 * @param index - Current index.
 * @param flag - Flag name used in error messages.
 * @returns Flag value.
 */
function readFlagValue(
  token: string,
  tokens: string[],
  index: number,
  flag: string,
): string {
  if (token.startsWith(`${flag}=`)) {
    return token.slice(flag.length + 1);
  }
  const value = tokens[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`${flag} requires a value.`);
  }
  return value;
}

/**
 * Return true when a string is a supported agent id.
 *
 * @param value - Candidate agent id.
 * @returns Whether the value is an InstallAgent.
 */
function isInstallAgent(value: string): value is InstallAgent {
  return (INSTALL_AGENTS as readonly string[]).includes(value);
}

/**
 * Resolve the VS Code user `mcp.json` path for the current platform.
 *
 * @param runtime - Host platform, home directory, and environment.
 * @returns Absolute mcp.json path.
 */
function vscodeUserMcpPath(runtime: InstallRuntime): string {
  return join(vscodeUserDir(runtime), "mcp.json");
}

/**
 * Resolve the VS Code user profile directory for the current platform.
 *
 * @param runtime - Host platform, home directory, and environment.
 * @returns Absolute User directory.
 */
function vscodeUserDir(runtime: InstallRuntime): string {
  if (runtime.platform === "win32") {
    const appData =
      runtime.env.APPDATA && runtime.env.APPDATA.trim().length > 0
        ? runtime.env.APPDATA
        : join(runtime.homeDir, "AppData", "Roaming");
    return join(appData, "Code", "User");
  }
  if (runtime.platform === "darwin") {
    return join(runtime.homeDir, "Library", "Application Support", "Code", "User");
  }
  return join(runtime.homeDir, ".config", "Code", "User");
}

/**
 * Fill missing install choices, prompting when stdin is interactive and `--yes` is unset.
 *
 * @param args - Parsed flags.
 * @param runtime - Host I/O.
 * @returns Args with scope, backend, and agents resolved.
 */
async function resolveInteractiveChoices(
  args: ParsedInstallArgs,
  runtime: InstallRuntime,
): Promise<ParsedInstallArgs & { scope: InstallScope; backend: InstallBackend }> {
  const interactive = !args.yes && Boolean(input.isTTY);
  let agents = args.agents;
  let scope = args.scope;
  let backend = args.backend;
  let dbUrl = args.dbUrl;

  if (interactive) {
    const detected = detectInstalledAgents(runtime);
    runtime.stdout(
      detected.length > 0
        ? `Detected agents: ${detected.join(", ")}`
        : "No supported agents were auto-detected.",
    );
    const rl = createInterface({ input, output });
    try {
      if (agents.length === 0) {
        const fallback = detected.length > 0 ? detected.join(",") : "all";
        const answer = (
          await rl.question(
            `Agents to configure [${fallback}] (comma-separated, or all): `,
          )
        ).trim();
        agents = parseAgentList(answer.length > 0 ? answer : fallback);
      }
      if (!scope) {
        const answer = (await rl.question("Scope [project] (project/global): ")).trim();
        scope = answer === "global" ? "global" : "project";
      }
      if (!args.uninstall) {
        if (!backend) {
          const answer = (
            await rl.question("Storage backend [sqlite] (sqlite/turso): ")
          ).trim();
          backend = answer === "turso" ? "turso" : "sqlite";
        }
        if (!dbUrl) {
          const suggestion =
            backend === "turso" ? "libsql://your-db.turso.io" : "file:./pocketbrain.db";
          const answer = (
            await rl.question(`Database URL [${suggestion}]: `)
          ).trim();
          dbUrl = answer.length > 0 ? answer : suggestion;
        }
        if (backend === "turso" && !runtime.env.POCKETBRAIN_AUTH_TOKEN) {
          const tokenAnswer = (
            await rl.question(
              "Turso auth token (stored only in ~/.pocketbrain/.env; leave blank to use OS/vault env): ",
            )
          ).trim();
          if (tokenAnswer.length > 0) {
            runtime.env.POCKETBRAIN_AUTH_TOKEN = tokenAnswer;
          }
        }
        const keep = (
          await rl.question("Keep default pocketbrain.config.json weights/recall? [Y/n]: ")
        )
          .trim()
          .toLowerCase();
        if (keep === "n" || keep === "no") {
          args = {
            ...args,
            customConfig: await promptCustomConfig(rl, runtime),
          };
        }
      }
    } finally {
      rl.close();
    }
  }

  return {
    ...args,
    agents: agents.length > 0 ? agents : ["all"],
    scope: scope ?? "project",
    backend: backend ?? "sqlite",
    dbUrl,
  };
}

/**
 * Collect customized weights and recall values during interactive install.
 *
 * @param rl - Readline interface.
 * @param runtime - stdout sink.
 * @returns Config object with validated custom numbers and default database URL.
 */
async function promptCustomConfig(
  rl: ReturnType<typeof createInterface>,
  runtime: InstallRuntime,
): Promise<PocketBrainConfig> {
  const askNumber = async (label: string, fallback: number): Promise<number> => {
    const answer = (await rl.question(`${label} [${fallback}]: `)).trim();
    if (answer.length === 0) {
      return fallback;
    }
    const value = Number(answer);
    if (!Number.isFinite(value)) {
      runtime.stdout(`Invalid number for ${label}; keeping ${fallback}.`);
      return fallback;
    }
    return value;
  };

  return {
    database: { url: DEFAULT_CONFIG.database.url },
    weights: {
      w_apply: await askNumber("weights.w_apply", DEFAULT_CONFIG.weights.w_apply),
      w_digest: await askNumber("weights.w_digest", DEFAULT_CONFIG.weights.w_digest),
      w_visit: await askNumber("weights.w_visit", DEFAULT_CONFIG.weights.w_visit),
    },
    recall: {
      top_k: await askNumber("recall.top_k", DEFAULT_CONFIG.recall.top_k),
      strength_boost: await askNumber(
        "recall.strength_boost",
        DEFAULT_CONFIG.recall.strength_boost,
      ),
      candidate_limit: await askNumber(
        "recall.candidate_limit",
        DEFAULT_CONFIG.recall.candidate_limit,
      ),
    },
    save: {
      min_content_chars: await askNumber(
        "save.min_content_chars",
        DEFAULT_CONFIG.save.min_content_chars,
      ),
      max_tags: await askNumber("save.max_tags", DEFAULT_CONFIG.save.max_tags),
    },
  };
}

/**
 * Expand `all` into detected agents, or every supported agent when none are detected.
 *
 * @param args - Resolved installer args.
 * @param runtime - Host paths.
 * @returns Concrete agent ids.
 */
function resolveAgentList(
  args: ParsedInstallArgs,
  runtime: InstallRuntime,
): InstallAgent[] {
  const requested = args.agents.length > 0 ? args.agents : (["all"] as const);
  if (requested.includes("all")) {
    const detected = detectInstalledAgents(runtime);
    return detected.length > 0 ? detected : [...INSTALL_AGENTS];
  }
  return uniqueAgents(requested.filter(isInstallAgent));
}

/**
 * Parse a comma-separated agent list from an interactive answer.
 *
 * @param value - Raw answer.
 * @returns Agent ids including optional `all`.
 */
function parseAgentList(value: string): Array<InstallAgent | "all"> {
  return parseInstallArgs(["--agent", value, "--yes"]).agents;
}

/**
 * Deduplicate agent ids while preserving order.
 *
 * @param agents - Agent ids.
 * @returns Unique agent ids.
 */
function uniqueAgents(agents: InstallAgent[]): InstallAgent[] {
  return [...new Set(agents)];
}

/**
 * Write MCP config and copy skills for one agent.
 *
 * @param targets - Resolved paths.
 * @param args - Installer args.
 * @param runtime - Host I/O.
 * @param dryRun - When true, print planned writes only.
 * @returns Paths that were or would be written.
 */
function installAgent(
  targets: AgentTargets,
  args: ParsedInstallArgs & { backend: InstallBackend },
  runtime: InstallRuntime,
  dryRun: boolean,
): string[] {
  const written: string[] = [];
  const existing = readJsonObject(targets.mcpPath);
  const merged = mergePocketBrainServer(
    existing,
    targets.format,
    buildServerEntry(targets.agent, args, runtime),
  );
  const nextText = `${JSON.stringify(merged, null, 2)}\n`;
  runtime.stdout(
    `${dryRun ? "Would write" : "Writing"} ${targets.agent} MCP config: ${targets.mcpPath}`,
  );
  if (!dryRun) {
    writeJsonFile(targets.mcpPath, nextText);
  }
  written.push(targets.mcpPath);

  if (targets.skillsDir) {
    for (const skill of SKILL_NAMES) {
      const dest = join(targets.skillsDir, skill);
      runtime.stdout(
        `${dryRun ? "Would copy" : "Copying"} skill ${skill} -> ${dest}`,
      );
      if (!dryRun) {
        copySkill(runtime.packageRoot, skill, dest);
      }
      written.push(dest);
    }
  }

  if (targets.agent === "antigravity" && (args.scope ?? "project") === "global") {
    written.push(...syncOfficialAntigravityConfig(runtime, args, dryRun));
  }

  return written;
}

/**
 * Keep current Antigravity (`~/.gemini/config/mcp_config.json`) in sync with the
 * legacy path named by the installer contract.
 *
 * @param runtime - Host paths.
 * @param args - Installer args.
 * @param dryRun - When true, print only.
 * @param mergedLegacy - Already-merged legacy config object.
 * @returns Extra paths written.
 */
function syncOfficialAntigravityConfig(
  runtime: InstallRuntime,
  args: ParsedInstallArgs & { backend: InstallBackend },
  dryRun: boolean,
): string[] {
  const officialPath = join(runtime.homeDir, ".gemini", "config", "mcp_config.json");
  const officialExists =
    existsSync(officialPath) || existsSync(join(runtime.homeDir, ".gemini", "config"));
  if (!officialExists) {
    return [];
  }
  const existing = readJsonObject(officialPath);
  const merged = mergePocketBrainServer(
    existing,
    "mcpServers",
    buildServerEntry("antigravity", args, runtime),
  );
  runtime.stdout(
    `${dryRun ? "Would write" : "Writing"} antigravity MCP config: ${officialPath}`,
  );
  if (!dryRun) {
    writeJsonFile(officialPath, `${JSON.stringify(merged, null, 2)}\n`);
  }
  return [officialPath];
}

/**
 * Remove PocketBrain MCP entries and copied skill folders for one agent.
 *
 * @param targets - Resolved paths.
 * @param runtime - Host I/O.
 * @param dryRun - When true, print only.
 * @returns Paths touched.
 */
function uninstallAgent(
  targets: AgentTargets,
  runtime: InstallRuntime,
  dryRun: boolean,
): string[] {
  const written: string[] = [];
  if (existsSync(targets.mcpPath)) {
    const existing = readJsonObject(targets.mcpPath);
    const next = removePocketBrainServer(existing, targets.format);
    runtime.stdout(
      `${dryRun ? "Would update" : "Updating"} ${targets.agent} MCP config: ${targets.mcpPath}`,
    );
    if (!dryRun) {
      writeJsonFile(targets.mcpPath, `${JSON.stringify(next, null, 2)}\n`);
    }
    written.push(targets.mcpPath);
  }

  if (targets.skillsDir) {
    for (const skill of SKILL_NAMES) {
      const dest = join(targets.skillsDir, skill);
      if (!existsSync(dest)) {
        continue;
      }
      runtime.stdout(`${dryRun ? "Would remove" : "Removing"} ${dest}`);
      if (!dryRun) {
        rmSync(dest, { recursive: true, force: true });
      }
      written.push(dest);
    }
  }

  if (targets.agent === "antigravity") {
    const officialPath = join(runtime.homeDir, ".gemini", "config", "mcp_config.json");
    if (existsSync(officialPath)) {
      const existing = readJsonObject(officialPath);
      const next = removePocketBrainServer(existing, "mcpServers");
      runtime.stdout(
        `${dryRun ? "Would update" : "Updating"} antigravity MCP config: ${officialPath}`,
      );
      if (!dryRun) {
        writeJsonFile(officialPath, `${JSON.stringify(next, null, 2)}\n`);
      }
      written.push(officialPath);
    }
  }

  return written;
}

/**
 * Build the MCP server entry for one agent, using env references for Turso tokens.
 *
 * @param agent - Target agent.
 * @param args - Installer args.
 * @param runtime - Package root used to locate the stdio server.
 * @returns Agent-specific server object.
 */
function buildServerEntry(
  agent: InstallAgent,
  args: ParsedInstallArgs & { backend: InstallBackend },
  runtime: InstallRuntime,
): Record<string, unknown> {
  const launch = resolveLaunchCommand(runtime);
  const env = buildSafeEnv(args.backend, resolveDbUrl(args));
  const envFields =
    Object.keys(env).length === 0
      ? {}
      : agent === "opencode"
        ? { environment: env }
        : { env };

  if (agent === "opencode") {
    return {
      type: "local",
      command: [launch.command, ...launch.args],
      ...envFields,
    };
  }

  if (agent === "copilot") {
    return {
      type: "stdio",
      command: launch.command,
      args: launch.args,
      ...envFields,
    };
  }

  return {
    command: launch.command,
    args: launch.args,
    ...envFields,
  };
}

/**
 * Prefer the local compiled stdio server, then fall back to npx.
 *
 * @param runtime - Package root.
 * @returns Command and args that start PocketBrain over stdio.
 */
function resolveLaunchCommand(runtime: InstallRuntime): {
  command: string;
  args: string[];
} {
  const cliJs = join(runtime.packageRoot, "dist", "cli.js");
  if (existsSync(cliJs)) {
    return { command: "node", args: [cliJs] };
  }
  return { command: "npx", args: ["-y", "pocketbrain-mcp"] };
}

/**
 * Build MCP env vars. Turso installs leave MCP JSON secret-free and rely on
 * process.env or ~/.pocketbrain/.env.
 *
 * @param backend - sqlite or turso.
 * @param dbUrl - Database URL for local SQLite installs.
 * @returns Env object for the MCP server entry.
 */
function buildSafeEnv(
  backend: InstallBackend,
  dbUrl: string,
): Record<string, string> {
  if (backend === "turso") {
    return {};
  }
  return {
    POCKETBRAIN_DB_URL: dbUrl,
  };
}

/**
 * Persist Turso URL and optional token in the private home env file only.
 *
 * @param args - Installer args.
 * @param runtime - Home directory and environment.
 * @returns Path written.
 */
function writeTursoSecrets(
  args: ParsedInstallArgs & { backend: InstallBackend },
  runtime: InstallRuntime,
): string {
  const token = runtime.env.POCKETBRAIN_AUTH_TOKEN;
  const envPath = writePocketBrainEnvFile(
    {
      url: resolveDbUrl(args),
      ...(token && token.trim().length > 0 ? { authToken: token.trim() } : {}),
    },
    runtime.homeDir,
    runtime.env,
  );
  runtime.stdout(
    `Wrote Turso credentials to ${envPath} (mode 0600 on POSIX). MCP JSON and pocketbrain.config.json stay secret-free.`,
  );
  if (!token || token.trim().length === 0) {
    runtime.stdout(
      "POCKETBRAIN_AUTH_TOKEN was not provided. Set it in the OS environment, agent vault, or ~/.pocketbrain/.env.",
    );
  }
  return envPath;
}

/**
 * Resolve the database URL from flags or backend defaults.
 *
 * @param args - Installer args.
 * @returns Database URL.
 */
function resolveDbUrl(args: ParsedInstallArgs & { backend: InstallBackend }): string {
  if (args.dbUrl && args.dbUrl.trim().length > 0) {
    return args.dbUrl.trim();
  }
  if (args.backend === "turso") {
    return "libsql://your-db.turso.io";
  }
  return "file:./pocketbrain.db";
}

/**
 * Merge only the pocketbrain server entry into an existing MCP config object.
 *
 * @param existing - Parsed config, possibly empty.
 * @param format - Agent JSON format.
 * @param entry - PocketBrain server entry.
 * @returns New config object with other servers preserved.
 */
export function mergePocketBrainServer(
  existing: Record<string, unknown>,
  format: McpConfigFormat,
  entry: Record<string, unknown>,
): Record<string, unknown> {
  const next = structuredClone(existing);
  if (format === "opencode") {
    const mcp = asObject(next.mcp);
    if (isOpenCodeV1(mcp)) {
      mcp.pocketbrain = entry;
      next.mcp = mcp;
      return next;
    }
    const servers = asObject(mcp.servers);
    servers.pocketbrain = entry;
    mcp.servers = servers;
    next.mcp = mcp;
    if (typeof next.$schema !== "string") {
      next.$schema = "https://opencode.ai/config.json";
    }
    return next;
  }

  const key = format === "servers" ? "servers" : "mcpServers";
  const servers = asObject(next[key]);
  servers.pocketbrain = entry;
  next[key] = servers;
  return next;
}

/**
 * Remove only the pocketbrain server entry from an MCP config object.
 *
 * @param existing - Parsed config.
 * @param format - Agent JSON format.
 * @returns Config with pocketbrain removed.
 */
export function removePocketBrainServer(
  existing: Record<string, unknown>,
  format: McpConfigFormat,
): Record<string, unknown> {
  const next = structuredClone(existing);
  if (format === "opencode") {
    const mcp = asObject(next.mcp);
    if (isOpenCodeV1(mcp)) {
      delete mcp.pocketbrain;
      next.mcp = mcp;
      return next;
    }
    const servers = asObject(mcp.servers);
    delete servers.pocketbrain;
    mcp.servers = servers;
    next.mcp = mcp;
    return next;
  }
  const key = format === "servers" ? "servers" : "mcpServers";
  const servers = asObject(next[key]);
  delete servers.pocketbrain;
  next[key] = servers;
  return next;
}

/**
 * Detect OpenCode V1 configs that place servers directly under `mcp`.
 *
 * @param mcp - The `mcp` object.
 * @returns True when the file uses the V1 layout.
 */
function isOpenCodeV1(mcp: Record<string, unknown>): boolean {
  if (mcp.servers && typeof mcp.servers === "object") {
    return false;
  }
  return Object.values(mcp).some(
    (value) =>
      value !== null &&
      typeof value === "object" &&
      "type" in (value as Record<string, unknown>),
  );
}

/**
 * Write pocketbrain.config.json without storing a Turso auth token.
 *
 * @param args - Installer args.
 * @param runtime - Project directory.
 * @param written - Accumulator of written paths.
 */
function writeProjectConfig(
  args: ParsedInstallArgs & { backend: InstallBackend },
  runtime: InstallRuntime,
  written: string[],
): void {
  const configPath = join(runtime.cwd, "pocketbrain.config.json");
  const current = existsSync(configPath)
    ? (JSON.parse(readFileSync(configPath, "utf8")) as PocketBrainConfig)
    : structuredClone(DEFAULT_CONFIG);
  const next: PocketBrainConfig = {
    database: {
      url:
        args.backend === "turso"
          ? DEFAULT_CONFIG.database.url
          : resolveDbUrl(args),
    },
    weights: args.customConfig?.weights ?? current.weights ?? { ...DEFAULT_CONFIG.weights },
    recall: args.customConfig?.recall ?? current.recall ?? { ...DEFAULT_CONFIG.recall },
    save: args.customConfig?.save ?? current.save ?? { ...DEFAULT_CONFIG.save },
  };
  writeJsonFile(configPath, `${JSON.stringify(next, null, 2)}\n`);
  written.push(configPath);
}

/**
 * Run an in-process save + recall check against the selected backend.
 *
 * @param args - Installer args.
 * @param runtime - Environment that may hold the Turso token.
 * @returns Pass/fail summary without printing secrets.
 */
async function runSmokeTest(
  args: ParsedInstallArgs & { backend: InstallBackend },
  runtime: InstallRuntime,
): Promise<SmokeResult> {
  const secrets = readSecretEnv(runtime.env, runtime.homeDir);
  const dbUrl = secrets.url ?? resolveDbUrl(args);
  const token = secrets.authToken;
  if (args.backend === "turso" && (!token || token.trim().length === 0)) {
    return {
      ok: false,
      detail:
        "Turso backend needs POCKETBRAIN_AUTH_TOKEN in process.env or ~/.pocketbrain/.env.",
    };
  }

  const config: PocketBrainConfig = {
    database: {
      url: dbUrl,
      ...(args.backend === "turso" && token ? { authToken: token } : {}),
    },
    weights: { ...DEFAULT_CONFIG.weights },
    recall: { ...DEFAULT_CONFIG.recall },
    save: { ...DEFAULT_CONFIG.save },
  };

  const brain = await PocketBrain.open(config);
  try {
    const saved = await brain.save({
      title: "PocketBrain install smoke test",
      content:
        "pocketbrain-install-smoke-token confirms the backend can write. This smoke test stores a longer raw note so the default save.min_content_chars guard accepts the capture. The note records that install wrote MCP config, copied skills, and verified recall of the smoke token after a successful save.",
      kind: "note",
      scope: "session:pocketbrain-install",
    });
    const recalled = await brain.recall({
      query: "pocketbrain-install-smoke-token",
      session_id: "pocketbrain-install-smoke",
      scope: "session:pocketbrain-install",
    });
    const hit = recalled.memories.some((memory) => memory.id === saved.memory.id);
    if (!hit) {
      return { ok: false, detail: "Saved smoke-test memory was not recalled." };
    }
    return { ok: true, detail: `backend=${args.backend} url=${dbUrl}` };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, detail: message };
  } finally {
    brain.close();
  }
}

/**
 * Copy one packaged skill directory into an agent skills folder.
 *
 * @param packageRoot - PocketBrain package root.
 * @param skill - Skill directory name.
 * @param dest - Destination directory.
 */
function copySkill(packageRoot: string, skill: string, dest: string): void {
  const source = join(packageRoot, "skills", skill);
  if (!existsSync(source)) {
    throw new Error(`Packaged skill is missing: ${source}`);
  }
  mkdirSync(dirname(dest), { recursive: true });
  rmSync(dest, { recursive: true, force: true });
  cpSync(source, dest, { recursive: true });
}

/**
 * Read a JSON object from disk, or return {} when the file is missing.
 *
 * @param path - Absolute JSON path.
 * @returns Parsed object.
 */
function readJsonObject(path: string): Record<string, unknown> {
  if (!existsSync(path)) {
    return {};
  }
  const text = readFileSync(path, "utf8").trim();
  if (text.length === 0) {
    return {};
  }
  const parsed = JSON.parse(text) as unknown;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`MCP config must be a JSON object: ${path}`);
  }
  return parsed as Record<string, unknown>;
}

/**
 * Write a UTF-8 file, creating parent directories as needed.
 *
 * @param path - Absolute file path.
 * @param text - File contents.
 */
function writeJsonFile(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

/**
 * Coerce an unknown value to a plain object.
 *
 * @param value - Candidate object.
 * @returns Object value, or {}.
 */
function asObject(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

/**
 * Resolve the PocketBrain package root from this module's location.
 *
 * @returns Absolute package root.
 */
function resolvePackageRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, ".."), resolve(here, "../..")];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "skills", "config", "SKILL.md"))) {
      return candidate;
    }
  }
  return resolve(here, "..");
}

/**
 * Print installer usage.
 *
 * @param runtime - stdout sink.
 */
function printHelp(runtime: InstallRuntime): void {
  runtime.stdout(`PocketBrain installer

Usage:
  pocketbrain install [flags]
  npx github:ktlim86/pocketbrain install [flags]
  npm run setup

Flags:
  --agent <cursor|claude|opencode|copilot|antigravity|all>
  --scope <project|global>
  --backend <sqlite|turso>
  --db-url <url>
  --dry-run
  --uninstall
  --yes, -y
  --skip-smoke-test
`);
}

const isDirectRun = process.argv[1]?.includes("cli-install");
if (isDirectRun) {
  runCliInstall().then((code) => {
    process.exit(code);
  });
}
