/**
 * Opex forecast (spec CALC-OPX). Node "opex_forecast": the `input:opex` rows, plus a forecast for the blank
 * years after the input years, for every priced version (one with a WACC). Other versions pass through.
 *
 * Per Pool, from a set year (`From`, default: the year after the version's last year with any opex), a line's
 * blank year takes last year's amount and applies the pool's `Method`:
 *
 *   pax_cpi (default)  last year x (1 + passenger growth) x (1 + CPI)
 *   cpi                last year x (1 + CPI)
 *   flat               last year
 *   manual             nothing (zero until rows are supplied)
 *
 * Passenger growth = the version's total passengers this year / last year - 1 (from `input:traffic`). CPI is the
 * parameter, which holds its last dated rate after the CPI rows end (CALC-PAR-002). Methods and start years are
 * set in the optional `opex_forecast` dataset (Pool, From, Method); a line that has not started (no amount
 * the year before) is not forecast, and years with input rows are never changed.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { fyLabel } from "../time.js";
import { sumByKey } from "../versions.js";
import { ALL_YEARS, inputNodeId } from "./inputs.js";

export const OPEX_FORECAST = "opex_forecast";
export const OPEX_METHODS = ["pax_cpi", "cpi", "flat", "manual"] as const;
export type OpexMethod = (typeof OPEX_METHODS)[number];
const ONE = new Decimal(1);

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const fyNum = (fy: unknown) => Number(String(fy).slice(2));

/** Each pool's forecast start year (null: after the input years) and method, from the `opex_forecast` dataset. */
export function opexMethods(table: Table | undefined): Map<string, { from: number | null; method: OpexMethod }> {
  const out = new Map<string, { from: number | null; method: OpexMethod }>();
  for (const r of table?.rows ?? []) {
    const pool = text(r.Pool);
    if (pool === "") throw new Error("opex_forecast: every row needs a Pool");
    if (out.has(pool)) throw new Error(`opex_forecast: pool ${pool} is listed twice`);
    const from = text(r.From);
    const m = /^(?:FY)?(\d{4})$/.exec(from);
    if (from !== "" && !m) throw new Error(`opex_forecast: pool ${pool} From "${from}" should look like FY2033`);
    const method = (text(r.Method) || "pax_cpi") as OpexMethod;
    if (!OPEX_METHODS.includes(method)) throw new Error(`opex_forecast: pool ${pool} Method must be one of ${OPEX_METHODS.join(", ")}, got "${method}"`);
    out.set(pool, { from: m ? Number(m[1]) : null, method });
  }
  return out;
}

/** The opex forecast node; it reads the `opex_forecast` dataset only when that is loaded. */
export function opexForecastNode(withMethods: boolean): CalcNode {
  return {
    id: OPEX_FORECAST,
    version: 1,
    reads: {
      datasets: withMethods ? ["opex_forecast"] : [],
      settings: [],
      nodes: [inputNodeId("opex"), inputNodeId("traffic"), inputNodeId("parameters"), "timegrid"],
    },
    run({ datasets, nodes }) {
      const opex = nodes[inputNodeId("opex")]!;
      const params = parameterLookup(nodes[inputNodeId("parameters")]!);
      const methods = opexMethods(datasets.opex_forecast);
      const lastFY = Math.max(...nodes.timegrid!.rows.map((r) => fyNum(r.fy)));
      const facts = opex.columns.filter((c) => c.role === "fact").map((c) => c.name);
      const lineCols = opex.columns.filter((c) => c.role !== "fact" && c.name !== "FY" && c.name !== "Version").map((c) => c.name);
      const pools = new Set(opex.rows.map((r) => text(r.Pool)));
      for (const pool of methods.keys()) if (!pools.has(pool)) throw new Error(`opex_forecast: pool ${pool} has no opex`);

      const passengers = new Map<string, Decimal>();
      for (const r of nodes[inputNodeId("traffic")]!.rows) {
        const k = JSON.stringify([r.Version ?? null, r.FY]);
        passengers.set(k, (passengers.get(k) ?? new Decimal(0)).plus(String(r.Passengers ?? 0)));
      }
      const growth = (version: string, fy: number, pool: string) => {
        const now = passengers.get(JSON.stringify([version, fyLabel(fy)]));
        const before = passengers.get(JSON.stringify([version, fyLabel(fy - 1)]));
        if (!now || !before || before.isZero()) throw new Error(`opex_forecast: pool ${pool} grows with passengers, but ${version} has no passengers in ${now ? fyLabel(fy - 1) : fyLabel(fy)}`);
        return now.dividedBy(before);
      };

      const added: Table["rows"] = [];
      for (const version of params.versions) {
        const own = opex.rows.filter((r) => r.Version === version && r.FY !== ALL_YEARS);
        if (own.length === 0) continue;
        const lastInput = Math.max(...own.map((r) => fyNum(r.FY)));
        const lines = new Map<string, Map<number, Table["rows"][number]>>();
        for (const r of own) {
          const k = JSON.stringify(lineCols.map((c) => r[c] ?? null));
          lines.set(k, (lines.get(k) ?? new Map()).set(fyNum(r.FY), r));
        }
        for (const k of [...lines.keys()].sort()) {
          const byYear = lines.get(k)!;
          const pool = text([...byYear.values()][0]!.Pool);
          const { from, method } = methods.get(pool) ?? { from: null, method: "pax_cpi" as const };
          if (method === "manual") continue;
          for (let fy = from ?? lastInput + 1; fy <= lastFY; fy++) {
            const prev = byYear.get(fy - 1);
            if (byYear.has(fy) || !prev) continue;
            const cpi = method === "flat" ? ONE : ONE.plus(params.need(version, fyLabel(fy), "CPI"));
            const factor = method === "pax_cpi" ? cpi.times(growth(version, fy, pool)) : cpi;
            const row: Table["rows"][number] = { ...prev, FY: fyLabel(fy) };
            for (const f of facts) row[f] = prev[f] === null || prev[f] === undefined ? null : new Decimal(String(prev[f])).times(factor).toString();
            byYear.set(fy, row);
            added.push(row);
          }
        }
      }
      const keyCols = opex.columns.filter((c) => c.role === "dimension" || c.role === "date").map((c) => c.name);
      return {
        ...opex,
        name: OPEX_FORECAST,
        rows: added.length ? sumByKey([...opex.rows, ...added], opex.columns, keyCols, OPEX_FORECAST) : opex.rows,
      };
    },
  };
}
