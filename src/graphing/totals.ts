/**
 * Totals for chart data, exact with Decimal. Versions are never added together: the totals across series are kept
 * separately for each version shown.
 */
import Decimal from "decimal.js";
import type { ChartData } from "../contracts/chart.js";

/** The exact sum of the values given, or null when every value is empty. */
export function sum(values: readonly (string | null | undefined)[]): string | null {
  const filled = values.filter((v): v is string => v !== null && v !== undefined);
  return filled.length ? filled.reduce((t, v) => t.plus(new Decimal(v)), new Decimal(0)).toString() : null;
}

export interface Totals {
  /** One total per series: the sum of its values across every category. */
  bySeries: (string | null)[];
  /** The totals across series for each category, one entry per version shown (version null when there is one). */
  byCategory: { version: string | null; values: (string | null)[]; total: string | null }[];
}

export function totals(data: ChartData): Totals {
  const versions = [...new Set(data.series.map((s) => s.version ?? null))];
  return {
    bySeries: data.series.map((s) => sum(s.values)),
    byCategory: versions.map((version) => {
      const part = data.series.filter((s) => (s.version ?? null) === version);
      const values = data.categories.map((_, i) => sum(part.map((s) => s.values[i])));
      return { version, values, total: sum(values) };
    }),
  };
}
