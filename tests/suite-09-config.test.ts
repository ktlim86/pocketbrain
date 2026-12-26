import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildLibsqlClientConfig,
  loadConfig,
  parseConfig,
} from "../src/config.js";
import { PocketBrain } from "../src/brain.js";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 9 — External config & SQLite/Turso switching", () => {
  let fixture: BrainFixture | undefined;
  const envSnapshot = { ...process.env };
  let tempDir: string | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
    process.env = { ...envSnapshot };
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true });
      tempDir = undefined;
    }
  });

  it("loads custom weights and top_k and changes ranking plus limits", async () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-config-"));
    const configPath = join(tempDir, "custom.config.json");
    writeFileSync(
      configPath,
      JSON.stringify({
        database: { url: `file:${join(tempDir, "custom.db")}` },
        weights: { w_apply: 1.0, w_digest: 8.0, w_visit: 0.5 },
        recall: { top_k: 2 },
        save: { min_content_chars: 0 },
      }),
    );
    process.env.POCKETBRAIN_CONFIG_PATH = configPath;
    const loaded = loadConfig(tempDir);
    expect(loaded.recall.top_k).toBe(2);
    expect(loaded.weights.w_digest).toBe(8.0);

    const brain = await PocketBrain.open(loaded);
    try {
      const visitedId = await saveMemory(brain, {
        title: "Custom rank visited",
        content: "customranktoken visited",
        kind: "concept",
      });
      const digestedId = await saveMemory(brain, {
        title: "Custom rank digested",
        content: "customranktoken digested",
        kind: "concept",
      });
      await brain.recall({ query: "Custom rank visited", session_id: "c-v1" });
      await brain.recall({ query: "Custom rank visited", session_id: "c-v2" });
      await brain.digest({
        session_id: "c-d1",
        memory_id: digestedId,
        summary: "customranktoken digested",
      });

      for (let index = 0; index < 4; index += 1) {
        await saveMemory(brain, {
          title: `Custom extra ${index}`,
          content: `customranktoken extra ${index}`,
          kind: "concept",
        });
      }

      const recalled = await brain.recall({
        query: "customranktoken",
        session_id: "custom-final",
      });
      expect(recalled.top_k).toBe(2);
      // Cold-start extras may be appended, but the ranked head must honor top_k
      // for non-cold memories. Digested weight 8 should outrank visited weight 0.5.
      const digestedRank = recalled.memories.findIndex((memory) => memory.id === digestedId);
      const visitedRank = recalled.memories.findIndex((memory) => memory.id === visitedId);
      expect(digestedRank).toBeGreaterThanOrEqual(0);
      expect(visitedRank).toBeGreaterThanOrEqual(0);
      expect(digestedRank).toBeLessThan(visitedRank);
    } finally {
      brain.close();
    }
  });

  it("lets POCKETBRAIN_DB_URL and POCKETBRAIN_AUTH_TOKEN override the config file", () => {
    const parsed = parseConfig({
      database: { url: "file:./pocketbrain.db" },
      weights: { w_apply: 4, w_digest: 3, w_visit: 1 },
      recall: { top_k: 10 },
    });
    process.env.POCKETBRAIN_DB_URL = "libsql://pocketbrain-example.turso.io";
    process.env.POCKETBRAIN_AUTH_TOKEN = "test-token-not-a-secret";
    process.env.POCKETBRAIN_CONFIG_PATH = join(tmpdir(), "missing-pocketbrain-config.json");

    const loaded = loadConfig();
    expect(loaded.database.url).toBe("libsql://pocketbrain-example.turso.io");
    expect(loaded.database.authToken).toBe("test-token-not-a-secret");

    const clientConfig = buildLibsqlClientConfig(loaded);
    expect(clientConfig.url.startsWith("libsql://")).toBe(true);
    expect(clientConfig.authToken).toBe("test-token-not-a-secret");
    expect(parsed.database.url).toBe("file:./pocketbrain.db");
  });

  it("loads Turso URL and token from POCKETBRAIN_ENV_FILE when process.env is unset", () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-env-"));
    const envFile = join(tempDir, ".env");
    writeFileSync(
      envFile,
      [
        "POCKETBRAIN_DB_URL=libsql://from-home-file.turso.io",
        "POCKETBRAIN_AUTH_TOKEN=file-token-not-a-secret",
        "",
      ].join("\n"),
    );
    delete process.env.POCKETBRAIN_DB_URL;
    delete process.env.POCKETBRAIN_AUTH_TOKEN;
    process.env.POCKETBRAIN_ENV_FILE = envFile;
    process.env.POCKETBRAIN_CONFIG_PATH = join(tempDir, "missing-pocketbrain-config.json");

    const loaded = loadConfig(tempDir);
    expect(loaded.database.url).toBe("libsql://from-home-file.turso.io");
    expect(loaded.database.authToken).toBe("file-token-not-a-secret");
  });

  it("lets process.env override POCKETBRAIN_ENV_FILE values", () => {
    tempDir = mkdtempSync(join(tmpdir(), "pocketbrain-env-"));
    const envFile = join(tempDir, ".env");
    writeFileSync(
      envFile,
      [
        "POCKETBRAIN_DB_URL=libsql://from-home-file.turso.io",
        "POCKETBRAIN_AUTH_TOKEN=file-token-not-a-secret",
        "",
      ].join("\n"),
    );
    process.env.POCKETBRAIN_ENV_FILE = envFile;
    process.env.POCKETBRAIN_DB_URL = "libsql://from-process-env.turso.io";
    process.env.POCKETBRAIN_AUTH_TOKEN = "process-token-not-a-secret";
    process.env.POCKETBRAIN_CONFIG_PATH = join(tempDir, "missing-pocketbrain-config.json");

    const loaded = loadConfig(tempDir);
    expect(loaded.database.url).toBe("libsql://from-process-env.turso.io");
    expect(loaded.database.authToken).toBe("process-token-not-a-secret");
  });

  it("ignores authToken stored in pocketbrain.config.json", () => {
    const parsed = parseConfig({
      database: {
        url: "file:./pocketbrain.db",
        authToken: "should-not-load-from-json",
      },
    });
    expect(parsed.database.authToken).toBeUndefined();
  });
});
