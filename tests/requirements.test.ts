/**
 * Every SHALL requirement in a spec.md file under docs names a test, and every
 * requirement id a test claims to cover exists. Requirement lines look like:
 *   - **ENG-001** The engine SHALL ...
 * Tests claim coverage with "(covers ENG-001)" in the test name or a comment.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function walk(dir: string, match: (p: string) => boolean): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p, match) : match(p) ? [p] : [];
  });
}

const ID = /[A-Z]+(?:-[A-Z]+)*-\d{3}/g;
const specIds = new Set(
  walk("docs", (p) => p.endsWith("spec.md")).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/^- \*\*([A-Z]+(?:-[A-Z]+)*-\d{3})\*\*/gm)].map((m) => m[1]!),
  ),
);
const covered = new Set(
  walk("tests", (p) => p.endsWith(".test.ts")).flatMap((f) =>
    [...readFileSync(f, "utf8").matchAll(/covers ([A-Z0-9, -]+)\)/g)].flatMap((m) => m[1]!.match(ID) ?? []),
  ),
);

describe("requirements traceability (covers DOC-001)", () => {
  it("finds requirements in the specs", () => {
    expect(specIds.size).toBeGreaterThan(0);
  });
  it("has a test for every requirement", () => {
    expect([...specIds].filter((id) => !covered.has(id)).sort()).toEqual([]);
  });
  it("has no test claiming a requirement that does not exist", () => {
    expect([...covered].filter((id) => !specIds.has(id)).sort()).toEqual([]);
  });
});
