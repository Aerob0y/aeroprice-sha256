/** Chart house rules, units, totals and cumulative views (graphing module). */
import { describe, expect, it } from "vitest";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate, toCsv } from "../src/graphing/aggregate.js";
import { axisScale, unitWords } from "../src/graphing/units.js";
import { defaultSpec } from "../src/app/components/Explorer.js";
import type { ChartData, ChartSpec } from "../src/contracts/chart.js";
import { chartOption, chartScale, FIXED_COLOURS, foldOther, OTHER_COLOUR, seriesStyles } from "../src/app/components/Chart.js";
import { modelNodes } from "../src/calc/registry.js";
import { southlakeState } from "./southlake.js";

function results() {
  const state = southlakeState();
  const engine = new Engine(modelNodes(state.datasets));
  engine.run(state);
  return engine;
}
const engine = results();
const capexTable = engine.result(inputNodeId("capex"));

const capex = (over: Partial<ChartSpec> = {}): ChartSpec => ({
  id: "c", title: "Capex", node: inputNodeId("capex"), measure: "Amount", x: "FY", series: "Group",
  filters: { Version: ["Base"] }, drill: null, type: "stacked", ...over,
});

/** The colour each named series is drawn in. */
function colours(data: ChartData, type: ChartSpec["type"] = "stacked") {
  const styles = seriesStyles(data, type);
  return Object.fromEntries(data.series.map((s, i) => [s.name, styles[i]!.colour]));
}

describe("chart house rules", () => {
  it("fills negative bars in the series' own colour (covers GRA-006)", () => {
    const data: ChartData = { categories: ["FY1", "FY2"], seriesColumn: "Group", series: [{ name: "Terminal", values: ["5", "-3"] }] };
    for (const type of ["bar", "stacked"] as const) {
      const s = chartOption(data, type, "t", undefined, false).series[0]!;
      expect(s.itemStyle.color).toBe(FIXED_COLOURS.Terminal);
      expect(s.data).toEqual([5, -3]);
      expect(s).not.toHaveProperty("invertIfNegative");
    }
  });

  it("keeps each series' colour when a filter removes others, with fixed class-group colours (covers GRA-007)", () => {
    const all = colours(aggregate(capexTable, capex()));
    expect(Object.keys(all)).toEqual(["Airfield", "Commercial", "Corporate", "Landside", "Terminal"]);
    // Untick one Group: the others keep their colours.
    const fewer = colours(aggregate(capexTable, capex({ filters: { Version: ["Base"], Group: ["Airfield", "Landside", "Terminal"] } })));
    for (const [name, c] of Object.entries(fewer)) expect(c).toBe(all[name]);
    for (const g of Object.keys(all)) expect(all[g]).toBe(FIXED_COLOURS[g]);
    // A non-class series keeps its colour too: Opex divisions with one removed.
    const opex = engine.result(inputNodeId("opex"));
    const spec = { ...capex(), node: inputNodeId("opex"), series: "Division" };
    const div = colours(aggregate(opex, spec));
    const less = colours(aggregate(opex, { ...spec, filters: { Version: ["Base"], Division: ["Operations"] } }));
    expect(less.Operations).toBe(div.Operations);
    // "Other" is grey.
    const many: ChartData = { categories: ["FY1"], seriesColumn: "P", series: Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, values: ["1"] })) };
    const folded = foldOther(many);
    expect(colours(folded)["Other (3)"]).toBe(OTHER_COLOUR);
  });

  it("draws a baseline dashed and thinner in its series' colour, outside the legend (covers GRA-008)", () => {
    // Board chosen, Base as baseline: Base rows are kept although the version filter leaves them out.
    const data = foldOther(aggregate(capexTable, capex({ filters: { Version: ["Board"] }, baseline: "Base" })));
    expect(data.versions).toMatchObject({ primary: "Board", baseline: "Base" });
    const option = chartOption(data, "line", "Capex", undefined, false);
    const styles = seriesStyles(data, "line");
    const terminal = data.series.findIndex((s) => s.group === "Terminal" && s.version === "Board");
    const terminalBase = data.series.findIndex((s) => s.group === "Terminal" && s.version === "Base");
    expect(styles[terminalBase]!.colour).toBe(styles[terminal]!.colour);
    expect(option.series[terminalBase]!.lineStyle.type).not.toBe("solid");
    expect(option.series[terminalBase]!.lineStyle.width).toBeLessThan(option.series[terminal]!.lineStyle.width);
    const legend = (option.legend as { data: string[] }).data;
    expect(legend).toContain("Terminal (Board)");
    expect(legend).not.toContain("Terminal (Base)");
    expect(option.title.subtext).toContain("Dashed: baseline");
  });
});

