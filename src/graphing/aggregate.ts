/**
 * Turn a result table and a chart spec into chart data. Pure and exact: sums use
 * Decimal, categories and series are sorted, so the same inputs always draw the
 * same chart.
 */
import Decimal from "decimal.js";
import type { ChartData, ChartSpec } from "../contracts/chart.js";
import type { Table } from "../contracts/table.js";
import { totals } from "./totals.js";
import { displayKey, isRate, rowUnit, unitWords } from "./units.js";
import { compareSpecs, difference } from "./compare.js";

export const BLANK = "(blank)";

/** Natural sort, so FY2028 < FY2029 and "Item 2" < "Item 10". Same order in every browser (no locale rules). */
export function naturalSort(a: string, b: string): number {
  const pa = a.toLowerCase().match(/\d+|\D+/g) ?? [];
  const pb = b.toLowerCase().match(/\d+|\D+/g) ?? [];
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const x = pa[i]!, y = pb[i]!;
    if (x === y) continue;
    const nx = /^\d/.test(x), ny = /^\d/.test(y);
    if (nx && ny) return x.length - y.length || (x < y ? -1 : 1);
    return x < y ? -1 : 1;
  }
  return pa.length - pb.length || (a < b ? -1 : a > b ? 1 : 0);
}

/** Options that come from the model's settings rather than the chart spec. */
export interface AggregateOptions {
  /** The month the financial year ends in (1 to 12). When given, date columns are grouped by financial year. */
  yearEndMonth?: number | undefined;
}

/**
 * The financial year an ISO date falls in, labelled like the FY column ("FY2028"); a financial year is named by the
 * calendar year it ends in. Text that is not an ISO date is returned unchanged.
 */
export function financialYearLabel(value: string, yearEndMonth: number): string {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(value);
  if (!m) return value;
  return `FY${Number(m[2]) > yearEndMonth ? Number(m[1]) + 1 : Number(m[1])}`;
}

/** The text a cell shows in a chart: a date column grouped by financial year when the year-end month is known. */
export function cellLabel(table: Table, col: string, options: AggregateOptions = {}): (row: Table["rows"][number], levels?: readonly string[] | null) => string {
  const isDate = table.columns.find((c) => c.name === col)?.type === "date";
  const yem = options.yearEndMonth;
  if (!isDate || !yem || yem < 1 || yem > 12) return (row, levels = null) => label(row, col, levels);
  return (row) => {
    const v = label(row, col, null);
    return v === BLANK ? v : financialYearLabel(v, yem);
  };
}

/** Every value a column shows in a chart (filter chips, series domain), in natural order. */
export function columnValues(table: Table, col: string, options: AggregateOptions = {}): string[] {
  if (!table.columns.some((c) => c.name === col)) return [];
  const of = cellLabel(table, col, options);
  return [...new Set(table.rows.map((r) => of(r)))].sort(naturalSort);
}

function label(row: Table["rows"][number], col: string, levels: readonly string[] | null): string {
  const v = row[col];
  if (v !== null && v !== undefined) return String(v);
  // In a ragged hierarchy, a blank level takes the deepest filled level above it.
  if (levels) {
    for (let i = levels.indexOf(col) - 1; i >= 0; i--) {
      const up = row[levels[i]!];
      if (up !== null && up !== undefined) return String(up);
    }
  }
  return BLANK;
}

/** The series column and extra filters that a drill-down implies. */
export function drillState(table: Table, spec: ChartSpec): { seriesColumn: string | null; drillFilters: Record<string, string>; levels: string[] | null; atBottom: boolean } {
  if (!spec.drill) return { seriesColumn: spec.series, drillFilters: {}, levels: null, atBottom: true };
  const h = table.hierarchies?.find((x) => x.name === spec.drill!.hierarchy);
  if (!h) throw new Error(`Chart "${spec.title}": hierarchy "${spec.drill.hierarchy}" not found`);
  const depth = Math.min(spec.drill.path.length, h.levels.length - 1);
  const drillFilters: Record<string, string> = {};
  spec.drill.path.slice(0, depth).forEach((m, i) => (drillFilters[h.levels[i]!] = m));
  return { seriesColumn: h.levels[depth]!, drillFilters, levels: h.levels, atBottom: depth === h.levels.length - 1 };
}

export const VERSION = "Version";
/** The FY value of an undated row (as the inputs give it): it applies to every year without its own row. */
export const ALL_YEARS = "All years";

/**
 * Versions are compared, never added up: when the rows left after filters hold more than one version, and
 * neither x nor the series column is the version, every series is split by version.
 */
