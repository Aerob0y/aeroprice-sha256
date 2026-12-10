/** Chart house rules, units, totals and cumulative views (graphing module). */
import { describe, expect, it } from "vitest";
import { inputNodeId } from "../src/calc/nodes/inputs.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate } from "../src/graphing/aggregate.js";
import type { ChartData, ChartSpec } from "../src/contracts/chart.js";
import { chartOption, FIXED_COLOURS, foldOther, OTHER_COLOUR, seriesStyles } from "../src/app/components/Chart.js";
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
