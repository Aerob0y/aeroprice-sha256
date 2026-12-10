import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/engine/canonical.js";
import { sha256Hex } from "../src/engine/sha256.js";

describe("hashing", () => {
  it("matches the standard SHA-256 (covers ENG-009)", () => {
    for (const text of ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(1000), "Southlake – FY2028"]) {
      expect(sha256Hex(text)).toBe(createHash("sha256").update(text, "utf8").digest("hex"));
    }
  });

  it("ignores object key order (covers ENG-006)", () => {
    expect(canonicalJson({ b: 1, a: [1, { d: 2, c: 3 }] })).toBe(canonicalJson({ a: [1, { c: 3, d: 2 }], b: 1 }));
  });
});
