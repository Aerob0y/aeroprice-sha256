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
import { capexMovedData, FALL, movedBars, RISE, TOTAL, washupMovedData, changeSpec, POOL_ASSETS, POOL_OPEX, poolCarriesData, poolRoutes, poolSplitSpec, pricedSharePoolSpec, assetClassSpec, assetClassTable, assetRollData, CLOSING, needsOwnAxis, NEW_CAPEX, OPENING, ROLL_DOWN, ROLL_UP, averagePriceSpec, BLOCKS, capexProjectsData, capexTotalData, labelFits, largestProjectsData, buildingBlocksData, OPEX_REAL, opexPerPassengerData, opexShareSpec, opexSpec, PER_PAX, PER_PAX_REAL, periodStarts, pricedEndPoints, pricePathSpec, REQUIREMENT } from "../src/graphing/views.js";
import { cpiIndexNode } from "../src/calc/nodes/cpiIndex.js";
import { opexShareNode } from "../src/calc/nodes/opexMeasures.js";
import { movedDecorate, textOn, withPeriodLabels, withPeriodMarks } from "../src/app/components/Views.js";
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
      "Baggage development levy (Base)", "Baggage development levy (Board)",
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
    // The baggage levy's own period (BDL1) starts a year before the global one.
    expect(starts).toEqual([{ period: "BDL1", at: "FY2027" }, { period: "PSE4", at: "FY2028" }]);
    const two: Table = { name: "t", columns: [], rows: [{ Period: "B", FY: "FY2033" }, { Period: "A", FY: "FY2029" }, { Period: "A", FY: "FY2028" }, { Period: null, FY: "FY2027" }] };
    expect(periodStarts(two)).toEqual([{ period: "A", at: "FY2028" }, { period: "B", at: "FY2033" }]);
    const data = aggregate(result("prices"), pricePathSpec(BASE_BOARD, "Passengers"));
    const option = withPeriodMarks([...starts, { period: "PSE9", at: "FY2099" }])({ series: data.series.map((s) => ({ name: s.name, data: [] })) }, data);
    const [first, ...rest] = seriesOf(option);
    expect((first!.markLine as { data: unknown[] }).data).toEqual([{ xAxis: "FY2027", name: "BDL1" }, { xAxis: "FY2028", name: "PSE4" }]);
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
      // Three passenger charges and the baggage levy, paid by the same passengers: its revenue counts, its passengers do not.
      expect(pax.length).toBe(4);
      const revenue = sum(pax.map((p) => String(p.Revenue)));
      const volume = sum(pax.filter((p) => p.Charge !== "Baggage development levy").map((p) => String(p.Volume)));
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

