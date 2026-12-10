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
