/**
 * Parameter lookup (spec CALC-PAR). Parameters come from the `input:parameters`
 * node: one value per version, financial year and parameter name. A dated row
 * for a year wins over the undated ("All years") row.
 */
import type { Table } from "../contracts/table.js";
import { Decimal } from "./decimal.js";
import { ALL_YEARS } from "./nodes/inputs.js";

export interface Parameters {
  /** The versions that have a WACC: the ones the pricing chain runs for. */
  versions: string[];
  /** The value, or undefined when it is not given. */
  get(version: string, fy: string, name: string): Decimal | undefined;
  /** The value, or an error naming the version, year and parameter. */
  need(version: string, fy: string, name: string): Decimal;
}

export function parameterLookup(table: Table): Parameters {
  const values = new Map<string, Decimal>();
  const key = (v: string, fy: string, n: string) => JSON.stringify([v, fy, n]);
  for (const r of table.rows) {
    if (r.Value === null || r.Value === undefined) continue;
    values.set(key(String(r.Version), String(r.FY ?? ALL_YEARS), String(r.Parameter)), new Decimal(String(r.Value)));
  }
  const versions = [...new Set(table.rows.filter((r) => r.Parameter === "WACC").map((r) => String(r.Version)))].sort();
  const get = (v: string, fy: string, n: string) => values.get(key(v, fy, n)) ?? values.get(key(v, ALL_YEARS, n));
  return {
    versions,
    get,
    need(v, fy, n) {
      const found = get(v, fy, n);
      if (!found) throw new Error(`parameters: no ${n} for ${v}, ${fy}`);
      return found;
    },
  };
}
