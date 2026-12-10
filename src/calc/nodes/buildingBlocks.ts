/**
 * Building blocks (spec CALC-BB). Node "building_blocks": for every priced
 * version, financial year and end point of the allocation, the revenue
 * requirement ($000) and its parts:
 *
 *   Return on capital = WACC x opening asset value
 *   Interest          = Leverage x Cost of debt x opening asset value (0 if not given)
 *   Tax               = Tax rate / (1 - Tax rate) x (Return on capital - Revaluation - Interest), not below 0
 *   Revenue requirement = Opex + Depreciation - Revaluation + Return on capital + Tax - Other revenue
 *
 * Other revenue (the `other_revenue` dataset, allocated like costs) is regulated revenue that is not
 * a priced charge. It is netted off before tax: the charges plus other revenue earn the same total as
 * the charges alone would without it, so taxable income and the tax block are unchanged (equivalently,
 * the after-tax requirement falls by Other revenue x (1 - tax rate)).
 *
 * Tax assumes tax depreciation equals the depreciation above and no losses
 * carried forward; both are simplifications to revisit.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { allocatedId } from "./allocation.js";
import { ASSET_ROLL } from "./assetRoll.js";
import { inputNodeId } from "./inputs.js";

export const BUILDING_BLOCKS = "building_blocks";
const ZERO = new Decimal(0);
const PARTS = ["Opex", "Opening asset value", "Depreciation", "Revaluation", "Closing asset value", "Other revenue", "Opening gross asset value"] as const;
type Part = (typeof PARTS)[number];

/** Building blocks, netting off other revenue when the `other_revenue` dataset is loaded. */
export function buildingBlocks(otherRevenue: boolean): CalcNode {
  return {
    id: BUILDING_BLOCKS,
    version: 3,
    reads: { datasets: [], settings: [], nodes: [allocatedId("opex"), allocatedId(ASSET_ROLL), inputNodeId("parameters"), "timegrid", ...(otherRevenue ? [allocatedId("other_revenue")] : [])] },
    run({ nodes }) {
      const params = parameterLookup(nodes[inputNodeId("parameters")]!);
      const fys = new Set(nodes.timegrid!.rows.map((r) => String(r.fy)));
      const sums = new Map<string, Record<Part, Decimal>>();
      const add = (version: unknown, fy: unknown, end: unknown, part: Part, value: unknown) => {
        if (!params.versions.includes(String(version)) || !fys.has(String(fy)) || value === null || value === undefined) return;
        const key = JSON.stringify([String(version), String(fy), String(end)]);
        const rec = sums.get(key) ?? (Object.fromEntries(PARTS.map((p) => [p, ZERO])) as Record<Part, Decimal>);
        rec[part] = rec[part].plus(String(value));
        sums.set(key, rec);
      };
      for (const r of nodes[allocatedId("opex")]!.rows) add(r.Version, r.FY, r["End point"], "Opex", r.Amount);
      if (otherRevenue) for (const r of nodes[allocatedId("other_revenue")]!.rows) add(r.Version, r.FY, r["End point"], "Other revenue", r.Amount);
      for (const r of nodes[allocatedId(ASSET_ROLL)]!.rows) {
        add(r.Version, r.FY, r["End point"], "Opening asset value", r.Opening);
        add(r.Version, r.FY, r["End point"], "Depreciation", r.Depreciation);
        add(r.Version, r.FY, r["End point"], "Revaluation", r.Revaluation);
        add(r.Version, r.FY, r["End point"], "Closing asset value", r.Closing);
        add(r.Version, r.FY, r["End point"], "Opening gross asset value", r["Opening gross"]);
      }
      const rows: Table["rows"] = [];
      for (const key of [...sums.keys()].sort()) {
        const [version, fy, end] = JSON.parse(key) as [string, string, string];
        const s = sums.get(key)!;
        const wacc = params.need(version, fy, "WACC");
        const taxRate = params.get(version, fy, "Tax rate") ?? ZERO;
        const leverage = params.get(version, fy, "Leverage") ?? ZERO;
        const costOfDebt = params.get(version, fy, "Cost of debt") ?? ZERO;
        const roc = wacc.times(s["Opening asset value"]);
        const interest = leverage.times(costOfDebt).times(s["Opening asset value"]);
        const taxable = Decimal.max(ZERO, roc.minus(s.Revaluation).minus(interest));
        const tax = taxRate.isZero() ? ZERO : taxRate.dividedBy(new Decimal(1).minus(taxRate)).times(taxable);
        const requirement = s.Opex.plus(s.Depreciation).minus(s.Revaluation).plus(roc).plus(tax).minus(s["Other revenue"]);
        rows.push({
          Version: version,
          FY: fy,
          "End point": end,
          "Revenue requirement": requirement.toString(),
          Opex: s.Opex.toString(),
          Depreciation: s.Depreciation.toString(),
          Revaluation: s.Revaluation.negated().toString(),
          "Return on capital": roc.toString(),
          Tax: tax.toString(),
          "Opening asset value": s["Opening asset value"].toString(),
          "Closing asset value": s["Closing asset value"].toString(),
          Interest: interest.toString(),
          "Other revenue": s["Other revenue"].negated().toString(),
          "Opening gross asset value": s["Opening gross asset value"].toString(),
        });
      }
      const money = (name: string) => ({ name, role: "fact" as const, type: "decimal" as const, unit: "$000" });
      return {
        name: BUILDING_BLOCKS,
        columns: [
          { name: "Version", role: "dimension", type: "string" },
          { name: "FY", role: "dimension", type: "string" },
          { name: "End point", role: "dimension", type: "string" },
          ...["Revenue requirement", "Opex", "Depreciation", "Revaluation", "Return on capital", "Tax", "Opening asset value", "Closing asset value", "Interest", "Other revenue", "Opening gross asset value"].map(money),
        ],
        rows,
      };
    },
  };
}

export const buildingBlocksNode: CalcNode = buildingBlocks(false);
