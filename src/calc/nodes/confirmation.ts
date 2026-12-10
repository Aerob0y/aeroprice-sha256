/**
 * Confirmation (spec CALC-CONF). Node "confirmation": proves that the priced
 * cash flows earn exactly the WACC. For every priced version, pricing period
 * and end point that a charge recovers:
 *
 *   Cash flow_t   = Revenue - Opex - Tax - Additions + Disposals      ($000)
 *   Transfers     = sum over years after the first of (Opening_t - Closing_t-1):
 *                   asset value moved in by a change of allocation shares
 *   Difference    = PV(cash flows) + PV(closing value of the last year)
 *                   - PV(transfers) - opening value of the first year
 *
 * discounting at the WACC of the period's first year (as `prices` does), with
 * the opening value at the start of the period, each year's cash flow and
 * closing value at the end of the year (year in period), and a transfer at
 * the start of its year. A difference of zero means the IRR equals the WACC.
 *
 * Why end of year: the building blocks give a full year's return on the
 * opening value, which is what cash at the end of the year earns. The column
 * "Difference at cash-flow timing" repeats the check with each year's cash
 * flow at its `periods` discount years instead (mid-year or end-year), so the
 * effect of the cashFlowTiming setting is visible.
 *
 * The check relies on: capex earning no return before it is commissioned
 * (additions are the cash outflow, in the commissioning year), tax being the
 * building-block tax (tax depreciation = book depreciation, no losses carried),
 * and disposals leaving at book value (treated as cash received).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { allocatedId } from "./allocation.js";
import { ASSET_ROLL } from "./assetRoll.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { inputNodeId } from "./inputs.js";
import { PERIODS } from "./periods.js";
import { PRICES } from "./prices.js";

export const CONFIRMATION = "confirmation";
/** The largest difference ($000) that still passes: Decimal rounding only. */
export const CONFIRMATION_TOLERANCE = "1e-20";
const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const FIELDS = ["Revenue", "Opex", "Tax", "Opening", "Closing", "Additions", "Disposals"] as const;
type Field = (typeof FIELDS)[number];

export const confirmationNode: CalcNode = {
  id: CONFIRMATION,
  version: 1,
  reads: { datasets: [], settings: [], nodes: [PRICES, BUILDING_BLOCKS, allocatedId(ASSET_ROLL), PERIODS, inputNodeId("parameters")] },
  run({ nodes }) {
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    const sums = new Map<string, Record<Field, Decimal>>();
    const add = (version: unknown, fy: unknown, end: unknown, field: Field, value: unknown) => {
      if (value === null || value === undefined) return;
      const key = JSON.stringify([String(version), String(fy), String(end)]);
      const rec = sums.get(key) ?? (Object.fromEntries(FIELDS.map((f) => [f, ZERO])) as Record<Field, Decimal>);
      rec[field] = rec[field].plus(String(value));
      sums.set(key, rec);
    };
    const recovered = new Map<string, Set<string>>();
    for (const r of nodes[PRICES]!.rows) {
      add(r.Version, r.FY, r.Recovers, "Revenue", r.Revenue);
      const v = String(r.Version);
      recovered.set(v, (recovered.get(v) ?? new Set()).add(String(r.Recovers)));
    }
    for (const r of nodes[BUILDING_BLOCKS]!.rows) {
      add(r.Version, r.FY, r["End point"], "Opex", r.Opex);
      add(r.Version, r.FY, r["End point"], "Tax", r.Tax);
    }
    for (const r of nodes[allocatedId(ASSET_ROLL)]!.rows) {
      for (const f of ["Opening", "Closing", "Additions", "Disposals"] as const) add(r.Version, r.FY, r["End point"], f, r[f]);
    }
    const periods = new Map<string, { fy: string; year: Decimal; discountYears: Decimal }[]>();
    for (const p of nodes[PERIODS]!.rows) {
      if (p.Period === null || p.Period === undefined) continue;
      const name = String(p.Period);
      periods.set(name, [...(periods.get(name) ?? []), { fy: String(p.FY), year: new Decimal(String(p["Year in period"])), discountYears: new Decimal(String(p["Discount years"])) }]);
    }
    const none = Object.fromEntries(FIELDS.map((f) => [f, ZERO])) as Record<Field, Decimal>;

    const rows: Table["rows"] = [];
    for (const version of params.versions) {
      const ends = [...(recovered.get(version) ?? [])].sort();
      for (const [period, years] of periods) {
        const growth = ONE.plus(params.need(version, years[0]!.fy, "WACC"));
        const df = (t: Decimal) => ONE.dividedBy(growth.pow(t));
        for (const end of ends) {
          const at = years.map((y) => ({ ...y, s: sums.get(JSON.stringify([version, y.fy, end])) ?? none }));
          let pvCash = ZERO;
          let pvCashTiming = ZERO;
          let pvTransfers = ZERO;
          at.forEach((y, i) => {
            const s = y.s;
            const flow = s.Revenue.minus(s.Opex).minus(s.Tax).minus(s.Additions);
            pvCash = pvCash.plus(flow.plus(s.Disposals).times(df(y.year)));
            pvCashTiming = pvCashTiming.plus(flow.times(df(y.discountYears))).plus(s.Disposals.times(df(y.year)));
            if (i > 0) pvTransfers = pvTransfers.plus(s.Opening.minus(at[i - 1]!.s.Closing).times(df(y.year.minus(1))));
          });
          const last = at[at.length - 1]!;
          const opening = at[0]!.s.Opening;
          const pvClosing = last.s.Closing.times(df(last.year));
          const difference = pvCash.plus(pvClosing).minus(pvTransfers).minus(opening);
          const timingDifference = pvCashTiming.plus(pvClosing).minus(pvTransfers).minus(opening);
          rows.push({
            Version: version,
            Period: period,
            "End point": end,
            "Opening asset value": opening.toString(),
            "PV of cash flows": pvCash.toString(),
            "PV of closing asset value": pvClosing.toString(),
            "PV of transfers": pvTransfers.toString(),
            Difference: difference.toString(),
            Pass: difference.abs().lte(CONFIRMATION_TOLERANCE) ? "Yes" : "No",
            "Difference at cash-flow timing": timingDifference.toString(),
          });
        }
      }
    }
    const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
    return {
      name: CONFIRMATION,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "Period", role: "dimension", type: "string" },
        { name: "End point", role: "dimension", type: "string" },
        money("Opening asset value"),
        money("PV of cash flows"),
        money("PV of closing asset value"),
        money("PV of transfers"),
        money("Difference"),
        { name: "Pass", role: "attribute", type: "string" },
        money("Difference at cash-flow timing"),
      ],
      rows,
    };
  },
};