describe("opex views", () => {
  const priced = pricedEndPoints(result("prices"));
  const close = (a: string | null | undefined, b: Decimal | string) => expect(new Decimal(a!).minus(b).abs().lt("1e-9")).toBe(true);

  it("sums only allocated opex whose end point a charge recovers, and priced plus unpriced is all opex (covers GRA-OPEX-001)", () => {
    const pick = { version: "Base", baseline: null };
    const pricedData = aggregate(result("allocated:opex"), opexSpec(pick, priced, []));
    const all = aggregate(result("input:opex"), opexSpec(pick, null, []));
    expect(pricedData.seriesColumn).toBe("Division");
    const alloc = result("allocated:opex").rows.filter((r) => r.Version === "Base");
    for (const fy of all.categories) {
      const p = sum(pricedData.series.map((s) => s.values[pricedData.categories.indexOf(fy)]));
      const unpriced = sum(alloc.filter((r) => r.FY === fy && !priced.includes(String(r["End point"]))).map((r) => String(r.Amount)));
      close(p.toString(), sum(alloc.filter((r) => r.FY === fy && priced.includes(String(r["End point"]))).map((r) => String(r.Amount))));
      close(p.plus(unpriced).toString(), sum(all.series.map((s) => s.values[all.categories.indexOf(fy)])));
    }
    // Drill: one division splits into its departments.
    const down = aggregate(result("allocated:opex"), opexSpec(pick, priced, ["Operations"]));
    expect(down.seriesColumn).toBe("Department");
    expect(down.series.map((s) => s.name)).toContain("Airfield");
  });

  it("draws the priced share of each division by year from opex_share (covers GRA-OPEX-002)", () => {
    const data = aggregate(result("opex_share"), opexShareSpec({ version: "Base", baseline: null }));
    const divisions = [...new Set(result("input:opex").rows.map((r) => String(r.Division)))].sort();
    expect(data.series.map((s) => s.name)).toEqual(divisions);
    const row = result("opex_share").rows.find((r) => r.Version === "Base" && r.FY === "FY2030" && r.Division === "Operations")!;
    close(valueAt(data, "Operations", "FY2030"), String(row["Priced share"]));
    expect(Number(valueAt(data, "Commercial", "FY2030") ?? 0)).toBe(0);
  });

  it("charts opex per passenger nominal and in first-year dollars, and real priced opex (covers GRA-OPEX-003)", () => {
    const data = opexPerPassengerData(result("opex_per_passenger"), "Base");
    expect(data.series.map((s) => s.name)).toEqual([PER_PAX, PER_PAX_REAL, OPEX_REAL]);
    const row = result("opex_per_passenger").rows.find((r) => r.Version === "Base" && r.FY === "FY2031")!;
    close(valueAt(data, PER_PAX, "FY2031"), String(row["Opex per passenger"]));
    close(valueAt(data, PER_PAX_REAL, "FY2031"), String(row["Opex per passenger (real)"]));
    close(valueAt(data, OPEX_REAL, "FY2031"), String(row["Priced opex (real)"]));
    expect(valueAt(data, PER_PAX, "FY2026")).toBe(valueAt(data, PER_PAX_REAL, "FY2026"));
  });
});

describe("opex and CPI nodes", () => {
  it("gives total, priced and priced share of opex by version, year and division (covers CALC-OPX-003)", () => {
    const priced = pricedEndPoints(result("prices"));
    const share = result("opex_share").rows;
    for (const r of share.filter((x) => x.Version === "Base")) {
      const total = sum(result("input:opex").rows.filter((o) => o.Version === "Base" && o.FY === r.FY && o.Division === r.Division).map((o) => String(o.Amount)));
      const p = sum(result("allocated:opex").rows.filter((o) => o.Version === "Base" && o.FY === r.FY && o.Division === r.Division && priced.includes(String(o["End point"]))).map((o) => String(o.Amount)));
      expect(r["Total opex"]).toBe(total.toString());
      expect(r["Priced opex"]).toBe(p.toString());
      expect(r["Priced share"]).toBe(p.dividedBy(total).toString());
    }
    const opex: Table = { name: "input:opex", columns: [], rows: [{ Version: "V", FY: "FY1", Division: "D", Amount: "0", Pool: "P" }] };
    const allocated: Table = { name: "allocated:opex", columns: [], rows: [{ Version: "V", FY: "FY1", Division: "D", Amount: "0", "End point": "E" }] };
    const charges: Table = { name: "charges", columns: [], rows: [{ Charge: "C", Recovers: "E" }] };
    const rows = opexShareNode.run({ datasets: { charges }, settings: {}, nodes: { "input:opex": opex, "allocated:opex": allocated } }).rows;
    expect(rows).toEqual([{ Version: "V", FY: "FY1", Division: "D", "Total opex": "0", "Priced opex": "0", "Priced share": null }]);
  });

  it("gives priced opex per passenger, nominal and in first-year dollars (covers CALC-OPX-004)", () => {
    for (const r of result("opex_per_passenger").rows) {
      const opex = sum(result("opex_share").rows.filter((o) => o.Version === r.Version && o.FY === r.FY).map((o) => String(o["Priced opex"])));
      const pax = sum(result("input:traffic").rows.filter((t) => t.Version === r.Version && t.FY === r.FY).map((t) => String(t.Passengers)));
      const index = result("cpi_index").rows.find((c) => c.Version === r.Version && c.FY === r.FY)!["CPI index"];
      expect(r["Priced opex"]).toBe(opex.toString());
      expect(r.Passengers).toBe(pax.toString());
      const per = opex.times(1000).dividedBy(pax);
      expect(r["Opex per passenger"]).toBe(per.toString());
      expect(r["Opex per passenger (real)"]).toBe(per.dividedBy(String(index)).toString());
      expect(r["Priced opex (real)"]).toBe(opex.dividedBy(String(index)).toString());
    }
  });

  it("indexes CPI from 1 in the first model year, blank after a year with no CPI, held after the last CPI row (covers CALC-CPI-001, CALC-PAR-002)", () => {
    const base = result("cpi_index").rows.filter((r) => r.Version === "Base");
    expect(base[0]).toMatchObject({ FY: "FY2026", "CPI index": "1" });
    expect(base[1]!["CPI index"]).toBe(new Decimal(1).times("1.025").toString());
    expect(base[2]!["CPI index"]).toBe(new Decimal("1.025").times("1.023").toString());
    const parameters: Table = {
      name: "input:parameters",
      columns: [],
      rows: [
        { Version: "V", FY: "All years", Parameter: "WACC", Value: "0.07" },
        { Version: "V", FY: "FY2", Parameter: "CPI", Value: "0.1" },
        { Version: "V", FY: "FY4", Parameter: "CPI", Value: "0.1" },
      ],
    };
    const timegrid: Table = { name: "timegrid", columns: [], rows: [{ fy: "FY1" }, { fy: "FY2" }, { fy: "FY3" }, { fy: "FY4" }] };
    const rows = cpiIndexNode.run({ datasets: {}, settings: {}, nodes: { "input:parameters": parameters, timegrid } }).rows;
    // FY3 has no CPI between two dated rows: blank from there on.
    expect(rows.map((r) => r["CPI index"])).toEqual(["1", "1.1", null, null]);
    // After the last dated CPI the rate is held (CALC-PAR-002).
    const held = { ...parameters, rows: parameters.rows.filter((r) => r.FY !== "FY4") };
    const rows2 = cpiIndexNode.run({ datasets: {}, settings: {}, nodes: { "input:parameters": held, timegrid } }).rows;
    expect(rows2.map((r) => r["CPI index"])).toEqual(["1", "1.1", "1.21", "1.331"]);
  });
});