describe("units", () => {
  const subtitle = (node: string, over: Partial<ChartSpec> = {}) => {
    const table = engine.result(node);
    const spec = { ...defaultSpec(table, node, node), ...over };
    return chartOption(aggregate(table, spec), spec.type, spec.title, undefined, false).title.subtext;
  };

  it("shows units in words, scaled from the largest value (covers GRA-009)", () => {
    // Every fact of every Southlake result, in its tab's default chart: no raw unit codes.
    for (const node of engine.order) {
      const table = engine.result(node);
      for (const f of table.columns.filter((c) => c.role === "fact")) {
        expect(subtitle(node, { measure: f.name }), `${node} ${f.name}`).not.toMatch(/NZD000|\$000|by basis|see Unit|unit of basis/i);
      }
    }
    expect(subtitle(inputNodeId("capex"))).toMatch(/^\$m|^\$k/);
    expect(subtitle("charge_volumes")).toBe("passengers");
    expect(subtitle(inputNodeId("parameters"))).toBe("%");
    expect(subtitle("prices")).toMatch(/^(\$|cents) per passenger/);
    // Money: $m, then $k, then $. Prices: $ then cents. Rates: % with enough decimals.
    expect(axisScale("NZD000", 12_000, 1).label).toBe("$m");
    expect(axisScale("NZD000", 12_000, 1).factor).toBe(0.001);
    expect(axisScale("NZD000", 12, 1).label).toBe("$k");
    expect(axisScale("$000", 0.5, 0.5)).toMatchObject({ label: "$", factor: 1000 });
    expect(axisScale("$ per passenger", 14.2, 1).label).toBe("$ per passenger");
    expect(axisScale("$ per MCTOW tonne", 0.4, 0.1)).toMatchObject({ label: "cents per MCTOW tonne", factor: 100 });
    expect(axisScale("rate", 0.08, 0.0004)).toMatchObject({ label: "%", factor: 100, decimals: 2 });
    expect(axisScale("share", 0.6, 0.1).decimals).toBe(1);
    // The axis reaches the largest stack, not the largest segment.
    const data: ChartData = { categories: ["FY1"], seriesColumn: "G", unit: "NZD000", series: [{ name: "A", values: ["600"] }, { name: "B", values: ["500"] }] };
    expect(chartScale(data, "stacked", data.unit).label).toBe("$m");
    expect(chartScale(data, "bar", data.unit).label).toBe("$k");
  });

  it("takes each row's unit from the column it points at, and never stacks different units (covers GRA-010)", () => {
    const volumes = engine.result("charge_volumes");
    const spec = defaultSpec(volumes, "charge_volumes", "Charge volumes");
    expect(aggregate(volumes, { ...spec, filters: { ...spec.filters, Basis: ["Movements"] } }).unit).toBe("movements");
    expect(aggregate(volumes, { ...spec, filters: { ...spec.filters, Basis: ["MCTOW"] } }).unit).toBe("MCTOW tonnes");
    const mixed = { ...spec, filters: { Version: ["Base"] } };
    expect(() => aggregate(volumes, mixed)).toThrow(/different units .*cannot be added or stacked.*Pick one Basis/);
    expect(() => aggregate(volumes, { ...mixed, type: "line" })).toThrow(/different units/);
    // Split by Basis, side by side: allowed, each basis its own series.
    const split = aggregate(volumes, { ...mixed, series: "Basis", type: "bar" });
    expect(split.series.map((s) => s.name)).toEqual(["MCTOW", "Movements", "Passengers"]);
    expect(split.unit).toBe("MCTOW tonnes / movements / passengers");
    // Prices per unit of basis: the basis in words.
    const prices = engine.result("prices");
    const p = defaultSpec(prices, "prices", "Prices");
    expect(aggregate(prices, { ...p, filters: { ...p.filters, Basis: ["MCTOW"] } }).unit).toBe("$ per MCTOW tonne");
  });

  it("names the unit in the numbers table and CSV (covers GRA-011)", () => {
    const data = aggregate(capexTable, capex());
    expect(unitWords(data.unit)).toBe("NZD thousands");
    expect(toCsv(data, "FY").split("\n")[0]).toMatch(/^FY \(values in NZD thousands\),Airfield/);
    expect(unitWords("rate")).toContain("%");
  });
});
