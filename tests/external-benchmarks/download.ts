import { createWriteStream, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Repository root, used to keep every download inside `.bench-cache/`. */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Root directory for gitignored external benchmark downloads. */
export const EXTERNAL_DATA_DIR = join(REPO_ROOT, ".bench-cache");

export const SCAR_URL =
  "https://raw.githubusercontent.com/siyuyuan/scar/main/release/system_analogy_en.json";
export const SCIFACT_URL =
  "https://public.ukp.informatik.tu-darmstadt.de/thakur/BEIR/datasets/scifact.zip";
export const LONGMEMEVAL_URLS = [
  "https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json",
  "https://huggingface.co/datasets/xiaowu0162/longmemeval/resolve/main/longmemeval_s.json",
];
export const LOCOMO_URL =
  "https://raw.githubusercontent.com/snap-research/locomo/main/data/locomo10.json";

/**
 * Ensure the gitignored download cache exists.
 *
 * @returns Absolute cache directory.
 */
export function ensureDataDir(): string {
  mkdirSync(EXTERNAL_DATA_DIR, { recursive: true });
  return EXTERNAL_DATA_DIR;
}

/**
 * Download a URL to a local file unless the file already exists.
 *
 * @param url - Remote URL.
 * @param dest - Destination path.
 */
export async function downloadFile(url: string, dest: string): Promise<void> {
  if (existsSync(dest)) {
    return;
  }
  mkdirSync(dirname(dest), { recursive: true });
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}) for ${url}`);
  }
  await pipeline(response.body, createWriteStream(dest));
}

/**
 * Download the SCAR English JSONL file.
 *
 * @param inputPath - Optional local override.
 * @returns Local dataset path.
 */
export async function ensureScarDataset(inputPath?: string): Promise<string> {
  if (inputPath) {
    return inputPath;
  }
  const dest = join(ensureDataDir(), "scar", "system_analogy_en.json");
  await downloadFile(SCAR_URL, dest);
  return dest;
}

/**
 * Download and extract the BEIR SciFact zip.
 *
 * @param inputPath - Optional local directory or zip override.
 * @returns Directory containing corpus.jsonl, queries.jsonl, and qrels/.
 */
export async function ensureSciFactDataset(inputPath?: string): Promise<string> {
  if (inputPath) {
    return inputPath;
  }
  const root = join(ensureDataDir(), "scifact");
  const extracted = join(root, "scifact");
  if (existsSync(join(extracted, "corpus.jsonl"))) {
    return extracted;
  }
  const zipPath = join(root, "scifact.zip");
  await downloadFile(SCIFACT_URL, zipPath);
  mkdirSync(root, { recursive: true });
  const unzip = spawnSync("unzip", ["-o", zipPath, "-d", root], {
    encoding: "utf8",
  });
  if (unzip.status !== 0) {
    throw new Error(
      `Failed to extract ${zipPath}. Install unzip or extract the archive manually into ${root}. ${unzip.stderr}`,
    );
  }
  if (!existsSync(join(extracted, "corpus.jsonl"))) {
    throw new Error(`SciFact extract did not produce ${extracted}/corpus.jsonl`);
  }
  return extracted;
}

/**
 * Download LongMemEval-S, trying cleaned then original URLs.
 *
 * @param inputPath - Optional local override.
 * @returns Local dataset path.
 */
export async function ensureLongMemEvalDataset(
  inputPath?: string,
): Promise<string> {
  if (inputPath) {
    return inputPath;
  }
  const dest = join(ensureDataDir(), "longmemeval", "longmemeval_s_cleaned.json");
  if (existsSync(dest)) {
    return dest;
  }
  const errors: string[] = [];
  for (const url of LONGMEMEVAL_URLS) {
    try {
      await downloadFile(url, dest);
      return dest;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  throw new Error(
    [
      "Could not download LongMemEval-S automatically.",
      "Download one of these files and rerun with --input <local-path>:",
      "  https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json",
      "  https://huggingface.co/datasets/xiaowu0162/longmemeval/resolve/main/longmemeval_s.json",
      `Place the file at ${dest} or pass --input.`,
      ...errors,
    ].join("\n"),
  );
}

/**
 * Download LoCoMo `locomo10.json` into `.bench-cache/locomo/`.
 *
 * @param inputPath - Optional local override.
 * @returns Local dataset path.
 */
export async function ensureLocomoDataset(inputPath?: string): Promise<string> {
  if (inputPath) {
    return inputPath;
  }
  const dest = join(ensureDataDir(), "locomo", "locomo10.json");
  await downloadFile(LOCOMO_URL, dest);
  return dest;
}

/**
 * Read a UTF-8 text file.
 *
 * @param path - Local path.
 * @returns File contents.
 */
export function readText(path: string): string {
  return readFileSync(path, "utf8");
}