describe("capex views", () => {
  const capex = () => result("input:capex");

  it("draws projects of the threshold or more, or called out, on their own and the rest as each group's other (covers GRA-CAPEX-001)", () => {
    const { data, minor } = capexProjectsData(capex(), "Base");
    expect(data.series.map((s) => [s.group, s.name])).toEqual([
      ["Airfield", "2.1.01 Runway reseal"], ["Airfield", "1.2.01 Apron extension"], ["Airfield", "Airfield other"],
      ["Commercial", "Commercial other"], ["Corporate", "Corporate other"], ["Landside", "Landside other"],
      ["Terminal", "1.1.01 Terminal expansion stage 1"], ["Terminal", "1.1.02 Terminal expansion stage 2"], ["Terminal", "Terminal other"],
    ]);
    expect(minor).toEqual(["Airfield other", "Commercial other", "Corporate other", "Landside other", "Terminal other"]);
    // A lower threshold names more projects; a Call out flag names a small one.
    expect(capexProjectsData(capex(), "Base", "2500").data.series.map((s) => s.name)).toContain("3.1.02 Hotel site servicing");
    const flaggedTable: Table = {
      ...capex(),
      rows: capex().rows.map((r) => (r.Project === "2.2.01 Check-in kiosks" ? { ...r, "Call out": "Y" } : r)),
    };
    const flaggedData = capexProjectsData(flaggedTable, "Base").data;
    const named = flaggedData.series.map((s) => s.name);
    expect(named).toContain("2.2.01 Check-in kiosks");
    // Terminal other keeps the projects still below the threshold (the baggage system stages), less the kiosks.
    const otherTotal = (d: ChartData) => sum(d.series.find((s) => s.name === "Terminal other")?.values ?? []);
    expect(otherTotal(data).minus(otherTotal(flaggedData)).equals(sum(flaggedData.series.find((s) => s.name === "2.2.01 Check-in kiosks")!.values))).toBe(true);
  });

  it("adds each year's segments to that year's capex exactly, for this version and the baseline total (covers GRA-CAPEX-002)", () => {
    for (const version of ["Base", "Board", "Washup"]) {
      const { data } = capexProjectsData(capex(), version);
      const total = capexTotalData(capex(), version);
      expect(data.categories).toEqual(total.categories);
      data.categories.forEach((fy, i) => {
        const direct = sum(capex().rows.filter((r) => r.Version === version && r.FY === fy).map((r) => String(r.Amount)));
        expect(sum(data.series.map((s) => s.values[i])).toString()).toBe(direct.toString());
        expect(total.series[0]!.values[i]).toBe(direct.toString());
      });
    }
  });

  it("draws a segment's label only when it fits inside the segment (covers GRA-CAPEX-003)", () => {
    expect(labelFits(1000, 20000, 300)).toBe(true); // 15 px
    expect(labelFits(900, 20000, 300)).toBe(false); // 13.5 px
    expect(labelFits(0, 20000, 300)).toBe(false);
    expect(labelFits(10, 0, 300)).toBe(false);
    expect(textOn("#257de0")).toBe("#ffffff");
    expect(textOn("#f2a600")).toBe("#1f1f1e");
  });

  it("lists the twelve largest projects, largest first, with the part allocated to priced end points (covers GRA-CAPEX-004)", () => {
    const priced = pricedEndPoints(result("prices"));
    const data = largestProjectsData(capex(), result("allocated:capex"), "Base", priced);
    expect(data.categories.slice(0, 3)).toEqual(["1.1.01 Terminal expansion stage 1", "1.1.02 Terminal expansion stage 2", "2.1.01 Runway reseal"]);
    expect(data.categories.length).toBeLessThanOrEqual(12);
    const totals = data.series[0]!.values.map(Number);
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    expect(largestProjectsData(capex(), undefined, "Base", priced, 3).categories).toHaveLength(3);
    const land = data.categories.indexOf("3.1.01 Land purchase");
    const pricedLand = sum(result("allocated:capex").rows.filter((r) => r.Version === "Base" && r.Project === "3.1.01 Land purchase" && priced.includes(String(r["End point"]))).map((r) => String(r.Amount)));
    expect(new Decimal(data.series[1]!.values[land]!).toString()).toBe(pricedLand.toString());
  });
});

