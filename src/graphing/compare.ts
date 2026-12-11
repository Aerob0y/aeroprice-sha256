/**
 * Change from baseline (catalogue C08, GRA-CMP-001): a chart spec option that shows this version less a baseline
 * version, by category, instead of the levels. A display transform of the chart's own sums, like a filter: it adds
 * no model values. Calc-side comparisons of prices and the requirement are a calculation node (#15).
 */
import Decimal from "decimal.js";
import type { ChartData, ChartSpec } from "../contracts/chart.js";
import type { Table } from "../contracts/table.js";

/** The two plain specs a comparison is made of: this version alone and the baseline alone. */
export function compareSpecs(table: Table, spec: ChartSpec): { version: string; baseline: string; own: ChartSpec; base: ChartSpec } {
  const baseline = spec.compare!.baseline;
  if (!table.columns.some((c) => c.name === "Version")) throw new Error(`Chart "${spec.title}": change from baseline needs a Version column`);
  if (spec.x === "Version" || spec.series === "Version") throw new Error(`Chart "${spec.title}": change from baseline cannot split by Version`);
  const picked = spec.filters.Version;
  const version = picked ? picked.find((v) => v !== baseline) : "Base";
  if (version === undefined || version === baseline) throw new Error(`Chart "${spec.title}": pick a version other than the baseline (${baseline})`);
  const plain = { ...spec, compare: null };
  return { version, baseline, own: { ...plain, filters: { ...spec.filters, Version: [version] } }, base: { ...plain, filters: { ...spec.filters, Version: [baseline] } } };
}

/**
 * This version's chart data less the baseline's, on the union of their categories and series. A value missing on one
 * side counts as zero; a cell missing on both sides stays empty.
 */
export function difference(own: ChartData, base: ChartData, names: { version: string; baseline: string }, order: (a: string, b: string) => number): ChartData {
  const categories = [...new Set([...own.categories, ...base.categories])].sort(order);
  const seriesNames = [...new Set([...own.series.map((s) => s.name), ...base.series.map((s) => s.name)])].sort(order);
  const at = (d: ChartData, name: string, c: string) => {
    const s = d.series.find((x) => x.name === name);
    const i = d.categories.indexOf(c);
    return s && i >= 0 ? (s.values[i] ?? null) : null;
  };
  const series = seriesNames.map((name) => ({
    name,
    values: categories.map((c) => {
      const a = at(own, name, c), b = at(base, name, c);
      return a === null && b === null ? null : new Decimal(a ?? "0").minus(b ?? "0").toString();
    }),
  }));
  return { categories, series, seriesColumn: own.seriesColumn ?? base.seriesColumn, versions: null, unit: own.unit ?? base.unit ?? null, difference: { version: names.version, baseline: names.baseline } };
}
