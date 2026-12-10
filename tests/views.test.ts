/**
 * Key chart views (docs/modules/graphing/catalogue.md): the specs and transforms behind each view, checked on the
 * Southlake Regional results.
 */
import { Decimal } from "../src/calc/decimal.js";
import { describe, expect, it } from "vitest";
import type { ChartData } from "../src/contracts/chart.js";
import type { Table } from "../src/contracts/table.js";
import { averagePriceNode } from "../src/calc/nodes/averagePrice.js";
import { modelNodes } from "../src/calc/registry.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate } from "../src/graphing/aggregate.js";
import { averagePriceSpec, BLOCKS, buildingBlocksData, periodStarts, pricedEndPoints, pricePathSpec, REQUIREMENT } from "../src/graphing/views.js";
import { withPeriodLabels, withPeriodMarks } from "../src/app/components/Views.js";
import { southlakeState } from "./southlake.js";

const engine = (() => {
  const state = southlakeState();
  const e = new Engine(modelNodes(state.datasets));
  const report = e.run(state);
  if (Object.keys(report.errors).length) throw new Error(JSON.stringify(report.errors));
  return e;
})();
const result = (n: string): Table => engine.result(n);
const BASE_BOARD = { version: "Base", baseline: "Board" };
const sum = (vals: (string | null | undefined)[]) => vals.reduce((t, v) => (v === null || v === undefined ? t : t.plus(v)), new Decimal(0));
type Series = Record<string, unknown>;
const seriesOf = (o: unknown) => (o as { series: Series[] }).series;
const valueAt = (data: ChartData, name: string, cat: string) => data.series.find((s) => s.name === name)!.values[data.categories.indexOf(cat)];

describe("prices views", () => {
  it("draws one line per charge of the chosen basis, and the baseline's charges as their own series (covers GRA-PRICE-001)", () => {
    const data = aggregate(result("prices"), pricePathSpec(BASE_BOARD, "Passengers"));
    expect(data.versions).toEqual({ list: ["Base", "Board"], primary: "Base" });
    expect(data.series.map((s) => s.name)).toEqual([
      "Domestic jet passenger (Base)", "Domestic jet passenger (Board)",
      "Domestic turboprop passenger (Base)", "Domestic turboprop passenger (Board)",
      "International passenger (Base)", "International passenger (Board)",
    ]);
    const row = result("prices").rows.find((r) => r.Version === "Board" && r.FY === "FY2030" && r.Charge === "International passenger")!;
    // aggregate sums with decimal.js at 20 significant digits.
    expect(new Decimal(valueAt(data, "International passenger (Board)", "FY2030")!).minus(String(row.Price)).abs().lt("1e-15")).toBe(true);
    // No baseline: one series per charge, no version split.
    const alone = aggregate(result("prices"), pricePathSpec({ version: "Base", baseline: null }, "MCTOW"));
    expect(alone.versions).toBeNull();
    expect(alone.series.map((s) => s.name)).toEqual(["Landing 30t and over", "Landing under 30t"]);
  });

  it("marks the first year of each pricing period (covers GRA-PRICE-002)", () => {
    const starts = periodStarts(result("prices"));
    expect(starts).toEqual([{ period: "PSE4", at: "FY2028" }]);
    const two: Table = { name: "t", columns: [], rows: [{ Period: "B", FY: "FY2033" }, { Period: "A", FY: "FY2029" }, { Period: "A", FY: "FY2028" }, { Period: null, FY: "FY2027" }] };
    expect(periodStarts(two)).toEqual([{ period: "A", at: "FY2028" }, { period: "B", at: "FY2033" }]);
    const data = aggregate(result("prices"), pricePathSpec(BASE_BOARD, "Passengers"));
    const option = withPeriodMarks([...starts, { period: "PSE9", at: "FY2099" }])({ series: data.series.map((s) => ({ name: s.name, data: [] })) }, data);
    const [first, ...rest] = seriesOf(option);
    expect((first!.markLine as { data: unknown[] }).data).toEqual([{ xAxis: "FY2028", name: "PSE4" }]);
    expect(rest.every((s) => s.markLine === undefined)).toBe(true);
  });

  it("charts the average price per passenger by version, labelled on the first year of each period (covers GRA-PRICE-003)", () => {
    const table = result("average_price");
    const data = aggregate(table, averagePriceSpec(BASE_BOARD));
    expect(data.series.map((s) => s.name)).toEqual(["Base", "Board"]);
    const values = data.series.map((s) => s.values.map((v) => (v === null ? null : Number(v))));
    const option = withPeriodLabels(periodStarts(table), (v) => `$${v.toFixed(2)}`)({ series: values.map((d) => ({ data: d })) }, data);
    const [base, board] = seriesOf(option).map((s) => s.data as unknown[]);
    const at = data.categories.indexOf("FY2028");
    expect(base![at]).toMatchObject({ value: values[0]![at], label: { show: true } });
    expect(base!.filter((v) => typeof v === "object" && v !== null)).toHaveLength(1);
    expect(board!.every((v) => typeof v !== "object" || v === null)).toBe(true);
  });
});

