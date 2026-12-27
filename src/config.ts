import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import {
  DEFAULT_CONFIG_FILENAME,
  ENV_AUTH_TOKEN,
  ENV_CONFIG_PATH,
  ENV_DB_URL,
  ENV_ENV_FILE,
  HOME_ENV_DIRNAME,
  HOME_ENV_FILENAME,
} from "./constants.js";
import type { LibsqlClientConfig, PocketBrainConfig } from "./types.js";

/**
 * Built-in defaults that match the shipped pocketbrain.config.json.
 * Runtime ranking always reads the resolved config object, never these literals
 * from call sites.
 */
export const DEFAULT_CONFIG: PocketBrainConfig = {
  database: {
    url: "file:./pocketbrain.db",
  },
  weights: {
    w_apply: 4.0,
    w_digest: 3.0,
    w_visit: 1.0,
  },
  recall: {
    top_k: 10,
    strength_boost: 0.25,
    candidate_limit: 100,
  },
  save: {
    min_content_chars: 200,
    max_tags: 5,
  },
};

/**
 * Resolve the config file path from POCKETBRAIN_CONFIG_PATH or the cwd default.
 *
 * @returns Absolute path to the config file candidate.
 */
export function resolveConfigPath(cwd: string = process.cwd()): string {
  const override = process.env[ENV_CONFIG_PATH];
  if (override && override.trim().length > 0) {
    return resolve(cwd, override);
  }
  return resolve(cwd, DEFAULT_CONFIG_FILENAME);
}

/**
 * Parse and validate a PocketBrain config object.
 *
 * @param raw - Parsed JSON value.
 * @returns A complete config with defaults filled in.
 */
export function parseConfig(raw: unknown): PocketBrainConfig {
  if (raw === null || typeof raw !== "object") {
    throw new Error("PocketBrain config must be a JSON object.");
  }
  const input = raw as Partial<PocketBrainConfig>;
  const databaseUrl =
    typeof input.database?.url === "string" && input.database.url.length > 0
      ? input.database.url
      : DEFAULT_CONFIG.database.url;
  const wApply = readPositiveNumber(
    input.weights?.w_apply,
    DEFAULT_CONFIG.weights.w_apply,
    "weights.w_apply",
  );
  const wDigest = readPositiveNumber(
    input.weights?.w_digest,
    DEFAULT_CONFIG.weights.w_digest,
    "weights.w_digest",
  );
  const wVisit = readPositiveNumber(
    input.weights?.w_visit,
    DEFAULT_CONFIG.weights.w_visit,
    "weights.w_visit",
  );
  const topK = readPositiveInteger(
    input.recall?.top_k,
    DEFAULT_CONFIG.recall.top_k,
    "recall.top_k",
  );
  const strengthBoost = readNonNegativeNumber(
    input.recall?.strength_boost,
    DEFAULT_CONFIG.recall.strength_boost,
    "recall.strength_boost",
  );
  const candidateLimit = readPositiveInteger(
    input.recall?.candidate_limit,
    DEFAULT_CONFIG.recall.candidate_limit,
    "recall.candidate_limit",
  );
  const minContentChars = readNonNegativeInteger(
    input.save?.min_content_chars,
    DEFAULT_CONFIG.save.min_content_chars,
    "save.min_content_chars",
  );
  const maxTags = readPositiveInteger(
    input.save?.max_tags,
    DEFAULT_CONFIG.save.max_tags,
    "save.max_tags",
  );

  return {
    database: {
      url: databaseUrl,
    },
    weights: {
      w_apply: wApply,
      w_digest: wDigest,
      w_visit: wVisit,
    },
    recall: {
      top_k: topK,
      strength_boost: strengthBoost,
      candidate_limit: candidateLimit,
    },
    save: {
      min_content_chars: minContentChars,
      max_tags: maxTags,
    },
  };
}

/**
 * Resolve the private env-file path: POCKETBRAIN_ENV_FILE, else ~/.pocketbrain/.env.
 *
 * @param home - User home directory.
 * @param env - Process environment.
 * @returns Absolute env-file path.
 */
export function resolvePocketBrainEnvFilePath(
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env[ENV_ENV_FILE];
  if (override && override.trim().length > 0) {
    return resolve(override.trim());
  }
  return resolve(home, HOME_ENV_DIRNAME, HOME_ENV_FILENAME);
}

/**
 * Parse a simple KEY=VALUE env file. Comments and blank lines are ignored.
 *
 * @param text - File contents.
 * @returns Parsed key/value map.
 */
export function parseEnvFile(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("#")) {
      continue;
    }
    const separator = line.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/**
 * Read Turso secrets from process.env first, then the private home env file.
 *
 * @param env - Process environment.
 * @param home - User home directory.
 * @returns URL and token values that were found.
 */
export function readSecretEnv(
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir(),
): { url?: string; authToken?: string } {
  const fileValues = loadHomeEnvFile(resolvePocketBrainEnvFilePath(home, env));
  const url = firstNonEmpty(env[ENV_DB_URL], fileValues[ENV_DB_URL]);
  const authToken = firstNonEmpty(env[ENV_AUTH_TOKEN], fileValues[ENV_AUTH_TOKEN]);
  return {
    ...(url ? { url } : {}),
    ...(authToken ? { authToken } : {}),
  };
}

