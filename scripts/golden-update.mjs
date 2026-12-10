/** Re-record the golden results. Works the same on Windows, macOS and Linux. */
import { spawnSync } from "node:child_process";
const r = spawnSync("npx", ["vitest", "run", "tests/golden.test.ts"], { stdio: "inherit", shell: true, env: { ...process.env, GOLDEN_UPDATE: "1" } });
process.exit(r.status ?? 1);
