/**
 * Chart views: the named charts of the catalogue (docs/modules/graphing/catalogue.md), each built from result
 * tables with the same exact sums and filters as `aggregate`. Pure: no model values beyond sums, filters, sorting
 * and the choice of what to draw. Ratios and indexes come from calculation nodes, never from here.
 */
import type { ChartData, ChartSpec } from "../contracts/chart.js";
import type { Table } from "../contracts/table.js";
import { aggregate, BLANK, naturalSort } from "./aggregate.js";

/** The version picked for a view and an optional baseline to compare it with (drawn dashed or faded). */
export interface VersionPick {
  version: string;
  baseline: string | null;
}

const text = (v: unknown) => (v === null || v === undefined ? BLANK : String(v));

/** Distinct values of a column, in natural order. */
export function distinctValues(table: Table, col: string): string[] {
  if (!table.columns.some((c) => c.name === col)) return [];
  return [...new Set(table.rows.map((r) => text(r[col])))].sort(naturalSort);
}

/** The version filter of a view: the chosen version first (drawn solid), then the baseline. */
export function versionFilter(pick: VersionPick): string[] {
  return pick.baseline && pick.baseline !== pick.version ? [pick.version, pick.baseline] : [pick.version];
}

/** The first year of each pricing period in a table with Period and FY columns, in time order. */
export function periodStarts(table: Table, x = "FY"): { period: string; at: string }[] {
  const first = new Map<string, string>();
  for (const r of table.rows) {
    if (r.Period === null || r.Period === undefined) continue;
    const p = String(r.Period), fy = text(r[x]);
    const cur = first.get(p);
    if (cur === undefined || naturalSort(fy, cur) < 0) first.set(p, fy);
  }
  return [...first].map(([period, at]) => ({ period, at })).sort((a, b) => naturalSort(a.at, b.at));
}

/** End points recovered by at least one charge: the `Recovers` values of the prices result. */
export function pricedEndPoints(prices: Table | undefined): string[] {
  return prices ? distinctValues(prices, "Recovers").filter((e) => e !== BLANK) : [];
}

const spec = (p: Omit<ChartSpec, "id" | "drill" | "filters" | "type"> & Partial<ChartSpec>): ChartSpec => ({
  id: `view:${p.node}:${p.measure}`,
  drill: null,
  filters: {},
  type: "line",
  ...p,
});

/** C01: one line per charge of the chosen basis, price by FY; the baseline's lines dashed (GRA-PRICE-001). */
export function pricePathSpec(pick: VersionPick, basis: string): ChartSpec {
  return spec({ title: "Price per unit", node: "prices", measure: "Price", x: "FY", series: "Charge", filters: { Version: versionFilter(pick), Basis: [basis] } });
}

/** C02: the average price per passenger from the `average_price` node, one line per version (GRA-PRICE-003). */
export function averagePriceSpec(pick: VersionPick): ChartSpec {
  return spec({ title: "Average price per passenger", node: "average_price", measure: "Average price", x: "FY", series: null, filters: { Version: versionFilter(pick) } });
}

/** The parts of the revenue requirement, in stacking order (C04). Revaluation is negative in `building_blocks`. */
export const BLOCKS = ["Opex", "Depreciation", "Return on capital", "Tax", "Revaluation"] as const;
export const REQUIREMENT = "Revenue requirement";

/** Lay several one-series chart data side by side on the union of their categories. */
function combine(parts: { name: string; data: ChartData }[], seriesColumn: string | null): ChartData {
  const categories = [...new Set(parts.flatMap((p) => p.data.categories))].sort(naturalSort);
  const series = parts.map(({ name, data }) => {
    const only = data.series[0];
    return { name, values: categories.map((c) => (only ? (only.values[data.categories.indexOf(c)] ?? null) : null)) };
  });
  return { categories, series, seriesColumn, versions: null };
}

/**
 * C04: required revenue by building block for the chosen version, summed over the given end points: one series per
 * block, then the requirement, then the baseline's requirement when a baseline is chosen.
 */
export function buildingBlocksData(table: Table, pick: VersionPick, endPoints: string[]): ChartData {
  const one = (measure: string, version: string) =>
    aggregate(table, spec({ title: "Required revenue", node: table.name, measure, x: "FY", series: null, filters: { Version: [version], "End point": endPoints } }));
  const parts = [...BLOCKS, REQUIREMENT].map((m) => ({ name: m, data: one(m, pick.version) }));
  if (pick.baseline && pick.baseline !== pick.version) parts.push({ name: `${REQUIREMENT} (${pick.baseline})`, data: one(REQUIREMENT, pick.baseline) });
  return combine(parts, "Building block");
}

/** C09: opex by FY split by the cost structure (Division, then drill down), all opex or only priced opex. */
export function opexSpec(pick: VersionPick, priced: string[] | null, path: string[]): ChartSpec {
  return spec({
    title: priced ? "Priced opex" : "All opex",
    node: priced ? "allocated:opex" : "input:opex",
    measure: "Amount",
    x: "FY",
    series: null,
    type: "stacked",
    drill: { hierarchy: "Cost structure", path },
    filters: { Version: versionFilter(pick), ...(priced ? { "End point": priced } : {}) },
  });
}

/** C10: the priced share of each division's opex, from the `opex_share` node, one line per division. */
export function opexShareSpec(pick: VersionPick): ChartSpec {
  return spec({ title: "Priced share of opex", node: "opex_share", measure: "Priced share", x: "FY", series: "Division", filters: { Version: versionFilter(pick) } });
}

export const PER_PAX = "Opex per passenger";
export const PER_PAX_REAL = "Opex per passenger (first-year $)";
export const OPEX_REAL = "Priced opex (first-year $)";

/** C11: from the `opex_per_passenger` node for the chosen version: nominal and real opex per passenger, and real priced opex. */
export function opexPerPassengerData(table: Table, version: string): ChartData {
  const one = (measure: string) => aggregate(table, spec({ title: "Opex per passenger", node: table.name, measure, x: "FY", series: null, filters: { Version: [version] } }));
  return combine(
    [
      { name: PER_PAX, data: one("Opex per passenger") },
      { name: PER_PAX_REAL, data: one("Opex per passenger (real)") },
      { name: OPEX_REAL, data: one("Priced opex (real)") },
    ],
    null,
  );
}
