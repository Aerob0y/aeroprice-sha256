/**
 * Chart options panel (catalogue C25): series and version picks, years, index from a year, today's dollars, axis,
 * legend, Compare side by side, and saving the options with the chart and in the page address. Southlake Regional.
 */
import { describe, expect, it } from "vitest";
// Graphing sums and divides with decimal.js at its default 20 significant digits.
import Decimal from "decimal.js";
import { modelNodes } from "../src/calc/registry.js";
import { ChartSpec } from "../src/contracts/chart.js";
import type { ChartData } from "../src/contracts/chart.js";
import type { Table } from "../src/contracts/table.js";
import { Engine } from "../src/engine/engine.js";
import { aggregate } from "../src/graphing/aggregate.js";
import { applyView, besideSpec, CPI_NODE, fromAddress, MAX_PICK, optionsSummary, setBeside, setLinkYears, toAddress, toggleSeries, updateView, viewOf } from "../src/graphing/options.js";
import { viewDecorate } from "../src/app/components/ChartOptions.js";
import { AppState, applyEdit, emptyState } from "../src/state/app.js";
import { southlakeState } from "./southlake.js";

const engine = (() => {
  const state = southlakeState();
  const e = new Engine(modelNodes(state.datasets));
  const report = e.run(state);
  if (Object.keys(report.errors).length) throw new Error(JSON.stringify(report.errors));
  return e;
})();
const result = (n: string): Table => engine.result(n);
const capexByGroup: ChartSpec = { id: "capex:1", title: "Capex by Group", node: "input:capex", measure: "Amount", x: "FY", series: "Group", filters: { Version: ["Base"] }, drill: null, type: "stacked" };
const raw = aggregate(result("input:capex"), capexByGroup);
const at = (d: ChartData, name: string, cat: string) => d.series.find((s) => s.name === name)?.values[d.categories.indexOf(cat)];
const ctx = { x: "FY", unit: "NZD000", cpi: result(CPI_NODE), version: "Base" };

describe("series picker (covers GRA-OPT-001)", () => {
  const all = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
  it("keeps at least one ticked and at most seven", () => {
    expect(toggleSeries(["A"], all, "A")).toEqual(["A"]);
    const seven = all.slice(0, MAX_PICK);
    expect(toggleSeries(seven, all, "H")).toEqual(seven);
    expect(toggleSeries(seven, all, "C")).toEqual(["A", "B", "D", "E", "F", "G"]);
    // More than seven and nothing picked: the first tick starts a pick of one.
    expect(toggleSeries(null, all, "E")).toEqual(["E"]);
    // Seven or fewer: all start ticked; ticking all again means no pick (null).
    expect(toggleSeries(null, ["A", "B"], "B")).toEqual(["A"]);
    expect(toggleSeries(["A"], ["A", "B"], "B")).toBeNull();
  });
  it("draws only the ticked series, in every version", () => {
    const shown = applyView(raw, { series: ["Airfield", "Terminal"] }, ctx);
    expect(shown.data.series.map((s) => s.name)).toEqual(["Airfield", "Terminal"]);
    const both = aggregate(result("input:capex"), { ...capexByGroup, filters: { Version: ["Base", "Board"] } });
    expect(applyView(both, { series: ["Terminal"] }, ctx).data.series.map((s) => s.name)).toEqual(["Terminal (Base)", "Terminal (Board)"]);
  });
});

describe("index from a year (covers GRA-OPT-002)", () => {
  it("divides each series by its own value in the year, and leaves out a series with no value there, with a note", () => {
    const shown = applyView(raw, { series: ["Airfield", "Terminal", "Commercial"], indexFrom: "FY2027" }, ctx);
    expect(shown.data.series.map((s) => s.name)).toEqual(["Airfield", "Terminal"]);
    expect(at(shown.data, "Airfield", "FY2027")).toBe("100");
    expect(at(shown.data, "Terminal", "FY2027")).toBe("100");
    expect(at(shown.data, "Terminal", "FY2028")).toBe(new Decimal(at(raw, "Terminal", "FY2028")!).div(at(raw, "Terminal", "FY2027")!).times(100).toString());
    expect(shown.notes).toEqual(["Commercial has no value in FY2027, so it is left out of the index."]);
    expect(shown.unit).toBe("index (FY2027 = 100)");
  });
});

