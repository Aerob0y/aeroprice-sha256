/**
 * Golden results: the output hash of every node on Southlake Regional.
 * A change to any of these numbers fails the build. To accept a change on
 * purpose: `npm run golden:update`, then say why in the pull request.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { allNodes } from "../src/calc/registry.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "../src/fixtures/southlake.js";

const FILE = new URL("./golden/southlake.json", import.meta.url);

describe("golden results (covers ACC-001)", () => {
  it("matches the recorded output hash of every node", () => {
    const engine = new Engine(allNodes);
    const hashes = engine.run(southlakeState()).outputHashes;
    const sample = { volumes: engine.result("volumes").rows };
    if (process.env.GOLDEN_UPDATE) {
      writeFileSync(FILE, JSON.stringify({ hashes, sample }, null, 2) + "\n");
    }
    const golden = JSON.parse(readFileSync(FILE, "utf8"));
    expect(hashes).toEqual(golden.hashes);
  });
});