/**
 * Write Turso URL and optional token to the private home env file with 0600 mode.
 *
 * @param values - Database URL and optional auth token.
 * @param home - User home directory.
 * @param env - Process environment, used for POCKETBRAIN_ENV_FILE.
 * @returns Absolute path written.
 */
export function writePocketBrainEnvFile(
  values: { url: string; authToken?: string },
  home: string = homedir(),
  env: NodeJS.ProcessEnv = process.env,
): string {
  const envPath = resolvePocketBrainEnvFilePath(home, env);
  mkdirSync(dirname(envPath), { recursive: true, mode: 0o700 });
  const lines = [`POCKETBRAIN_DB_URL=${values.url}`];
  if (values.authToken && values.authToken.trim().length > 0) {
    lines.push(`POCKETBRAIN_AUTH_TOKEN=${values.authToken.trim()}`);
  }
  writeFileSync(envPath, `${lines.join("\n")}\n`, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(envPath, 0o600);
  } catch {
    // Windows may ignore POSIX modes; the file still lives outside git repos.
  }
  return envPath;
}

/**
 * Load config from disk when the file exists, then apply secret lookup.
 * process.env wins over ~/.pocketbrain/.env. Tokens never come from JSON.
 *
 * @param cwd - Directory used to resolve relative config and file: URLs.
 * @returns Resolved configuration.
 */
export function loadConfig(cwd: string = process.cwd()): PocketBrainConfig {
  const configPath = resolveConfigPath(cwd);
  let parsed: PocketBrainConfig = {
    ...DEFAULT_CONFIG,
    database: { ...DEFAULT_CONFIG.database },
    weights: { ...DEFAULT_CONFIG.weights },
    recall: { ...DEFAULT_CONFIG.recall },
    save: { ...DEFAULT_CONFIG.save },
  };
  if (existsSync(configPath)) {
    const text = readFileSync(configPath, "utf8");
    parsed = parseConfig(JSON.parse(text) as unknown);
  }

  const secrets = readSecretEnv();
  if (secrets.url) {
    parsed.database.url = secrets.url;
  }
  if (secrets.authToken) {
    parsed.database.authToken = secrets.authToken;
  }
  return parsed;
}

/**
 * Load the private env file when it exists.
 *
 * @param envPath - Absolute env-file path.
 * @returns Parsed values, or {} when the file is missing.
 */
function loadHomeEnvFile(envPath: string): Record<string, string> {
  if (!existsSync(envPath)) {
    return {};
  }
  return parseEnvFile(readFileSync(envPath, "utf8"));
}

/**
 * Return the first non-empty trimmed string.
 *
 * @param values - Candidate strings.
 * @returns Trimmed value, or undefined.
 */
function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (value && value.trim().length > 0) {
      return value.trim();
    }
  }
  return undefined;
}

/**
 * Build the `@libsql/client` constructor argument from resolved config.
 * Turso URLs (`libsql://...`) require `authToken` when one is configured.
 *
 * @param config - Resolved PocketBrain config.
 * @returns Client config that can be passed to `createClient`.
 */
export function buildLibsqlClientConfig(
  config: PocketBrainConfig,
): LibsqlClientConfig {
  const clientConfig: LibsqlClientConfig = { url: config.database.url };
  if (config.database.authToken) {
    clientConfig.authToken = config.database.authToken;
  }
  return clientConfig;
}

/**
 * Read a finite number, falling back to a default when the value is omitted.
 *
 * @param value - Candidate config value.
 * @param fallback - Default when value is undefined.
 * @param field - Field name used in error messages.
 * @returns A finite number.
 */
function readPositiveNumber(
  value: unknown,
  fallback: number,
  field: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Config field ${field} must be a finite number.`);
  }
  return value;
}

/**
 * Read a finite number that is zero or greater, falling back when omitted.
 *
 * @param value - Candidate config value.
 * @param fallback - Default when value is undefined.
 * @param field - Field name used in error messages.
 * @returns A finite number greater than or equal to 0.
 */
function readNonNegativeNumber(
  value: unknown,
  fallback: number,
  field: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Config field ${field} must be a finite number >= 0.`);
  }
  return value;
}

/**
 * Read a positive integer, falling back to a default when the value is omitted.
 *
 * @param value - Candidate config value.
 * @param fallback - Default when value is undefined.
 * @param field - Field name used in error messages.
 * @returns A positive integer.
 */
function readPositiveInteger(
  value: unknown,
  fallback: number,
  field: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`Config field ${field} must be a positive integer.`);
  }
  return value;
}

/**
 * Read a non-negative integer, falling back to a default when the value is omitted.
 *
 * @param value - Candidate config value.
 * @param fallback - Default when value is undefined.
 * @param field - Field name used in error messages.
 * @returns An integer greater than or equal to 0.
 */
function readNonNegativeInteger(
  value: unknown,
  fallback: number,
  field: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`Config field ${field} must be an integer >= 0.`);
  }
  return value;
}
