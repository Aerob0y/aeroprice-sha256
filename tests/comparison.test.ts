/** Version comparison against a base version (spec CALC-CMP). */
import { describe, expect, it } from "vitest";
import { Decimal } from "../src/calc/decimal.js";
import { BUILDING_BLOCKS } from "../src/calc/nodes/buildingBlocks.js";
import { COMPARISON, compareVersions, comparisonBases } from "../src/calc/nodes/comparison.js";
import { PRICES } from "../src/calc/nodes/prices.js";
import { modelNodes } from "../src/calc/registry.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));
const BLOCKS = ["Opex", "Depreciation", "Revaluation", "Return on capital", "Tax"];

describe("comparison on Southlake", () => {
  const state = southlakeState();
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);
  const rows = engine.result(COMPARISON).rows;
  const prices = engine.result(PRICES);
  const blocks = engine.result(BUILDING_BLOCKS);

  it("compares each priced version with its parent, or the nearest priced ancestor (covers CALC-CMP-001)", () => {
    expect(report.errors).toEqual({});
    const pairs = [...new Set(rows.map((r) => `${String(r.Version)} vs ${String(r["Base version"])}`))].sort();
    expect(pairs).toEqual(["Board vs Base", "High pax vs Base", "Tilt -2% vs Base", "Washup vs Board"]);
    const versions: Table = {
      name: "versions",
      columns: [{ name: "Version", role: "dimension", type: "string" }, { name: "Parent", role: "attribute", type: "string" }],
      rows: [{ Version: "A", Parent: null }, { Version: "B", Parent: "A" }, { Version: "C", Parent: "B" }],
    };
    expect(comparisonBases(versions, ["A", "C"])).toEqual([["C", "A"]]);
    expect(new Set(rows.map((r) => r.Measure))).toEqual(new Set(["Price", "Revenue", ...BLOCKS, "Revenue requirement"]));
  });

  it("gives value, base value, difference and % difference (covers CALC-CMP-002)", () => {
    const price = (v: string) => prices.rows.find((r) => r.Version === v && r.FY === "FY2030" && r.Charge === "International passenger")!.Price;
    const row = rows.find((r) => r.Version === "Board" && r.FY === "FY2030" && r.Measure === "Price" && r.Item === "International passenger")!;
    expect(row.Value).toBe(String(price("Board")));
    expect(row["Base value"]).toBe(String(price("Base")));
    expect(d(row.Difference).equals(d(price("Board")).minus(d(price("Base"))))).toBe(true);
    expect(d(row["% difference"]).equals(d(row.Difference).dividedBy(d(row["Base value"])))).toBe(true);
    for (const r of rows) {
      expect(d(r.Value).minus(d(r["Base value"])).equals(d(r.Difference))).toBe(true);
      if (d(r["Base value"]).isZero()) expect(r["% difference"]).toBeNull();
    }
  });

  it("shows zero difference for a version compared with itself (covers CALC-CMP-003)", () => {
    const self = compareVersions(prices, blocks, [["Board", "Board"]]).rows;
    expect(self.length).toBeGreaterThan(0);
    for (const r of self) {
      expect(d(r.Difference).isZero()).toBe(true);
      if (r["% difference"] !== null) expect(d(r["% difference"]).isZero()).toBe(true);
    }
  });

  it("has differences that add up to the change in totals (covers CALC-CMP-003)", () => {
    for (const version of ["Board", "High pax"]) {
      const mine = rows.filter((r) => r.Version === version);
      for (const fy of new Set(mine.map((r) => String(r.FY)))) {
        const inYear = mine.filter((r) => r.FY === fy);
        // Revenue: sum of differences over charges = change in total revenue
        const total = (v: string) => prices.rows.filter((r) => r.Version === v && r.FY === fy).reduce((s, r) => s.plus(d(r.Revenue)), new Decimal(0));
        const revDiff = inYear.filter((r) => r.Measure === "Revenue").reduce((s, r) => s.plus(d(r.Difference)), new Decimal(0));
        expect(revDiff.minus(total(version).minus(total("Base"))).abs().lte("1e-20")).toBe(true);
        // Blocks: differences add to the requirement's difference, per end point
        for (const end of new Set(inYear.filter((r) => r.Measure === "Revenue requirement").map((r) => r.Item))) {
          const at = inYear.filter((r) => r.Item === end);
          const parts = at.filter((r) => BLOCKS.includes(String(r.Measure))).reduce((s, r) => s.plus(d(r.Difference)), new Decimal(0));
          const req = d(at.find((r) => r.Measure === "Revenue requirement")!.Difference);
          expect(parts.minus(req).abs().lte("1e-20"), `${version} ${fy} ${String(end)}`).toBe(true);
        }
      }
    }
    // Board raises terminal cost, so its terminal requirement is higher than Base's somewhere
    expect(rows.some((r) => r.Version === "Board" && r.Measure === "Revenue requirement" && d(r.Difference).gt(0))).toBe(true);
    // High pax spreads costs over more passengers, so some passenger price is lower
    expect(rows.some((r) => r.Version === "High pax" && r.Measure === "Price" && d(r.Difference).lt(0))).toBe(true);
  });
});
