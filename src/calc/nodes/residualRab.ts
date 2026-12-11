/**
 * Residual (implied) RAB levelisation (spec CALC-RAB; reference
 * docs/reference/pricing-mechanics.md section 11). Node "residual_rab": for
 * every priced version and charge, one long price path over the whole horizon
 * (every pricing period, back to back) and the asset base (RAB*) that path
 * leaves, so the normal periods can be priced on RAB* at their boundaries.
 *
 * Per charge c with share s of end point e, each year t of the horizon:
 *   Index_t      = 1 in the first horizon year; then x (1 + CPI) x (1 + tilt)
 *                  ("CPI"), or x (1 + tilt) ("Flat"), as in `prices`
 *   DF_t         = 1 / prod over horizon years up to t of (1 + WACC)   (end of year)
 *   Tax*_t       = s x building-block tax + Tax rate x (Rev_t - s x RR_t)   (tax on the revenue charged)
 *   FCF_t        = Rev_t - s x (Opex + Additions - Disposals) - Tax*_t
 *   RAB*c_t      = RAB*o_t x (1 + WACC_t) - FCF_t
 *   RAB*o_t+1    = RAB*c_t + s x (straight-line opening_t+1 - straight-line closing_t)   (transfers)
 *   RAB*o_first  = s x straight-line opening of the first horizon year
 *   Implied dep  = RAB*o + s x (Additions + Revaluation - Disposals) - RAB*c
 *   Deferral     = RAB*c - s x straight-line closing
 * The level is solved so that sum of (Rev - s x RR) x (1 - Tax rate) x DF = 0,
 * which makes RAB* close at the straight-line value at the end of the horizon.
 *   FCF_t also takes in the charge's share of other revenue (CALC-BB-002), which the requirement is net of.
 * Only charges priced on the global periods with the fare index are levelised (CALC-RAB-006): a charge with its
 * own Periods, a First charge year, the Asset growth profile or a Weight is left out.
 * Locked years (CALC-PRC-012) keep their known revenue; when every year is
 * locked nothing is solved and RAB* need not meet the straight-line value.
 *
 * Flows are taken at the end of the year (factor 1), the timing the building
 * blocks assume (a full year's return on the opening value): then the
 * requirement on RAB* (Opex + implied depreciation - revaluation + WACC x RAB*o
 * + Tax*) equals the levelised revenue every year, and the deferral grows as
 * D_t+1 = D_t x (1 + WACC) + (s x RR - Rev) x (1 - Tax rate).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { stringSetting } from "../settings.js";
import { allocatedId } from "./allocation.js";
import { ASSET_ROLL } from "./assetRoll.js";
import { BUILDING_BLOCKS } from "./buildingBlocks.js";
import { inputNodeId } from "./inputs.js";
import { PERIODS } from "./periods.js";
import { chargeShares, chargeTilt, PRICES } from "./prices.js";

export const RESIDUAL_RAB = "residual_rab";
const ZERO = new Decimal(0);
const ONE = new Decimal(1);
const FIELDS = ["Opex", "Tax", "RR", "Other", "Opening", "Closing", "Additions", "Revaluation", "Depreciation", "Disposals"] as const;
type Field = (typeof FIELDS)[number];
const num = (v: unknown) => (v === null || v === undefined || v === "" ? ZERO : new Decimal(String(v)));

/** The horizon: every year that is in a pricing period, in order; the periods must run back to back. */
export function levelisationHorizon(periods: Table): string[] {
  const rows = periods.rows;
  const inPeriod = rows.map((r) => r.Period !== null && r.Period !== undefined);
  const first = inPeriod.indexOf(true);
  const last = inPeriod.lastIndexOf(true);
  if (first < 0) return [];
  const gap = rows.slice(first, last + 1).find((r, i) => !inPeriod[first + i]);
  if (gap) throw new Error(`residual_rab: ${String(gap.FY)} is in no pricing period; levelising needs the periods back to back`);
  return rows.slice(first, last + 1).map((r) => String(r.FY));
}

