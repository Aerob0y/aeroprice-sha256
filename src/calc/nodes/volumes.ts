/**
 * Node: volumes (spec CALC-VOL). Passengers by financial year and charge unit,
 * for the selected traffic version, over the model horizon.
 */
import type { CalcNode } from "../../contracts/node.js";
import { intSetting, stringSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";

export const volumes: CalcNode = {
  id: "volumes",
  version: 1,
  reads: { datasets: ["traffic"], settings: ["trafficVersion", "yearEndMonth"], nodes: ["timegrid"] },
  run({ datasets, settings, nodes }) {
    const version = stringSetting(settings, "trafficVersion");
    const yem = intSetting(settings, "yearEndMonth");
    const horizon = new Set(nodes.timegrid!.rows.map((r) => r.fy as string));
    const totals = new Map<string, number>();
    for (const row of datasets.traffic!.rows) {
      if (row.Version !== version) continue;
      const fy = fyLabel(financialYearOf(String(row.Date), yem));
      if (!horizon.has(fy)) continue;
      const pax = row.Passengers;
      if (typeof pax !== "number" || !Number.isInteger(pax) || pax < 0) {
        throw new Error(`traffic: Passengers must be a whole number of zero or more, got ${String(pax)}`);
      }
      const key = `${fy}\u0000${String(row.Unit)}`;
      const sum = (totals.get(key) ?? 0) + pax;
      if (!Number.isSafeInteger(sum)) throw new Error("traffic: passenger total too large");
      totals.set(key, sum);
    }
    const rows = [...totals.keys()].sort().map((key) => {
      const [fy, unit] = key.split("\u0000") as [string, string];
      return { fy, unit, passengers: totals.get(key)! };
    });
    return {
      name: "volumes",
      columns: [
        { name: "fy", role: "dimension", type: "string" },
        { name: "unit", role: "dimension", type: "string" },
        { name: "passengers", role: "fact", type: "integer", unit: "passengers" },
      ],
      rows,
    };
  },
};
