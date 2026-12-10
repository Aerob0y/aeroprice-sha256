/**
 * Node: volumes (spec CALC-VOL). Passengers, movements and MCTOW by financial
 * year, market and aircraft type, for the selected traffic version (with
 * inheritance), over the model horizon.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { intSetting, stringSetting } from "../settings.js";
import { financialYearOf, fyLabel } from "../time.js";
import { resolveVersion } from "../versions.js";

const FACTS = ["Passengers", "Movements", "MCTOW"] as const;

export const volumes: CalcNode = {
  id: "volumes",
  version: 2,
  reads: { datasets: ["traffic", "versions"], settings: ["trafficVersion", "yearEndMonth"], nodes: ["timegrid"] },
  run({ datasets, settings, nodes }) {
    const yem = intSetting(settings, "yearEndMonth");
    const traffic = resolveVersion(datasets.traffic!, datasets.versions!, stringSetting(settings, "trafficVersion"));
    const horizon = new Set(nodes.timegrid!.rows.map((r) => r.fy as string));
    const totals = new Map<string, number[]>();
    for (const row of traffic.rows) {
      if (row.Date === null) throw new Error("traffic: every row needs a Date");
      const fy = fyLabel(financialYearOf(String(row.Date), yem));
      if (!horizon.has(fy)) continue;
      const key = JSON.stringify([fy, row.Market, row.Aircraft]);
      const sums = totals.get(key) ?? FACTS.map(() => 0);
      FACTS.forEach((f, i) => {
        const v = row[f] ?? 0;
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
          throw new Error(`traffic: ${f} must be a whole number of zero or more, got ${String(v)}`);
        }
        sums[i]! += v;
        if (!Number.isSafeInteger(sums[i])) throw new Error(`traffic: ${f} total too large`);
      });
      totals.set(key, sums);
    }
    const rows: Table["rows"] = [...totals.keys()].sort().map((key) => {
      const [fy, market, aircraft] = JSON.parse(key) as [string, string, string];
      const [passengers, movements, mctow] = totals.get(key)!;
      return { fy, market, aircraft, passengers: passengers!, movements: movements!, mctow: mctow! };
    });
    return {
      name: "volumes",
      columns: [
        { name: "fy", role: "dimension", type: "string" },
        { name: "market", role: "dimension", type: "string" },
        { name: "aircraft", role: "dimension", type: "string" },
        { name: "passengers", role: "fact", type: "integer", unit: "passengers" },
        { name: "movements", role: "fact", type: "integer", unit: "movements" },
        { name: "mctow", role: "fact", type: "integer", unit: "tonnes" },
      ],
      rows,
    };
  },
};
