/**
 * Node: timegrid (spec CALC-TIME). One row per financial year of the model
 * horizon, with the year-end date and the mid-year discount timing.
 */
import type { CalcNode } from "../../contracts/node.js";
import { Decimal } from "../decimal.js";
import { intSetting } from "../settings.js";
import { fyLabel, lastDayOfMonth } from "../time.js";

export const timegrid: CalcNode = {
  id: "timegrid",
  version: 1,
  reads: { datasets: [], settings: ["firstFY", "lastFY", "yearEndMonth"], nodes: [] },
  run({ settings }) {
    const first = intSetting(settings, "firstFY");
    const last = intSetting(settings, "lastFY");
    const yem = intSetting(settings, "yearEndMonth");
    if (last < first) throw new Error(`lastFY (${last}) is before firstFY (${first})`);
    if (yem < 1 || yem > 12) throw new Error(`yearEndMonth must be 1 to 12, got ${yem}`);
    const rows = [];
    for (let fy = first; fy <= last; fy++) {
      const index = fy - first;
      rows.push({
        fy: fyLabel(fy),
        yearIndex: index,
        yearEnd: lastDayOfMonth(fy, yem),
        discountYears: new Decimal(index).plus("0.5").toFixed(1),
      });
    }
    return {
      name: "timegrid",
      columns: [
        { name: "fy", role: "dimension", type: "string" },
        { name: "yearIndex", role: "fact", type: "integer" },
        { name: "yearEnd", role: "date", type: "date" },
        { name: "discountYears", role: "fact", type: "decimal", unit: "years" },
      ],
      rows,
    };
  },
};