describe("asset views", () => {
  const priced = pricedEndPoints(result("prices"));

  it("rolls opening plus additions and revaluation less depreciation and disposals to closing in every year (covers GRA-AST-001)", () => {
    for (const [table, ends] of [[result("asset_roll"), null], [result("allocated:asset_roll"), priced]] as const) {
      const data = assetRollData(table, BASE_BOARD, ends);
      expect(data.series.map((s) => s.name)).toEqual([...ROLL_UP, ...ROLL_DOWN, OPENING, CLOSING, `${CLOSING} (Board)`]);
      expect(data.categories).toEqual(["FY2026", "FY2027", "FY2028", "FY2029", "FY2030", "FY2031", "FY2032"]);
      data.categories.forEach((fy, i) => {
        const moved = sum([OPENING, ...ROLL_UP, ...ROLL_DOWN].map((m) => valueAt(data, m, fy)));
        expect(moved.minus(valueAt(data, CLOSING, fy)!).abs().lt("1e-9")).toBe(true);
        // All assets: each year opens at last year's close. (Allocated: shares can change between years, so not here.)
        if (i > 0 && ends === null) expect(new Decimal(valueAt(data, OPENING, fy)!).minus(data.series.find((s) => s.name === CLOSING)!.values[i - 1]!).abs().lt("1e-9")).toBe(true);
      });
      // Depreciation and disposals are drawn below zero; additions and revaluation are not.
      for (const m of ROLL_DOWN) expect(data.series.find((s) => s.name === m)!.values.every((v) => v === null || Number(v) <= 0)).toBe(true);
      expect(data.series.find((s) => s.name === "Additions")!.values.some((v) => Number(v) > 0)).toBe(true);
    }
    const direct = sum(result("asset_roll").rows.filter((r) => r.Version === "Board" && r.FY === "FY2031").map((r) => String(r.Closing)));
    const board = assetRollData(result("asset_roll"), BASE_BOARD, null);
    expect(new Decimal(valueAt(board, `${CLOSING} (Board)`, "FY2031")!).minus(direct).abs().lt("1e-9")).toBe(true);
    // The closing line goes on its own axis only when it is more than five times the tallest stack.
    const two = (line: string, bar: string): ChartData => ({ categories: ["A"], series: [{ name: "Bar", values: [bar] }, { name: "Line", values: [line] }], seriesColumn: null, versions: null });
    expect(needsOwnAxis(two("600", "100"), ["Line"])).toBe(true);
    expect(needsOwnAxis(two("400", "-100"), ["Line"])).toBe(false);
  });

  it("puts every capital-plan row into one New capex series, whatever its class, only when asked (covers GRA-AST-002)", () => {
    const roll = result("asset_roll");
    const pick = { version: "Base", baseline: null };
    const within = aggregate(assetClassTable(roll, false), assetClassSpec(pick, null, []));
    const apart = aggregate(assetClassTable(roll, true), assetClassSpec(pick, null, []));
    expect(within.seriesColumn).toBe("Class group");
    expect(within.series.map((s) => s.name)).not.toContain(NEW_CAPEX);
    expect(apart.series.map((s) => s.name)).toContain(NEW_CAPEX);
    const capexClosing = (fy: string) => sum(roll.rows.filter((r) => r.Version === "Base" && r.FY === fy && r.Source === "Capital plan").map((r) => String(r.Closing)));
    for (const fy of apart.categories) {
      expect(new Decimal(valueAt(apart, NEW_CAPEX, fy) ?? "0").minus(capexClosing(fy)).abs().lt("1e-9")).toBe(true);
      // Moving new capex out of its class changes the split, never the total.
      expect(sum(apart.series.map((s) => s.values[apart.categories.indexOf(fy)])).minus(sum(within.series.map((s) => s.values[within.categories.indexOf(fy)]))).abs().lt("1e-9")).toBe(true);
    }
    // Drilling into New capex keeps it one series; drilling into a class group shows its existing classes only.
    expect(aggregate(assetClassTable(roll, true), assetClassSpec(pick, null, [NEW_CAPEX])).series.map((s) => s.name)).toEqual([NEW_CAPEX]);
    const buildings = aggregate(assetClassTable(roll, true), assetClassSpec(pick, null, ["Buildings"]));
    expect(buildings.seriesColumn).toBe("Asset class");
    expect(buildings.series.map((s) => s.name)).not.toContain(NEW_CAPEX);
    // The priced variant reads the allocated asset base of priced end points.
    const pricedData = aggregate(assetClassTable(result("allocated:asset_roll"), true), assetClassSpec(pick, priced, []));
    const direct = sum(result("allocated:asset_roll").rows.filter((r) => r.Version === "Base" && r.FY === "FY2030" && priced.includes(String(r["End point"]))).map((r) => String(r.Closing)));
    expect(sum(pricedData.series.map((s) => s.values[pricedData.categories.indexOf("FY2030")])).minus(direct).abs().lt("1e-9")).toBe(true);
  });
});

