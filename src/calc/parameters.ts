/**
 * Parameter lookup (spec CALC-PAR). Parameters come from the `input:parameters`
 * node: one value per version, financial year and parameter name. A dated row
 * for a year wins over the undated ("All years") row. CPI past its last dated
 * row (with no undated CPI) holds the latest earlier dated rate (spec CALC-PAR-002).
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
  /** Dated CPI years per version, to hold the last rate after the CPI rows end. */
  const cpiYears = new Map<string, number[]>();
  for (const r of table.rows) {
    if (r.Value === null || r.Value === undefined) continue;
    const fy = String(r.FY ?? ALL_YEARS);
    values.set(key(String(r.Version), fy, String(r.Parameter)), new Decimal(String(r.Value)));
    if (r.Parameter === "CPI" && fy !== ALL_YEARS) cpiYears.set(String(r.Version), [...(cpiYears.get(String(r.Version)) ?? []), Number(fy.slice(2))]);
  }
  const versions = [...new Set(table.rows.filter((r) => r.Parameter === "WACC").map((r) => String(r.Version)))].sort();
  const held = (v: string, fy: string) => {
    const year = Number(fy.slice(2));
    // Held only after the last dated CPI: a gap between dated rows stays missing (CALC-AST-008).
    const years = cpiYears.get(v) ?? [];
    return years.length && year > Math.max(...years) ? values.get(key(v, `FY${Math.max(...years)}`, "CPI")) : undefined;
  };
  const get = (v: string, fy: string, n: string) => values.get(key(v, fy, n)) ?? values.get(key(v, ALL_YEARS, n)) ?? (n === "CPI" ? held(v, fy) : undefined);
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
