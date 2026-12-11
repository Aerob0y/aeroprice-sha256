/** What's in the price: the price split by building block (spec CALC-BUP, GRA-018; chart C03). */
import { describe, expect, it } from "vitest";
import { priceBuildUpSpec } from "../src/app/components/Explorer.js";
import { Decimal } from "../src/calc/decimal.js";
import { BUILDING_BLOCKS } from "../src/calc/nodes/buildingBlocks.js";
import { NOT_SPLIT, PRICE_BLOCKS, PRICE_BUILD_UP, priceBuildUpNode } from "../src/calc/nodes/priceBuildUp.js";
import { PRICES } from "../src/calc/nodes/prices.js";
import { modelNodes } from "../src/calc/registry.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate } from "../src/graphing/aggregate.js";
import { southlakeState } from "./southlake.js";

const d = (v: unknown) => new Decimal(String(v));

describe("price build-up on Southlake", () => {
  const state = southlakeState();
  const engine = new Engine(modelNodes(state.datasets));
  const report = engine.run(state);
  const table = engine.result(PRICE_BUILD_UP);
  const prices = engine.result(PRICES);
  const blocks = engine.result(BUILDING_BLOCKS);

  it("splits each price by its end point's blocks and the parts add to the price exactly (covers CALC-BUP-001)", () => {
    expect(report.errors).toEqual({});
    expect(table.rows).toHaveLength(prices.rows.length * PRICE_BLOCKS.length);
    for (const p of prices.rows) {
      const mine = table.rows.filter((r) => r.Version === p.Version && r.FY === p.FY && r.Charge === p.Charge);
      expect(mine.map((r) => r.Block)).toEqual([...PRICE_BLOCKS]);
      const sum = mine.reduce((s, r) => s.plus(d(r["Part of price"])), new Decimal(0));
      expect(sum.equals(d(p.Price)), `${String(p.Version)} ${String(p.FY)} ${String(p.Charge)}`).toBe(true);
      const bb = blocks.rows.find((b) => b.Version === p.Version && b.FY === p.FY && b["End point"] === p.Recovers);
      // A levy before its first year has no requirement and a zero price: every part is 0.
      if (!bb || d(bb["Revenue requirement"]).isZero()) {
        expect(d(p.Price).isZero()).toBe(true);
        for (const r of mine) expect(d(r["Part of price"]).isZero()).toBe(true);
        continue;
      }
      for (const r of mine) {
        const expected = d(p.Price).times(d(bb[String(r.Block)])).dividedBy(d(bb["Revenue requirement"]));
        expect(d(r["Part of price"]).minus(expected).abs().lte("1e-25")).toBe(true);
        expect(d(r["Share of requirement"]).minus(d(bb[String(r.Block)]).dividedBy(d(bb["Revenue requirement"]))).abs().lte("1e-30")).toBe(true);
      }
    }
  });

  it("checks Base, International passenger, FY2030: the stack's total equals the price (covers CALC-BUP-001, GRA-018)", () => {
    const price = prices.rows.find((r) => r.Version === "Base" && r.FY === "FY2030" && r.Charge === "International passenger")!.Price;
    const spec = { ...priceBuildUpSpec(table, "What's in the price"), filters: { Version: ["Base"], Charge: ["International passenger"] } };
    const data = aggregate(table, spec);
    const i = data.categories.indexOf("FY2030");
    const total = data.series.reduce((s, x) => s.plus(d(x.values[i] ?? 0)), new Decimal(0));
    // Chart sums keep 20 significant digits (graphing's Decimal); the node's parts add to the price exactly.
    expect(total.minus(d(price)).abs().lte("1e-15")).toBe(true);
    const parts = table.rows.filter((r) => r.Version === "Base" && r.FY === "FY2030" && r.Charge === "International passenger");
    expect(parts.reduce((s, r) => s.plus(d(r["Part of price"])), new Decimal(0)).equals(d(price))).toBe(true);
  });

  it("gives the whole price as Not split when the end point has no requirement that year (covers CALC-BUP-002)", () => {
    const priced = prices.rows.find((r) => !d(r.Price).isZero())!;
    const p: Table = { ...prices, rows: [{ ...priced, FY: "FY2099" }] };
    const out = priceBuildUpNode.run({ datasets: {}, settings: {}, nodes: { [PRICES]: p, [BUILDING_BLOCKS]: blocks } }).rows;
    expect(out.map((r) => r.Block)).toEqual([...PRICE_BLOCKS, NOT_SPLIT]);
    expect(out.at(-1)!["Part of price"]).toBe(d(priced.Price).toString());
    for (const r of out.slice(0, -1)) {
      expect(d(r["Part of price"]).isZero()).toBe(true);
      expect(r["Share of requirement"]).toBeNull();
    }
  });

  it("presets a stacked chart of one charge by block with revaluation below zero (covers GRA-018)", () => {
    const spec = priceBuildUpSpec(table, "What's in the price");
    expect(spec).toMatchObject({ node: PRICE_BUILD_UP, measure: "Part of price", x: "FY", series: "Block", type: "stacked" });
    expect(spec.filters.Version).toEqual(["Base"]);
    expect(spec.filters.Charge).toEqual(["Domestic jet passenger"]); // the first passenger charge
    // Revalued (land) assets sit in the airfield, so a landing charge shows revaluation.
    const data = aggregate(table, { ...spec, filters: { ...spec.filters, Charge: ["Landing under 30t"] } });
    const reval = data.series.find((s) => s.name === "Revaluation")!;
    expect(reval.values.every((v) => v !== null && d(v).lte(0))).toBe(true);
    expect(reval.values.some((v) => d(v).lt(0))).toBe(true);
    for (const s of data.series.filter((x) => x.name !== "Revaluation")) expect(s.values.every((v) => v === null || d(v).gte(0))).toBe(true);
  });
});
