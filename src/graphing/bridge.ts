/**
 * Price bridge (catalogue C05) and capex against passengers (C06): which mixed runs (contract RunMix) each chart
 * needs, and how their results become chart data. Pure. The runs themselves are the engine's (ENG-015); the steps
 * here are differences of the runs' own results, a display transform like the change from baseline (C08), carried
 * at enough digits that they add up exactly.
 */
import DecimalBase from "decimal.js";
import type { ChartData } from "../contracts/chart.js";
import { mixLabel, type RunMix } from "../contracts/run.js";
import type { Table } from "../contracts/table.js";
import { naturalSort } from "./aggregate.js";

/** Enough digits that a difference of two 34-digit results is exact, so the steps add from A to B exactly (GRC-05a). */
const Exact = DecimalBase.clone({ precision: 80, toExpNeg: -80, toExpPos: 80 });
type Exact = InstanceType<typeof Exact>;

/** The bridge's steps in their fixed order (GRC-05b), each the datasets it takes from B. */
export const BRIDGE_STEPS: readonly { name: string; datasets: readonly string[] }[] = [
  { name: "Allocation", datasets: ["allocators"] },
  { name: "Timing and parameters", datasets: ["parameters"] },
  { name: "Capex and assets", datasets: ["capex", "assets"] },
  { name: "Traffic", datasets: ["traffic"] },
  { name: "Opex and other revenue", datasets: ["opex", "other_revenue", "opex_forecast"] },
];
/** The last step: every other dataset that has versions, so the bridge always ends at B. */
export const OTHER_STEP = "Other inputs";

/** Names of the datasets that hold versions (a Version column), the ones a mix can take from another version. */
export function versionedDatasets(datasets: Readonly<Record<string, Table>>): string[] {
  return Object.keys(datasets)
    .filter((d) => d !== "versions" && datasets[d]!.columns.some((c) => c.name === "Version"))
    .sort();
}

export interface BridgeRun {
  /** Bar name: A's name, a step's name, or B's name. */
  name: string;
  mix: RunMix;
}

/**
 * C05: the runs of a bridge from version `a` to version `b`: `a` alone, then one run per step taking that step's
 * datasets (and every earlier step's) from `b`, the last of which is `b`'s whole model. A step whose datasets are not
 * loaded or have no versions is still a step (it changes nothing, GRC-05c). Datasets with versions that no step
 * names go in a last "Other inputs" step.
 */
export function bridgeRuns(a: string, b: string, versioned: readonly string[]): BridgeRun[] {
  const named = new Set(BRIDGE_STEPS.flatMap((s) => s.datasets));
  const steps = [...BRIDGE_STEPS.map((s) => ({ name: s.name, datasets: s.datasets.filter((d) => versioned.includes(d)) }))];
  const rest = versioned.filter((d) => !named.has(d));
  if (rest.length) steps.push({ name: OTHER_STEP, datasets: rest });
  const runs: BridgeRun[] = [{ name: a, mix: { base: a, from: {} } }];
  const from: Record<string, string> = {};
  for (const s of steps) {
    for (const d of s.datasets) from[d] = b;
    runs.push({ name: s.name, mix: { base: a, from: { ...from } } });
  }
  return runs;
}

/** What a bridge or the 2x2 measures in each run: a fact column of a result node, filtered to one row set. */
export interface RunMeasure {
  node: string;
  measure: string;
  filters: Readonly<Record<string, string>>;
}

/** The average price per passenger for one year (C02 node `average_price`). */
export const averagePriceMeasure = (fy: string): RunMeasure => ({ node: "average_price", measure: "Average price", filters: { FY: fy } });
/** One charge's price for one year (`prices`). */
export const chargePriceMeasure = (charge: string, fy: string): RunMeasure => ({ node: "prices", measure: "Price", filters: { Charge: charge, FY: fy } });

/** The measure's value in one run's results: the sum of the matching rows, exact. */
function valueIn(results: Readonly<Record<string, Table>>, m: RunMeasure, run: string): Exact {
  const t = results[m.node];
  if (!t) throw new Error(`${run}: no ${m.node} result`);
  const rows = t.rows.filter((r) => Object.entries(m.filters).every(([c, v]) => String(r[c]) === v) && r[m.measure] !== null && r[m.measure] !== undefined);
  if (!rows.length) throw new Error(`${run}: no ${m.measure} in ${m.node} for ${Object.values(m.filters).join(", ")}`);
  return rows.reduce((t, r) => t.plus(String(r[m.measure])), new Exact(0));
}

export const BRIDGE_TOTAL = "Price";
export const BRIDGE_RISE = "Rise";
export const BRIDGE_FALL = "Fall";

/**
 * C05: waterfall data from the bridge runs' results, in run order: the first bar is A's value, then one bar per step
 * (this run's value less the previous run's, a step with no change at zero), then B's value. Series "Price" holds the
 * two totals, "Rise" the steps at or above zero and "Fall" those below, so every bar has one value. The steps add from
 * A to B exactly (GRC-05a).
 */
