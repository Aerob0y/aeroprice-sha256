/**
 * Turn a result table and a chart spec into chart data. Pure and exact: sums use
 * Decimal, categories and series are sorted, so the same inputs always draw the
 * same chart.
 */
import Decimal from "decimal.js";
import type { ChartData, ChartSpec } from "../contracts/chart.js";
import type { Table } from "../contracts/table.js";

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

/**
 * Versions are compared, never added up: when the rows left after filters hold more than one version, and
 * neither x nor the series column is the version, every series is split by version.
 */
export function aggregate(table: Table, spec: ChartSpec): ChartData {
  const measure = table.columns.find((c) => c.name === spec.measure);
  if (!measure || measure.role !== "fact") throw new Error(`Chart "${spec.title}": "${spec.measure}" is not a fact column`);
  const { seriesColumn, drillFilters, levels } = drillState(table, spec);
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
      ([col, keep]) => !keep.includes(label(row, col, null)) && !(col === VERSION && label(row, VERSION, null) === baseline),
    ),
  );
  const versionList = hasVersion ? [...new Set(kept.map((r) => label(r, VERSION, null)))].sort(naturalSort) : [];
  const byVersion = versionList.length > 1;
  const domain = {
    groups: [...new Set(onPath.map((r) => (seriesColumn ? label(r, seriesColumn, levels) : spec.measure)))].sort(naturalSort),
    versions: hasVersion ? [...new Set(table.rows.map((r) => label(r, VERSION, null)))].sort(naturalSort) : [],
  };

  const sums = new Map<string, Map<string, Decimal>>();
  const keys = new Map<string, { group: string; version: string | null }>();
  const cats = new Set<string>();
  for (const row of kept) {
    const x = label(row, spec.x, null);
    const group = seriesColumn ? label(row, seriesColumn, levels) : spec.measure;
    const version = byVersion ? label(row, VERSION, null) : null;
    const key = JSON.stringify([group, version]);
    keys.set(key, { group, version });
    cats.add(x);
    const bySeries = sums.get(key) ?? new Map<string, Decimal>();
    bySeries.set(x, (bySeries.get(x) ?? new Decimal(0)).plus(new Decimal(row[spec.measure]!)));
    sums.set(key, bySeries);
  }
  const categories = [...cats].sort(naturalSort);
  const series = [...keys.entries()]
    .sort(([, a], [, b]) => naturalSort(a.group, b.group) || naturalSort(a.version ?? "", b.version ?? ""))
    .map(([key, { group, version }]) => ({
      name: version === null ? group : seriesColumn ? `${group} (${version})` : version,
      values: categories.map((c) => sums.get(key)!.get(c)?.toString() ?? null),
      ...(version === null ? {} : { group, version }),
    }));
  const candidates = versionList.filter((v) => v !== baseline);
  const chosen = spec.filters[VERSION]?.find((v) => candidates.includes(v));
  const primary = chosen ?? (candidates.includes("Base") ? "Base" : (candidates[0] ?? versionList[0]!));
  const versions = byVersion ? { list: versionList, primary, ...(baseline && baseline !== primary && versionList.includes(baseline) ? { baseline } : {}) } : null;
  return { categories, series, seriesColumn, versions, domain };
}

/** Chart data as CSV text: one row per category, one column per series (one per version when several are shown). */
export function toCsv(data: ChartData, xName: string): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [[xName, ...data.series.map((s) => s.name)].map(esc).join(",")];
  data.categories.forEach((c, i) => lines.push([c, ...data.series.map((s) => s.values[i] ?? "")].map(esc).join(",")));
  return lines.join("\n") + "\n";
}