describe("average_price node", () => {
  it("is passenger revenue over passengers across the passenger charges, by version and year (covers CALC-AVG-001)", () => {
    const prices = result("prices").rows;
    for (const r of result("average_price").rows) {
      const pax = prices.filter((p) => p.Version === r.Version && p.FY === r.FY && p.Basis === "Passengers");
      expect(pax.length).toBe(3);
      const revenue = sum(pax.map((p) => String(p.Revenue)));
      const volume = sum(pax.map((p) => String(p.Volume)));
      expect(r["Average price"]).toBe(revenue.times(1000).dividedBy(volume).toString());
      expect(r.Revenue).toBe(revenue.toString());
      expect(r.Passengers).toBe(volume.toString());
    }
    expect(new Set(result("average_price").rows.map((r) => r.Version))).toEqual(new Set(result("prices").rows.map((r) => r.Version)));
  });

  it("leaves the average blank in a year with no passengers and ignores other bases (covers CALC-AVG-001)", () => {
    const prices: Table = {
      name: "prices",
      columns: [],
      rows: [
        { Version: "V", FY: "FY1", Period: "P", Basis: "Passengers", Revenue: "0", Volume: "0" },
        { Version: "V", FY: "FY2", Period: "P", Basis: "Passengers", Revenue: "10", Volume: "3" },
        { Version: "V", FY: "FY2", Period: "P", Basis: "MCTOW", Revenue: "99", Volume: "1" },
      ],
    };
    const rows = averagePriceNode.run({ datasets: {}, settings: {}, nodes: { prices } }).rows;
    expect(rows.map((r) => [r.FY, r["Average price"], r.Revenue])).toEqual([["FY1", null, "0"], ["FY2", new Decimal(10000).dividedBy(3).toString(), "10"]]);
  });
});

describe("required revenue view", () => {
  const priced = pricedEndPoints(result("prices"));

  it("stacks the blocks to the revenue requirement of the same rows in every year (covers GRA-RR-001)", () => {
    const data = buildingBlocksData(result("building_blocks"), BASE_BOARD, priced);
    expect(data.series.map((s) => s.name)).toEqual([...BLOCKS, REQUIREMENT, `${REQUIREMENT} (Board)`]);
    expect(data.categories).toEqual(["FY2026", "FY2027", "FY2028", "FY2029", "FY2030", "FY2031", "FY2032"]);
    data.categories.forEach((fy, i) => {
      const stack = sum(BLOCKS.map((b) => valueAt(data, b, fy)));
      expect(stack.minus(data.series[BLOCKS.length]!.values[i]!).abs().lt("1e-12")).toBe(true);
      const rows = result("building_blocks").rows.filter((r) => r.Version === "Base" && r.FY === fy && priced.includes(String(r["End point"])));
      expect(sum(rows.map((r) => String(r[REQUIREMENT]))).minus(data.series[BLOCKS.length]!.values[i]!).abs().lt("1e-12")).toBe(true);
    });
    expect(data.series.find((s) => s.name === "Revaluation")!.values.every((v) => v === null || Number(v) <= 0)).toBe(true);
    expect(priced).not.toContain("Commercial");
  });

  it("filters to one end point when one is chosen (covers GRA-RR-002)", () => {
    const data = buildingBlocksData(result("building_blocks"), { version: "Base", baseline: null }, ["International"]);
    expect(data.series.map((s) => s.name)).toEqual([...BLOCKS, REQUIREMENT]);
    const row = result("building_blocks").rows.find((r) => r.Version === "Base" && r.FY === "FY2030" && r["End point"] === "International")!;
    for (const m of [...BLOCKS, REQUIREMENT]) expect(new Decimal(valueAt(data, m, "FY2030")!).minus(String(row[m])).abs().lt("1e-15")).toBe(true);
  });
});