describe("allocation views", () => {
  const priced = pricedEndPoints(result("prices"));

  it("splits every pool between end points so that each pool's bar adds to 100% (covers GRA-ALLOC-001)", () => {
    for (const version of ["Base", "Board"]) {
      const data = aggregate(result("allocation"), poolSplitSpec(version, "FY2030"));
      expect(data.seriesColumn).toBe("End point");
      expect(data.categories).toContain("Corporate");
      data.categories.forEach((_, i) => expect(sum(data.series.map((s) => s.values[i])).toString()).toBe("1"));
    }
    // Corporate reaches Commercial by three routes; the tooltip lists each, and they add to the bar's segment.
    const data = aggregate(result("allocation"), poolSplitSpec("Base", "FY2030"));
    const routes = poolRoutes(result("allocation"), "Base", "FY2030").get(JSON.stringify(["Corporate", "Commercial"]))!;
    expect(routes.map((r) => r.route)).toEqual(["Corporate > Airfield > Commercial", "Corporate > Commercial", "Corporate > Floorplate > Commercial"]);
    expect(sum(routes.map((r) => r.share)).toString()).toBe(valueAt(data, "Commercial", "Corporate"));
  });

  it("gives each pool's priced share as the sum of its shares to end points a charge recovers (covers GRA-ALLOC-002)", () => {
    const data = aggregate(result("allocation"), pricedSharePoolSpec(BASE_BOARD, priced));
    expect(data.versions).toEqual({ list: ["Base", "Board"], primary: "Base" });
    for (const fy of ["FY2027", "FY2030"]) {
      const rows = result("allocation").rows.filter((r) => r.Version === "Base" && r.FY === fy && r.Pool === "Floorplate" && priced.includes(String(r["End point"])));
      expect(valueAt(data, "Floorplate (Base)", fy)).toBe(sum(rows.map((r) => String(r.Share))).toString());
    }
    // Floorplate's priced share drops when its split to Commercial rises in FY2030; Board's airfield till keeps 100%.
    expect(Number(valueAt(data, "Floorplate (Base)", "FY2030"))).toBeLessThan(Number(valueAt(data, "Floorplate (Base)", "FY2029")));
    expect(valueAt(data, "Airfield till (Board)", "FY2030")).toBe("1");
    // One chosen end point instead of all priced ones.
    const one = aggregate(result("allocation"), pricedSharePoolSpec({ version: "Base", baseline: null }, ["Commercial"]));
    expect(one.series.map((s) => s.name)).toEqual(["Airfield", "Corporate", "Floorplate"]);
  });

  it("shows the opex and closing asset value of each pool for one year, largest first (covers GRA-ALLOC-003)", () => {
    const data = poolCarriesData(result("allocated:opex"), result("allocated:asset_roll"), "Base", "FY2030");
    expect(data.series.map((s) => s.name)).toEqual([POOL_OPEX, POOL_ASSETS]);
    const direct = (t: Table, m: string, pool: string) => sum(t.rows.filter((r) => r.Version === "Base" && r.FY === "FY2030" && r.Pool === pool).map((r) => String(r[m])));
    for (const pool of data.categories) {
      expect(new Decimal(valueAt(data, POOL_OPEX, pool) ?? "0").minus(direct(result("input:opex"), "Amount", pool)).abs().lt("1e-9")).toBe(true);
      expect(new Decimal(valueAt(data, POOL_ASSETS, pool) ?? "0").minus(direct(result("asset_roll"), "Closing", pool)).abs().lt("1e-9")).toBe(true);
    }
    const totals = data.categories.map((_, i) => sum(data.series.map((s) => s.values[i])).toNumber());
    expect([...totals].sort((a, b) => b - a)).toEqual(totals);
    expect(new Set(data.categories)).toEqual(new Set(["Airfield", "Baggage levy", "Commercial", "Corporate", "Floorplate", "Terminal Services"]));
  });
});

