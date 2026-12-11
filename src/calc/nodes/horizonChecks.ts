/**
 * Horizon checks (spec CALC-HOR). Node "horizon_checks": warnings, not errors, about the model's horizons.
 * Each row is one warning; the engine copies the `Warning` column into the run report (ENG-018).
 *
 *   Truncated period   a pricing period (global, or a charge's own Periods) that runs past lastFY, so it is
 *                      priced on its first years only
 *   Asset horizon      a priced version whose asset roll-forward stops before the last priced year
 *   Opex horizon       a priced version whose opex (after the forecast) stops before the last priced year
 *
 * The last priced year is the last year of any pricing period, global or a charge's own, within the model.
 */
import { WARNING_COLUMN, type CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { parameterLookup } from "../parameters.js";
import { intSetting, stringSetting } from "../settings.js";
import { fyLabel } from "../time.js";
import { ASSET_ROLL } from "./assetRoll.js";
import { inputNodeId } from "./inputs.js";
import { parsePeriods, type PricingPeriod } from "./periods.js";

export const HORIZON_CHECKS = "horizon_checks";

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const fyNum = (fy: unknown) => Number(String(fy).slice(2));

/** Horizon checks over the opex the model prices on (the forecast node, or `input:opex`). */
export function horizonChecksNode(opexSource: string): CalcNode {
  return {
    id: HORIZON_CHECKS,
    version: 1,
    reads: {
      datasets: ["charges"],
      settings: ["firstFY", "lastFY", "pricingPeriods"],
      nodes: [ASSET_ROLL, opexSource, inputNodeId("parameters")],
    },
    run({ datasets, settings, nodes }) {
      const firstFY = intSetting(settings, "firstFY");
      const lastFY = intSetting(settings, "lastFY");
      const rows: Table["rows"] = [];
      const warn = (version: string | null, check: string, subject: string, message: string) =>
        rows.push({ Version: version, Check: check, Subject: subject, [WARNING_COLUMN]: message });

      const sets: [string, PricingPeriod[]][] = [["pricingPeriods", parsePeriods(stringSetting(settings, "pricingPeriods"), firstFY, lastFY)]];
      for (const c of [...datasets.charges!.rows].sort((a, b) => (String(a.Charge) < String(b.Charge) ? -1 : 1))) {
        const own = text(c.Periods);
        if (own !== "") sets.push([`charge "${String(c.Charge)}"`, parsePeriods(own, firstFY, lastFY, `charges: "${String(c.Charge)}" Periods`)]);
      }
      let lastPriced = 0;
      for (const [where, periods] of sets) {
        for (const p of periods) {
          lastPriced = Math.max(lastPriced, p.last);
          if (p.declaredLast > p.last) {
            warn(null, "Truncated period", p.name, `Pricing period ${p.name} (${where}) runs to ${fyLabel(p.declaredLast)}, past the model end ${fyLabel(lastFY)}; it is priced on ${fyLabel(p.first)}-${fyLabel(p.last)} only`);
          }
        }
      }

      const lastYear = (t: Table, version: string) => {
        const fys = t.rows.filter((r) => r.Version === version && /^FY\d{4}$/.test(String(r.FY))).map((r) => fyNum(r.FY));
        return fys.length ? Math.max(...fys) : null;
      };
      if (lastPriced > 0) {
        for (const version of parameterLookup(nodes[inputNodeId("parameters")]!).versions) {
          for (const [check, what, t] of [["Asset horizon", "asset roll-forward", nodes[ASSET_ROLL]!], ["Opex horizon", "opex", nodes[opexSource]!]] as const) {
            const last = lastYear(t, version);
            if (last === null || last < lastPriced) {
              warn(version, check, what, `The ${what} for ${version} ${last === null ? "has no years" : `stops in ${fyLabel(last)}`}, before the last priced year ${fyLabel(lastPriced)}`);
            }
          }
        }
      }
      return {
        name: HORIZON_CHECKS,
        columns: [
          { name: "Version", role: "dimension", type: "string" },
          { name: "Check", role: "dimension", type: "string" },
          { name: "Subject", role: "dimension", type: "string" },
          { name: WARNING_COLUMN, role: "attribute", type: "string" },
        ],
        rows,
      };
    },
  };
}