export function aggregate(table: Table, spec: ChartSpec, options: AggregateOptions = {}): ChartData {
  // Change from baseline (C08): this version less the baseline, by category.
  if (spec.compare) {
    const c = compareSpecs(table, spec);
    return difference(aggregate(table, c.own, options), aggregate(table, c.base, options), c, naturalSort);
  }
  const measure = table.columns.find((c) => c.name === spec.measure);
  if (!measure || measure.role !== "fact") throw new Error(`Chart "${spec.title}": "${spec.measure}" is not a fact column`);
  const { seriesColumn, drillFilters, levels } = drillState(table, spec);
  // Date columns read as financial years (GRA-014) wherever they are used: x axis, series or filter.
  const labellers = new Map<string, ReturnType<typeof cellLabel>>();
  const lab = (row: Table["rows"][number], col: string, lv: readonly string[] | null) => {
    if (!labellers.has(col)) labellers.set(col, cellLabel(table, col, options));
    return labellers.get(col)!(row, lv);
  };
  const hasVersion = table.columns.some((c) => c.name === VERSION) && spec.x !== VERSION && seriesColumn !== VERSION;
  // A baseline version is kept even when the version filter leaves it out; every other filter still applies.
  const baseline = hasVersion && spec.baseline ? spec.baseline : null;
  const onPath = table.rows.filter(
    (row) =>
      !Object.entries(drillFilters).some(([col, m]) => label(row, col, levels) !== m) &&
      row[spec.measure] !== null &&
      row[spec.measure] !== undefined,
  );
  const kept = onPath.filter((row) =>
    !Object.entries(spec.filters).some(
      ([col, keep]) => !keep.includes(lab(row, col, null)) && !(col === VERSION && label(row, VERSION, null) === baseline),
    ),
  );
  const unit = chartUnit(table, spec, kept, seriesColumn);
  const versionList = hasVersion ? [...new Set(kept.map((r) => label(r, VERSION, null)))].sort(naturalSort) : [];
  const byVersion = versionList.length > 1;
  const domain = {
    groups: [...new Set(onPath.map((r) => (seriesColumn ? lab(r, seriesColumn, levels) : spec.measure)))].sort(naturalSort),
    versions: hasVersion ? [...new Set(table.rows.map((r) => label(r, VERSION, null)))].sort(naturalSort) : [],
  };

  const sums = new Map<string, Map<string, Decimal>>();
  const keys = new Map<string, { group: string; version: string | null }>();
  const cats = new Set<string>();
  for (const row of kept) {
    const x = lab(row, spec.x, null);
    const group = seriesColumn ? lab(row, seriesColumn, levels) : spec.measure;
    const version = byVersion ? label(row, VERSION, null) : null;
    const key = JSON.stringify([group, version]);
    keys.set(key, { group, version });
    cats.add(x);
    const bySeries = sums.get(key) ?? new Map<string, Decimal>();
    bySeries.set(x, (bySeries.get(x) ?? new Decimal(0)).plus(new Decimal(row[spec.measure]!)));
    sums.set(key, bySeries);
  }
  // "All years" is not a year: when there are dated years too, it is kept off the axis (GRA-017).
  const undated = cats.has(ALL_YEARS) && cats.size > 1;
  if (undated) cats.delete(ALL_YEARS);
  const categories = [...cats].sort(naturalSort);
  const ordered = [...keys.entries()].sort(([, a], [, b]) => naturalSort(a.group, b.group) || naturalSort(a.version ?? "", b.version ?? ""));
  const allYears = undated ? ordered.map(([key]) => sums.get(key)!.get(ALL_YEARS)?.toString() ?? null) : null;
  const series = ordered
    .map(([key, { group, version }]) => ({
      name: version === null ? group : seriesColumn ? `${group} (${version})` : version,
      values: (spec.cumulative ? runningTotal : (v: (string | null)[]) => v)(categories.map((c) => sums.get(key)!.get(c)?.toString() ?? null)),
      ...(version === null ? {} : { group, version }),
    }));
  const candidates = versionList.filter((v) => v !== baseline);
  const chosen = spec.filters[VERSION]?.find((v) => candidates.includes(v));
  const primary = chosen ?? (candidates.includes("Base") ? "Base" : (candidates[0] ?? versionList[0]!));
  const versions = byVersion ? { list: versionList, primary, ...(baseline && baseline !== primary && versionList.includes(baseline) ? { baseline } : {}) } : null;
  return { categories, series, seriesColumn, versions, domain, unit, ...(spec.cumulative ? { cumulative: true } : {}), ...(allYears ? { allYears } : {}) };
}

/** A running total, exact: an empty value after the first one carries the total so far; leading empties stay empty. */
export function runningTotal(values: (string | null)[]): (string | null)[] {
  let total: Decimal | null = null;
  return values.map((v) => {
    if (v !== null) total = (total ?? new Decimal(0)).plus(new Decimal(v));
    return total === null ? null : total.toString();
  });
}

/**
 * The unit of the rows a chart draws. Rows in different units (charge volumes across bases) are never added or
 * stacked: they may be drawn side by side or as lines only when the units are the series or the x axis.
 */
function chartUnit(table: Table, spec: ChartSpec, rows: Table["rows"], seriesColumn: string | null): string | null {
  const { column, of } = rowUnit(table, spec.measure);
  const units = [...new Set(rows.map(of))].sort(naturalSort);
  const keys = new Set(units.map(displayKey));
  if (keys.size <= 1) return units[0] || null;
  const split = column !== null && (seriesColumn === column || spec.x === column);
  if (!split || spec.type === "stacked" || spec.type === "area") {
    throw new Error(
      `Chart "${spec.title}": ${spec.measure} is in different units (${units.join(", ")}), which cannot be added or stacked. ` +
        `Pick one ${column ?? "unit"}${column ? `, or split by ${column} with side-by-side bars or lines` : ""}.`,
    );
  }
  return units.join(" / ");
}

/**
 * Chart data as CSV text: one row per category, one column per series (one per version when several are shown).
 * The first header cell names the unit, when known; a last "Total" row adds up each series across the categories.
 */
export function toCsv(data: ChartData, xName: string): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const words = unitWords(data.unit);
  const lines = [[words ? `${xName} (values in ${words})` : xName, ...data.series.map((s) => s.name)].map(esc).join(",")];
  if (data.allYears) lines.push([ALL_YEARS, ...data.allYears.map((v) => v ?? "")].map(esc).join(","));
  data.categories.forEach((c, i) => lines.push([c, ...data.series.map((s) => s.values[i] ?? "")].map(esc).join(",")));
  // Rates and shares are never added up (GRA-017): no Total row.
  if (data.series.length && !isRate(data.unit)) lines.push(["Total", ...totals(data).bySeries.map((v) => v ?? "")].map(esc).join(","));
  return lines.join("\n") + "\n";
}