export function bridgeData(runs: readonly BridgeRun[], results: readonly Readonly<Record<string, Table>>[], measure: RunMeasure, b: string): ChartData {
  if (runs.length < 2 || results.length !== runs.length) throw new Error("A bridge needs its start run and one run per step");
  const values = runs.map((r, i) => valueIn(results[i]!, measure, r.name));
  const steps = values.slice(1).map((v, i) => v.minus(values[i]!));
  const n = runs.length;
  const series = [
    { name: BRIDGE_TOTAL, values: Array.from({ length: n + 1 }, (_, j) => (j === 0 ? values[0]!.toString() : j === n ? values[n - 1]!.toString() : null)) },
    { name: BRIDGE_RISE, values: Array.from({ length: n + 1 }, (_, j) => (j > 0 && j < n && !steps[j - 1]!.isNegative() ? steps[j - 1]!.toString() : null)) },
    { name: BRIDGE_FALL, values: Array.from({ length: n + 1 }, (_, j) => (j > 0 && j < n && steps[j - 1]!.isNegative() ? steps[j - 1]!.toString() : null)) },
  ];
  return { categories: [...runs.map((r) => r.name), b], series, seriesColumn: "Step", versions: null };
}

/** The four cells of C06, in drawing order. */
export type CapexPaxCell = "this capex, this traffic" | "this capex, baseline traffic" | "baseline capex, this traffic" | "baseline capex, baseline traffic";
export const CAPEX_PAX_CELLS: readonly CapexPaxCell[] = ["this capex, this traffic", "this capex, baseline traffic", "baseline capex, this traffic", "baseline capex, baseline traffic"];

/** C06: the four runs {this, baseline capex} x {this, baseline traffic}, all on this version's other datasets. */
export function capexPaxRuns(version: string, baseline: string): { cell: CapexPaxCell; name: string; mix: RunMix }[] {
  const make = (capex: string, traffic: string) => {
    const from: Record<string, string> = {};
    if (capex !== version) from.capex = capex;
    if (traffic !== version) from.traffic = traffic;
    return { base: version, from };
  };
  return [
    { cell: "this capex, this traffic", name: `${version} capex, ${version} traffic`, mix: make(version, version) },
    { cell: "this capex, baseline traffic", name: `${version} capex, ${baseline} traffic`, mix: make(version, baseline) },
    { cell: "baseline capex, this traffic", name: `${baseline} capex, ${version} traffic`, mix: make(baseline, version) },
    { cell: "baseline capex, baseline traffic", name: `${baseline} capex, ${baseline} traffic`, mix: make(baseline, baseline) },
  ];
}

/** One measure by FY from one run (a single version's results), exact sums. */
function byYear(results: Readonly<Record<string, Table>>, node: string, measure: string): Map<string, Exact> {
  const out = new Map<string, Exact>();
  for (const r of results[node]?.rows ?? []) {
    if (r[measure] === null || r[measure] === undefined) continue;
    const fy = String(r.FY);
    out.set(fy, (out.get(fy) ?? new Exact(0)).plus(String(r[measure])));
  }
  return out;
}

export const PASSENGER_EFFECT = "Passenger effect";
export const CAPEX_EFFECT = "Capex effect";

/**
 * C06: the average price per passenger by FY in each of the four runs (one series per cell, named by its versions)
 * and, by FY, the passenger effect = (this capex, this traffic) less (this capex, baseline traffic) and the capex
 * effect = (this capex, this traffic) less (baseline capex, this traffic) (GRC-06a).
 */
export function capexPaxData(runs: readonly { cell: CapexPaxCell; name: string }[], results: readonly Readonly<Record<string, Table>>[]): { lines: ChartData; effects: ChartData } {
  const cells = new Map(runs.map((r, i) => [r.cell, { name: r.name, years: byYear(results[i] ?? {}, "average_price", "Average price") }]));
  const categories = [...new Set([...cells.values()].flatMap((c) => [...c.years.keys()]))].sort(naturalSort);
  const lines: ChartData = {
    categories,
    series: CAPEX_PAX_CELLS.filter((c) => cells.has(c)).map((c) => ({ name: cells.get(c)!.name, values: categories.map((fy) => cells.get(c)!.years.get(fy)?.toString() ?? null) })),
    seriesColumn: "Run",
    versions: null,
  };
  const cell = (c: CapexPaxCell, fy: string) => cells.get(c)?.years.get(fy);
  const effect = (other: CapexPaxCell) =>
    categories.map((fy) => {
      const own = cell("this capex, this traffic", fy), o = cell(other, fy);
      return own === undefined || o === undefined ? null : own.minus(o).toString();
    });
  const effects: ChartData = {
    categories,
    series: [
      { name: PASSENGER_EFFECT, values: effect("this capex, baseline traffic") },
      { name: CAPEX_EFFECT, values: effect("baseline capex, this traffic") },
    ],
    seriesColumn: "Effect",
    versions: null,
  };
  return { lines, effects };
}

/** The label each run's results carry (the mix's label), for matching worker results to runs. */
export const runLabel = (mix: RunMix) => mixLabel(mix);