describe("change from baseline", () => {
  it("shows this version's sum less the baseline's by category, a category missing on one side counted as zero (covers GRA-CMP-001)", () => {
    const traffic = result("input:traffic");
    const pick = { version: "High pax", baseline: "Base" };
    const data = aggregate(traffic, changeSpec(pick, "input:traffic", "Passengers", "Market")!);
    expect(data.difference).toEqual({ version: "High pax", baseline: "Base" });
    expect(data.versions).toBeNull();
    expect(data.series.map((s) => s.name)).toEqual(["Domestic", "General aviation", "International"]);
    const pax = (version: string, fy: string, market: string) => sum(traffic.rows.filter((r) => r.Version === version && r.FY === fy && r.Market === market).map((r) => String(r.Passengers)));
    for (const fy of data.categories) {
      expect(valueAt(data, "Domestic", fy)).toBe(pax("High pax", fy, "Domestic").minus(pax("Base", fy, "Domestic")).toString());
      expect(valueAt(data, "International", fy)).toBe("0");
      expect(valueAt(data, "General aviation", fy) ?? "0").toBe(pax("High pax", fy, "General aviation").minus(pax("Base", fy, "General aviation")).toString());
    }
    expect(data.series[0]!.values.some((v) => Number(v) > 0)).toBe(true);
    // Reversed, the growth shows below zero; no baseline, no comparison.
    const back = aggregate(traffic, changeSpec({ version: "Base", baseline: "High pax" }, "input:traffic", "Passengers", "Market")!);
    expect(back.series[0]!.values.every((v, i) => new Decimal(v!).plus(data.series[0]!.values[i]!).isZero())).toBe(true);
    expect(changeSpec({ version: "Base", baseline: null }, "input:traffic", "Passengers", "Market")).toBeNull();

    // Missing on one side counts as zero; missing on both stays empty.
    const t: Table = {
      name: "t",
      columns: [{ name: "Version", role: "dimension", type: "string" }, { name: "FY", role: "dimension", type: "string" }, { name: "Group", role: "dimension", type: "string" }, { name: "Amount", role: "fact", type: "decimal" }],
      rows: [
        { Version: "A", FY: "FY1", Group: "Old", Amount: "5" },
        { Version: "A", FY: "FY2", Group: "New", Amount: "3" },
        { Version: "B", FY: "FY1", Group: "Old", Amount: "7" },
        { Version: "B", FY: "FY3", Group: "Old", Amount: "2" },
      ],
    };
    const d = aggregate(t, { id: "c", title: "c", node: "t", measure: "Amount", x: "FY", series: "Group", filters: { Version: ["B", "A"] }, drill: null, type: "bar", compare: { baseline: "A", mode: "difference" } });
    expect(d.categories).toEqual(["FY1", "FY2", "FY3"]);
    expect(d.series).toEqual([
      { name: "New", values: [null, "-3", null] },
      { name: "Old", values: ["2", null, "2"] },
    ]);
    expect(() => aggregate(t, { id: "c", title: "c", node: "t", measure: "Amount", x: "FY", series: null, filters: { Version: ["A"] }, drill: null, type: "bar", compare: { baseline: "A", mode: "difference" } })).toThrow(/other than the baseline/);
  });
});