export const residualRabNode: CalcNode = {
  id: RESIDUAL_RAB,
  version: 2,
  reads: {
    datasets: ["charges"],
    settings: ["priceEscalation"],
    nodes: [PRICES, BUILDING_BLOCKS, allocatedId(ASSET_ROLL), PERIODS, inputNodeId("parameters")],
  },
  run({ datasets, settings, nodes }) {
    const escalation = stringSetting(settings, "priceEscalation");
    if (escalation !== "CPI" && escalation !== "Flat") throw new Error(`priceEscalation must be "CPI" or "Flat", got "${escalation}"`);
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    const shares = chargeShares(datasets.charges!);
    const horizon = levelisationHorizon(nodes[PERIODS]!);

    const sums = new Map<string, Record<Field, Decimal>>();
    const add = (version: unknown, fy: unknown, end: unknown, field: Field, value: unknown) => {
      if (value === null || value === undefined) return;
      const key = JSON.stringify([String(version), String(fy), String(end)]);
      const rec = sums.get(key) ?? (Object.fromEntries(FIELDS.map((f) => [f, ZERO])) as Record<Field, Decimal>);
      rec[field] = rec[field].plus(String(value));
      sums.set(key, rec);
    };
    for (const r of nodes[BUILDING_BLOCKS]!.rows) {
      add(r.Version, r.FY, r["End point"], "Opex", r.Opex);
      add(r.Version, r.FY, r["End point"], "Tax", r.Tax);
      add(r.Version, r.FY, r["End point"], "RR", r["Revenue requirement"]);
      // Building blocks show other revenue negated (a deduction); here it is cash in.
      if (r["Other revenue"] !== null && r["Other revenue"] !== undefined) add(r.Version, r.FY, r["End point"], "Other", new Decimal(String(r["Other revenue"])).negated().toString());
    }
    for (const r of nodes[allocatedId(ASSET_ROLL)]!.rows) {
      for (const f of ["Opening", "Closing", "Additions", "Revaluation", "Depreciation", "Disposals"] as const) add(r.Version, r.FY, r["End point"], f, r[f]);
    }
    const none = Object.fromEntries(FIELDS.map((f) => [f, ZERO])) as Record<Field, Decimal>;
    const priced = new Map<string, Table["rows"][number]>();
    const charges = new Map<string, string>(); // charge -> end point
    const basisOf = new Map<string, string | null>();
    const versions = new Set<string>();
    const filled = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
    // Charges with their own pricing terms or a weight are not levelised (CALC-RAB-006).
    const own = new Set(datasets.charges!.rows.filter((c) => filled(c.Periods) || filled(c["First charge year"]) || String(c.Profile ?? "").trim() === "Asset growth" || filled(c.Weight)).map((c) => String(c.Charge)));
    for (const r of nodes[PRICES]!.rows) {
      if (own.has(String(r.Charge))) continue;
      priced.set(JSON.stringify([String(r.Version), String(r.FY), String(r.Charge)]), r);
      charges.set(String(r.Charge), String(r.Recovers));
      basisOf.set(String(r.Charge), r.Basis === null || r.Basis === undefined ? null : String(r.Basis));
      versions.add(String(r.Version));
    }

    const rows: Table["rows"] = [];
    for (const version of params.versions.filter((v) => versions.has(v))) {
      let acc = ONE;
      const timing = horizon.map((fy, i) => {
        const wacc = params.need(version, fy, "WACC");
        acc = acc.times(ONE.plus(wacc));
        return { fy, i, wacc, tax: params.get(version, fy, "Tax rate") ?? ZERO, df: ONE.dividedBy(acc), cpi: i > 0 && escalation === "CPI" ? params.need(version, fy, "CPI") : ZERO };
      });
      for (const [charge, end] of [...charges].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        const s = shares.get(charge) ?? ONE;
        let index = ONE;
        const lines = timing.map((t) => {
          const tilt = chargeTilt(params, version, t.fy, charge);
          if (t.i > 0) index = index.times(ONE.plus(t.cpi)).times(ONE.plus(tilt));
          const p = priced.get(JSON.stringify([version, t.fy, charge]));
          const b = sums.get(JSON.stringify([version, t.fy, end])) ?? none;
          const part = Object.fromEntries(FIELDS.map((f) => [f, b[f].times(s)])) as Record<Field, Decimal>;
          const locked = p?.Locked === "Yes";
          return { ...t, index, tilt, part, vol: num(p?.Volume), period: p?.Period ?? null, modelPrice: num(p?.Price), modelRevenue: num(p?.Revenue), known: locked ? num(p?.Revenue) : null };
        });
        // Solve the level so the after-tax PV of (revenue - requirement) over the horizon is zero.
        const target = lines.reduce((sum, l) => sum.plus(l.part.RR.minus(l.known ?? ZERO).times(ONE.minus(l.tax)).times(l.df)), ZERO);
        const units = lines.reduce((sum, l) => (l.known ? sum : sum.plus(l.vol.times(l.index).times(ONE.minus(l.tax)).times(l.df).dividedBy(1000))), ZERO);
        if (lines.some((l) => !l.known) && units.isZero() && !target.isZero()) throw new Error(`residual_rab: "${charge}" (${version}) has costs to recover over the horizon but no volume`);
        const level = units.isZero() ? ZERO : target.dividedBy(units);

        let opening = lines[0]!.part.Opening;
        lines.forEach((l, i) => {
          const revenue = l.known ?? level.times(l.index).times(l.vol).dividedBy(1000);
          const price = l.known ? l.modelPrice : level.times(l.index);
          const q = l.part;
          const tax = q.Tax.plus(l.tax.times(revenue.minus(q.RR)));
          const fcf = revenue.plus(q.Other).minus(q.Opex).minus(tax).minus(q.Additions).plus(q.Disposals);
          const closing = opening.times(ONE.plus(l.wacc)).minus(fcf);
          const implied = opening.plus(q.Additions).plus(q.Revaluation).minus(q.Disposals).minus(closing);
          const requirement = q.Opex.plus(implied).minus(q.Revaluation).plus(l.wacc.times(opening)).plus(tax).minus(q.Other);
          rows.push({
            Version: version,
            FY: l.fy,
            Charge: charge,
            "End point": end,
            Basis: basisOf.get(charge) ?? null,
            Period: l.period === null ? null : String(l.period),
            "Levelised price": price.toString(),
            "Levelised revenue": revenue.toString(),
            "Model price": l.modelPrice.toString(),
            "Model revenue": l.modelRevenue.toString(),
            Volume: l.vol.toString(),
            "Price index": l.index.toString(),
            "Revenue requirement": q.RR.toString(),
            "Opening RAB*": opening.toString(),
            "Closing RAB*": closing.toString(),
            "Opening RAB": q.Opening.toString(),
            "Closing RAB": q.Closing.toString(),
            "Implied depreciation": implied.toString(),
            Depreciation: q.Depreciation.toString(),
            Deferral: closing.minus(q.Closing).toString(),
            "Tax on levelised revenue": tax.toString(),
            "Requirement on RAB*": requirement.toString(),
            "Discount factor": l.df.toString(),
            Locked: l.known ? "Yes" : "No",
          });
          const next = lines[i + 1];
          if (next) opening = closing.plus(next.part.Opening).minus(q.Closing);
        });
      }
    }
    const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
    const price = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$ per unit of basis" });
    return {
      name: RESIDUAL_RAB,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Charge", role: "dimension", type: "string" },
        { name: "End point", role: "attribute", type: "string" },
        { name: "Basis", role: "attribute", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        price("Levelised price"),
        money("Levelised revenue"),
        price("Model price"),
        money("Model revenue"),
        { name: "Volume", role: "fact", type: "decimal", unit: "by basis" },
        { name: "Price index", role: "fact", type: "decimal", unit: "index" },
        money("Revenue requirement"),
        money("Opening RAB*"),
        money("Closing RAB*"),
        money("Opening RAB"),
        money("Closing RAB"),
        money("Implied depreciation"),
        money("Depreciation"),
        money("Deferral"),
        money("Tax on levelised revenue"),
        money("Requirement on RAB*"),
        { name: "Discount factor", role: "fact", type: "decimal", unit: "factor" },
        { name: "Locked", role: "attribute", type: "string" },
      ],
      rows,
    };
  },
};
