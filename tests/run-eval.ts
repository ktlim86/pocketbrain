import { spawnSync } from "node:child_process";

/**
 * Run the real-corpus benchmark suite and surface its printed metrics.
 */
const result = spawnSync(
  "npx",
  ["vitest", "run", "tests/suite-11-real-corpus-benchmark.test.ts"],
  { stdio: "inherit", cwd: process.cwd() },
);
process.exit(result.status ?? 1);
