/** Calculation code may not read the clock, random numbers, locale, the network or the environment. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const BANNED: Array<[RegExp, string]> = [
  [/\bnew Date\b|\bDate\.now\b/, "the clock"],
  [/\bMath\.random\b/, "random numbers"],
  [/\bperformance\.now\b/, "the clock"],
  [/\btoLocale\w*\b|\bIntl\./, "locale settings"],
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b/, "the network"],
  [/\bprocess\.|\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/, "the environment"],
  [/\bMath\.(sin|cos|tan|exp|log|pow|sqrt|atan2?|asin|acos|sinh|cosh|tanh|cbrt|hypot)\b/, "maths functions that can differ between JavaScript engines (use Decimal)"],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("calculation purity (covers CALC-001)", () => {
  for (const file of files("src/calc")) {
    it(`${file} uses no banned calls`, () => {
      const text = readFileSync(file, "utf8");
      const found = BANNED.filter(([re]) => re.test(text)).map(([, why]) => why);
      expect(found, `${file} reads ${found.join(", ")}`).toEqual([]);
    });
  }
});