describe("capex moved between versions (C14)", () => {
  const STAGE2 = "1.1.02 Terminal expansion stage 2";
  const bars = (d: ChartData) => d.categories.map((c, i) => [c, d.series.map((s) => s.values[i]).find((v) => v !== null) ?? null]);

  it("shows this version's capex less the baseline's per changed project, low to high, and a total of every change (covers GRA-CAPEX-005)", () => {
    const capex = result("input:capex");
    // Washup against Board: terminal stage 2 falls in FY2030 and FY2031 and rises in FY2032; the total matches.
    const byYear = capexMovedData(capex, { version: "Washup", baseline: "Board" }, true)!;
    expect(bars(byYear)).toEqual([[`${STAGE2} · FY2030`, "-13500"], [`${STAGE2} · FY2031`, "-2000"], [`${STAGE2} · FY2032`, "15500"], [TOTAL, "0"]]);
    expect(byYear.series.map((s) => s.name)).toEqual([FALL, RISE, TOTAL]);
    expect(byYear.series[0]!.values).toEqual(["-13500", "-2000", null, null]);
    expect(byYear.series[1]!.values).toEqual([null, null, "15500", null]);
    // Over all years the move nets to zero: no bar, total zero.
    expect(bars(capexMovedData(capex, { version: "Washup", baseline: "Board" }, false)!)).toEqual([[TOTAL, "0"]]);
    // A change at or below the threshold has no bar but stays in the total.
    const big = capexMovedData(capex, { version: "Washup", baseline: "Board" }, true, "5000")!;
    expect(bars(big)).toEqual([[`${STAGE2} · FY2030`, "-13500"], [`${STAGE2} · FY2032`, "15500"], [TOTAL, "0"]]);
    expect(big.small).toBe(1);
    // Board against Base: the total is the whole capital plan's change.
    const board = capexMovedData(capex, { version: "Board", baseline: "Base" }, false)!;
    const amount = (v: string) => sum(capex.rows.filter((r) => r.Version === v).map((r) => String(r.Amount)));
    expect(board.series[2]!.values.at(-1)).toBe(amount("Board").minus(amount("Base")).toString());
    const shown = board.categories.slice(0, -1).map((_, i) => Number(board.series[0]!.values[i] ?? board.series[1]!.values[i]));
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(capexMovedData(capex, { version: "Washup", baseline: null }, true)).toBeNull();

    // Sorted from most negative to most positive; zero changes are not bars; the total counts the small ones.
    const d = movedBars(new Map([["A", new Decimal(5)], ["B", new Decimal(-300)], ["C", new Decimal(0)], ["D", new Decimal(200)], ["E", new Decimal(-1)]]), new Decimal(-96), "100");
    expect(bars(d)).toEqual([["B", "-300"], ["D", "200"], [TOTAL, "-96"]]);
    expect(d.small).toBe(2);

    // Drawn as one stack with fall, rise and total colours, names at the bottom of the plot.
    const option = movedDecorate({ xAxis: { type: "category", axisLine: {} }, yAxis: {}, series: d.series.map((s) => ({ name: s.name, type: "bar", data: [] })) }, d) as { xAxis: { axisLine: { onZero: boolean } }; series: { stack: string; itemStyle: { color: string } }[] };
    expect(option.xAxis.axisLine.onZero).toBe(false);
    expect(new Set(option.series.map((s) => s.stack))).toEqual(new Set(["moved"]));
    expect(new Set(option.series.map((s) => s.itemStyle.color)).size).toBe(3);
  });

  it("shows each moved project's wash-up carried to the next reset, and a total bar of all moved together (covers GRA-CAPEX-006)", () => {
    const washup = result("washup");
    const data = washupMovedData(washup, "Washup", false)!;
    const carried = (attribution: string) => sum(washup.rows.filter((r) => r.Version === "Washup" && r.Attribution === attribution).map((r) => String(r["Carried to next period"])));
    expect(data.base).toBe("Board");
    // Graphing sums at the 20 significant digits `aggregate` uses.
    const near = (v: unknown, d: Decimal) => new Decimal(String(v)).minus(d).abs().lt("1e-12");
    expect(data.categories).toEqual([STAGE2, TOTAL]);
    expect(near(data.series[1]!.values[0], carried("One at a time"))).toBe(true);
    expect(near(data.series[2]!.values[1], carried("Together"))).toBe(true);
    expect(carried("Together").gt(0)).toBe(true); // later commissioning: a refund
    expect(data.dueFrom.length).toBeGreaterThan(0);
    // By year: one bar per project and revenue year, the same total.
    const byYear = washupMovedData(washup, "Washup", true, "0")!;
    expect(byYear.categories.every((c) => c === TOTAL || c.startsWith(`${STAGE2} · FY`))).toBe(true);
    expect(byYear.series[2]!.values.at(-1)).toBe(data.series[2]!.values.at(-1));
    // A version with no wash-up rows has no chart.
    expect(washupMovedData(washup, "Base", false)).toBeNull();

    // The total is the "Together" amount, which need not be the sum of the one-at-a-time bars.
    const t: Table = {
      name: "washup",
      columns: [],
      rows: [
        { Version: "V", "Base version": "B", Attribution: "Together", Project: "All moved projects", FY: "FY1", "Carried to next period": "900", "Due from": "FY3" },
        { Version: "V", "Base version": "B", Attribution: "One at a time", Project: "P", FY: "FY1", "Carried to next period": "500", "Due from": "FY3" },
        { Version: "V", "Base version": "B", Attribution: "One at a time", Project: "Q", FY: "FY1", "Carried to next period": "-200", "Due from": "FY3" },
      ],
    };
    expect(bars(washupMovedData(t, "V", false)!)).toEqual([["Q", "-200"], ["P", "500"], [TOTAL, "900"]]);
  });
});
