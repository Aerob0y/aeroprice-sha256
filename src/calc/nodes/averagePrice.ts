/**
 * Average price per passenger (spec CALC-AVG). Node "average_price": for every
 * priced version and financial year, what a passenger pays on average across the
 * passenger charges, each weighted by its own passengers:
 *
 *   Average price = 1000 x sum(Revenue) / sum(Volume)   over prices rows with Basis "Passengers"
 *
 * Revenue is in $000 and volume in passengers, so the result is in dollars per
 * passenger. A year with no passenger volume has no average (blank, not zero).
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { PRICES } from "./prices.js";

export const AVERAGE_PRICE = "average_price";
const PASSENGERS = "Passengers";

export const averagePriceNode: CalcNode = {
  id: AVERAGE_PRICE,
  version: 1,
  reads: { datasets: [], settings: [], nodes: [PRICES] },
  run({ nodes }) {
    const sums = new Map<string, { period: string | null; revenue: Decimal; volume: Decimal }>();
    for (const r of nodes[PRICES]!.rows) {
      if (r.Basis !== PASSENGERS) continue;
      const key = JSON.stringify([String(r.Version), String(r.FY)]);
      const s = sums.get(key) ?? { period: r.Period === null || r.Period === undefined ? null : String(r.Period), revenue: new Decimal(0), volume: new Decimal(0) };
      s.revenue = s.revenue.plus(String(r.Revenue ?? "0"));
      s.volume = s.volume.plus(String(r.Volume ?? "0"));
      sums.set(key, s);
    }
    const rows: Table["rows"] = [...sums.keys()].sort().map((key) => {
      const [version, fy] = JSON.parse(key) as [string, string];
      const s = sums.get(key)!;
      return {
        Version: version,
        FY: fy,
        Period: s.period,
        "Average price": s.volume.isZero() ? null : s.revenue.times(1000).dividedBy(s.volume).toString(),
        Revenue: s.revenue.toString(),
        Passengers: s.volume.toString(),
      };
    });
    return {
      name: AVERAGE_PRICE,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "Period", role: "attribute", type: "string" },
        { name: "Average price", role: "fact", type: "decimal", unit: "$ per passenger" },
        { name: "Revenue", role: "fact", type: "decimal", unit: "$000" },
        { name: "Passengers", role: "fact", type: "decimal", unit: "passengers" },
      ],
      rows,
    };
  },
};
