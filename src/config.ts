import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  DEFAULT_CONFIG_FILENAME,
  ENV_AUTH_TOKEN,
  ENV_CONFIG_PATH,
  ENV_DB_URL,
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
  const authToken =
    typeof input.database?.authToken === "string"
      ? input.database.authToken
      : undefined;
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

  return {
    database: {
      url: databaseUrl,
      ...(authToken ? { authToken } : {}),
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
  };
}

/**
 * Load config from disk when the file exists, then apply env overrides.
 *
 * @param cwd - Directory used to resolve relative config and file: URLs.
 * @returns Resolved configuration.
 */
export function loadConfig(cwd: string = process.cwd()): PocketBrainConfig {
  const configPath = resolveConfigPath(cwd);
  let parsed: PocketBrainConfig = { ...DEFAULT_CONFIG, database: { ...DEFAULT_CONFIG.database }, weights: { ...DEFAULT_CONFIG.weights }, recall: { ...DEFAULT_CONFIG.recall } };
  if (existsSync(configPath)) {
    const text = readFileSync(configPath, "utf8");
    parsed = parseConfig(JSON.parse(text) as unknown);
  }

  const envUrl = process.env[ENV_DB_URL];
  const envToken = process.env[ENV_AUTH_TOKEN];
  if (envUrl && envUrl.trim().length > 0) {
    parsed.database.url = envUrl.trim();
  }
  if (envToken && envToken.trim().length > 0) {
    parsed.database.authToken = envToken.trim();
  }
  return parsed;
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