describe("today's dollars (covers GRA-OPT-004)", () => {
  it("divides money by the CPI index of the series' version, the first year shown = 1", () => {
    const shown = applyView(raw, { real: true, years: { from: "FY2028", to: "FY2031" } }, ctx);
    expect(shown.unit).toBe("NZD000 in FY2028 dollars");
    expect(at(shown.data, "Terminal", "FY2028")).toBe("21900");
    expect(at(shown.data, "Terminal", "FY2031")).toBe(new Decimal("14000").times("1.048575").div("1.11384711603").toString());
  });
  it("leaves values that are not money as they are, with a note", () => {
    const shown = applyView(raw, { real: true }, { ...ctx, unit: "passengers" });
    expect(shown.data.series).toEqual(raw.series);
    expect(shown.notes[0]).toMatch(/money only/);
  });
  it("index from a year on top of today's dollars starts every series at 100", () => {
    const shown = applyView(raw, { series: ["Airfield", "Terminal"], indexFrom: "FY2027", real: true }, ctx);
    expect(shown.data.series.map((s) => at(shown.data, s.name, "FY2027"))).toEqual(["100", "100"]);
  });
});

describe("years and Compare side by side (covers GRA-OPT-005)", () => {
  it("shows only the years from and to, both included", () => {
    const shown = applyView(raw, { years: { from: "FY2028", to: "FY2030" } }, ctx);
    expect(shown.data.categories).toEqual(["FY2028", "FY2029", "FY2030"]);
    expect(at(shown.data, "Terminal", "FY2030")).toBe("12000");
  });
  it("opens a second chart with its own options and versions, and Link years keeps their years together", () => {
    let spec = setBeside(updateView(capexByGroup, "main", { real: true }), true);
    expect(besideSpec(spec)!.options).toEqual({ real: true });
    spec = { ...spec, options: { ...spec.options, beside: { ...spec.options!.beside!, versions: ["Board"] } } };
    expect(besideSpec(spec)!.filters.Version).toEqual(["Board"]);
    spec = updateView(spec, "beside", { indexFrom: "FY2027" });
    expect(viewOf(spec, "main").indexFrom).toBeUndefined();
    spec = updateView(spec, "beside", { years: { from: "FY2028", to: "FY2029" } });
    expect(viewOf(spec, "main").years).toEqual({ from: "FY2028", to: "FY2029" });
    spec = setLinkYears(spec, false);
    spec = updateView(spec, "main", { years: null });
    expect(viewOf(spec, "beside").years).toEqual({ from: "FY2028", to: "FY2029" });
    expect(besideSpec(setBeside(spec, false))).toBeNull();
  });
});

describe("legend, axis range and the panel's summary (covers GRA-OPT-006)", () => {
  it("hides the legend and fits the axis to the data only when asked", () => {
    expect(viewDecorate({})).toBeUndefined();
    const option = viewDecorate({ legend: false, axis: "auto" })!({ legend: { show: true }, yAxis: { type: "value" } }, raw);
    expect(option.legend).toEqual({ show: false });
    expect(option.yAxis).toEqual({ type: "value", scale: true });
  });
  it("names the versions, years and anything else chosen", () => {
    expect(optionsSummary({}, ["Base", "Board"], raw.categories, true)).toBe("Chart options: Base, Board · FY2027-FY2031");
    expect(optionsSummary({ series: ["Airfield", "Terminal"], indexFrom: "FY2027", real: true, years: { from: "FY2027", to: "FY2029" } }, ["Base"], raw.categories, true)).toBe(
      "Chart options: Base · FY2027-FY2029 · Airfield and 1 more · index FY2027 = 100 · today's dollars",
    );
  });
});

describe("saving the options (covers GRA-OPT-003)", () => {
  const spec = setBeside(updateView(capexByGroup, "main", { series: ["Airfield", "Terminal"], indexFrom: "FY2027", real: true, axis: "auto", legend: false }), true);
  it("keeps them in the chart spec, through a saved chart", () => {
    expect(ChartSpec.parse(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    const state = applyEdit(emptyState(), { kind: "saveChart", chart: spec }, "2026-01-01T00:00:00Z");
    expect(AppState.parse(JSON.parse(JSON.stringify(state))).charts[0]).toEqual(spec);
    // A chart saved before the options existed still loads, drawn as before.
    expect(ChartSpec.parse(capexByGroup).options).toBeUndefined();
    expect(applyView(raw, viewOf(capexByGroup, "main"), ctx).data).toEqual(raw);
  });
  it("keeps them in the page address, and ignores an address that is not a chart", () => {
    const hash = toAddress("ds:input:capex", spec);
    expect(fromAddress(hash)).toEqual({ tab: "ds:input:capex", spec });
    expect(fromAddress("#tab=views")).toEqual({ tab: "views", spec: null });
    expect(fromAddress("#tab=ds:x&chart=%7Bnot%20json").spec).toBeNull();
  });
});
